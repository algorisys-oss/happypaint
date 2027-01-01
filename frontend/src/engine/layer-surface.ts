/**
 * layer-surface — a layer's pixels, dense or tiled (round 42 step 4c).
 *
 * Dense is today's canvas-sized texture + framebuffer. Tiled keeps only the
 * 256² tiles that differ from the surface's default (transparent for colour,
 * opaque white for masks) in the shared TileAtlas, and frees the dense texture.
 *
 * Correct by construction: a layer's `texture` / `framebuffer` (and the mask
 * pair) are accessors over a surface (`attachSurfaces`), and reading one from
 * a tiled surface first makes it dense again, exactly. So every one of the
 * ~110 places that use a layer's texture keeps working unchanged; the worst a
 * forgotten one can do is spend memory, never alter pixels. The read primitive
 * (`readRegion`) reads tiles directly and never densifies.
 *
 * Every copy is a NEAREST `blitFramebuffer` between textures of the same
 * format (bit-exact). GL state is saved and restored around densify/pack,
 * scissor included: a getter can fire inside a scissored partial composite.
 */
import { acquireTarget } from './renderer/gpu-pool';
import type { RegionCopy } from './history/async-readback';
import { readFloat } from './renderer/float-read';
import { packTile, TILE_SIZE } from './history/tile-grid';
import type { Rect } from './history/history';
import { createFramebuffer, createTexture, isFloatColor, textureSize } from './renderer/gl-utils';
import { occupancyTiles, restoreGl, saveGl, TileAtlas, type OccupancyRead, type Slot } from './tile-atlas';
import { fenceReads, fencePassed, fetchReadNow, freeRead } from './renderer/pixel-pack';

export type Rgba4 = readonly [number, number, number, number];

/** A pack begun by `LayerSurface.beginPack`, waiting for its occupancy read. */
export interface PendingPack {
  occupancy: OccupancyRead;
  fence: WebGLSync | null;
  /** The dense texture it describes; the pack is void if the surface swaps it. */
  texture: WebGLTexture;
  size: { width: number; height: number };
}
export const TRANSPARENT: Rgba4 = [0, 0, 0, 0];
export const WHITE: Rgba4 = [1, 1, 1, 1];

const atlases = new WeakMap<WebGL2RenderingContext, TileAtlas>();
/** The context's shared tile atlas. */
export function atlasFor(gl: WebGL2RenderingContext): TileAtlas {
  let a = atlases.get(gl);
  if (!a) {
    a = new TileAtlas(gl);
    atlases.set(gl, a);
  }
  return a;
}
/** After a lost context: start a fresh atlas (the old objects are gone). */
export function resetAtlas(gl: WebGL2RenderingContext): void {
  atlases.get(gl)?.forget();
  atlases.delete(gl);
}

interface Tiled {
  width: number;
  height: number;
  slots: Map<number, Slot>;
}

/** Counters for tests and diagnostics: a densify of a layer nobody is editing
 *  is a memory spike, so tests assert where they happen. */
export const surfaceStats = { packs: 0, densifies: 0, lastDensify: '' };

/** Off switch for packing idle layers (tests, diagnostics). Turning it off
 *  stops new packs; tiled layers stay tiled until something densifies them. */
export const sparseLayers = { enabled: true };

export class LayerSurface {
  /** Bumped whenever a new texture is assigned (resize, scale, revive), so
   *  cache keys built from the surface notice the swap without reading the
   *  texture (which would densify a tiled surface). */
  generation = 0;
  private tex: WebGLTexture | undefined;
  private fbo: WebGLFramebuffer | undefined;
  private tiled: Tiled | null = null;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    readonly fill: Rgba4,
    texture?: WebGLTexture,
    framebuffer?: WebGLFramebuffer,
  ) {
    this.tex = texture;
    this.fbo = framebuffer;
  }

  /**
   * Start out tiled with no tiles: an empty layer holds no texture at all
   * until something draws into it (v0.252.4, the iPad 9th gen report). The
   * first texture/framebuffer access densifies it, as for any packed layer.
   */
  startEmpty(width: number, height: number): void {
    this.destroy();
    this.tiled = { width, height, slots: new Map() };
  }

  get isTiled(): boolean {
    return this.tiled !== null;
  }

  /** Tiles held while tiled (0 when dense). */
  get tileCount(): number {
    return this.tiled?.slots.size ?? 0;
  }

  /** Whether the surface holds pixels at all (a layer without a mask: no). */
  get present(): boolean {
    return this.tiled !== null || this.tex !== undefined;
  }

  get texture(): WebGLTexture | undefined {
    if (this.tiled) this.densify();
    return this.tex;
  }

  get framebuffer(): WebGLFramebuffer | undefined {
    if (this.tiled) this.densify();
    return this.fbo;
  }

  /** Assigning a texture or framebuffer makes the surface dense with it (the
   *  callers that swap a layer's texture manage the old one themselves). */
  set texture(t: WebGLTexture | undefined) {
    this.dropTiles();
    this.tex = t;
    this.generation++;
  }

  set framebuffer(f: WebGLFramebuffer | undefined) {
    this.dropTiles();
    this.fbo = f;
  }

  /**
   * Make a dense surface tiled: keep only the tiles that differ from `fill`.
   * False (and nothing changes) when it is already tiled, has no pixels, or
   * its texture size is unknown.
   */
  pack(): boolean {
    if (this.tiled || !this.tex || !this.fbo) return false;
    const size = textureSize(this.tex);
    if (!size) return false;
    return this.packTiles(atlasFor(this.gl).occupied(this.tex, size.width, size.height, this.fill), size);
  }

  /**
   * Start packing without waiting for the GPU (idle packing, 2026-12-11):
   * queue the occupancy pass and its readback. Null when `pack` would do
   * nothing. Later, once `packReady`, `finishPack` it — or `cancelPack`.
   */
  beginPack(): PendingPack | null {
    if (this.tiled || !this.tex || !this.fbo) return null;
    const size = textureSize(this.tex);
    if (!size) return null;
    const occupancy = atlasFor(this.gl).issueOccupancy(this.tex, size.width, size.height, this.fill);
    return { occupancy, fence: fenceReads(this.gl), texture: this.tex, size };
  }

  /** Has the GPU finished a begun pack's occupancy read? Never waits. */
  packReady(p: PendingPack): boolean {
    return fencePassed(this.gl, p.fence);
  }

  /**
   * Finish a begun pack. The occupancy describes the texture as it was when
   * the pack began, so the caller must cancel instead if the pixels changed
   * since. False (nothing changes) if the surface got another texture or was
   * packed meanwhile. Frees the pending read either way.
   */
  finishPack(p: PendingPack): boolean {
    try {
      if (this.tiled || this.tex !== p.texture || !this.fbo) return false;
      const q = p.occupancy;
      return this.packTiles(occupancyTiles(fetchReadNow(this.gl, q.read), q.cols, q.rows), p.size);
    } finally {
      this.cancelPack(p);
    }
  }

  /** Drop a begun pack's GPU objects. */
  cancelPack(p: PendingPack): void {
    freeRead(this.gl, p.occupancy.read);
    if (p.fence) this.gl.deleteSync(p.fence);
  }

  /** Move the listed tiles of the dense texture into the atlas and drop it. */
  private packTiles(tiles: [number, number][], size: { width: number; height: number }): boolean {
    if (!this.tex || !this.fbo) return false;
    const gl = this.gl;
    const atlas = atlasFor(gl);
    const saved = saveGl(gl);
    gl.disable(gl.SCISSOR_TEST);
    const slots = new Map<number, Slot>();
    try {
      for (const [tx, ty] of tiles) {
        const slot = atlas.alloc();
        slots.set(packTile(tx, ty), slot);
        const o = atlas.origin(slot);
        const x = tx * TILE_SIZE, y = ty * TILE_SIZE;
        const w = Math.min(TILE_SIZE, size.width - x), h = Math.min(TILE_SIZE, size.height - y);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fbo);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, atlas.framebufferOf(slot));
        gl.blitFramebuffer(x, y, x + w, y + h, o.x, o.y, o.x + w, o.y + h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      }
    } catch (err) {
      for (const s of slots.values()) atlas.free(s);
      restoreGl(gl, saved);
      throw err;
    }
    restoreGl(gl, saved);
    gl.deleteFramebuffer(this.fbo);
    gl.deleteTexture(this.tex);
    this.tex = undefined;
    this.fbo = undefined;
    this.tiled = { width: size.width, height: size.height, slots };
    surfaceStats.packs++;
    return true;
  }

  /** Size and tiles of a tiled surface (null when dense), for drawing it
   *  without densifying (compositor's tile materializer). */
  tiles(): { width: number; height: number; slots: ReadonlyMap<number, Slot> } | null {
    return this.tiled;
  }

  /**
   * Fill an empty tiled surface with saved tiles, written straight into atlas
   * slots (v0.267.1). Opening a drawing used to make each layer's full-size
   * texture, upload its tiles there, pack them into the atlas and delete it:
   * a canvas-sized allocate-and-free per layer, which is what an iPad's GPU
   * process was busy with when it reset (22 layers, 16-bit). `write` puts
   * one tile's pixels (`w × h`) at `(x, y)` of the bound TEXTURE_2D (the
   * slot's page) and returns false to skip it. False (nothing changes) if the surface is
   * not an empty tiled one of this size.
   */
  fillTiles<T extends { key: number }>(
    width: number,
    height: number,
    tiles: readonly T[],
    write: (tile: T, x: number, y: number, w: number, h: number) => boolean,
  ): boolean {
    const t = this.tiled;
    if (!t || t.slots.size > 0 || t.width !== width || t.height !== height) return false;
    const gl = this.gl;
    const atlas = atlasFor(gl);
    const tex0 = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null;
    try {
      for (const tile of tiles) {
        const key = tile.key;
        if (t.slots.has(key)) continue;
        const tx = key >>> 16, ty = key & 0xffff;
        const x = tx * TILE_SIZE, y = ty * TILE_SIZE;
        if (x >= width || y >= height) continue;
        const w = Math.min(TILE_SIZE, width - x), h = Math.min(TILE_SIZE, height - y);
        const slot = atlas.alloc();
        const o = atlas.origin(slot);
        gl.bindTexture(gl.TEXTURE_2D, atlas.textureOf(slot));
        if (write(tile, o.x, o.y, w, h)) t.slots.set(key, slot);
        else atlas.free(slot);
      }
    } catch (err) {
      for (const s of t.slots.values()) atlas.free(s);
      t.slots.clear();
      throw err;
    } finally {
      gl.bindTexture(gl.TEXTURE_2D, tex0);
    }
    this.generation++;
    return true;
  }

  /** Make a tiled surface dense again, exactly as it was packed. */
  densify(): void {
    const t = this.tiled;
    if (!t) return;
    surfaceStats.densifies++;
    surfaceStats.lastDensify = new Error().stack?.split('\n').slice(2, 6).join(' < ') ?? '';
    const gl = this.gl;
    const atlas = atlasFor(gl);
    const saved = saveGl(gl);
    const tex0 = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null;
    const texture = createTexture(gl, t.width, t.height);
    const framebuffer = createFramebuffer(gl, texture);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.clearColor(this.fill[0], this.fill[1], this.fill[2], this.fill[3]);
    gl.clear(gl.COLOR_BUFFER_BIT);
    for (const [key, slot] of t.slots) {
      const x = (key >>> 16) * TILE_SIZE, y = (key & 0xffff) * TILE_SIZE;
      const w = Math.min(TILE_SIZE, t.width - x), h = Math.min(TILE_SIZE, t.height - y);
      const o = atlas.origin(slot);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, atlas.framebufferOf(slot));
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer);
      gl.blitFramebuffer(o.x, o.y, o.x + w, o.y + h, x, y, x + w, y + h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    gl.bindTexture(gl.TEXTURE_2D, tex0);
    restoreGl(gl, saved);
    this.dropTiles();
    this.tex = texture;
    this.fbo = framebuffer;
  }

  /**
   * Copy `rect` of a tiled surface into a new texture of its size, on the GPU
   * only: cleared to `fill`, then each tile blitted in, as `densify` does for
   * the whole surface. The save reads this copy through a pixel buffer
   * (2026-12-12): `readRegion` waits for the GPU once per tile, and on a 4K
   * float drawing a strip of packed tiles held the page 140–190 ms.
   * The caller frees it (`freeCopy`). Pooled (v0.253.5, gpu-pool.ts): the
   * texture may be larger than `rect`; the region sits at its origin.
   */
  copyRegion(rect: Rect): RegionCopy {
    const t = this.tiled;
    if (!t) throw new Error('layer-surface: copyRegion is for tiled surfaces');
    const gl = this.gl;
    const atlas = atlasFor(gl);
    // Only what a clear and a blit touch. Not saveGl: its SCISSOR_BOX query
    // is a round trip to the GPU process, which waits behind queued strokes
    // (measured 2026-12-12: ~2 ms idle, the 42–50 ms of a save's first strip
    // under load). Blits and clears ignore viewport, program and VAO.
    const read = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const draw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const scissor = gl.isEnabled(gl.SCISSOR_TEST);
    const tex0 = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null;
    const pooled = acquireTarget(gl, rect.width, rect.height);
    const { texture, framebuffer } = pooled;
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.clearColor(this.fill[0], this.fill[1], this.fill[2], this.fill[3]);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const tx0 = Math.floor(rect.x / TILE_SIZE), ty0 = Math.floor(rect.y / TILE_SIZE);
    const tx1 = Math.floor((rect.x + rect.width - 1) / TILE_SIZE), ty1 = Math.floor((rect.y + rect.height - 1) / TILE_SIZE);
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const slot = t.slots.get(packTile(tx, ty));
        if (!slot) continue;
        const x0 = Math.max(rect.x, tx * TILE_SIZE), y0 = Math.max(rect.y, ty * TILE_SIZE);
        const x1 = Math.min(rect.x + rect.width, tx * TILE_SIZE + TILE_SIZE, t.width);
        const y1 = Math.min(rect.y + rect.height, ty * TILE_SIZE + TILE_SIZE, t.height);
        if (x1 <= x0 || y1 <= y0) continue;
        const o = atlas.origin(slot);
        const sx = o.x + (x0 - tx * TILE_SIZE), sy = o.y + (y0 - ty * TILE_SIZE);
        const dx = x0 - rect.x, dy = y0 - rect.y;
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, atlas.framebufferOf(slot));
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer);
        gl.blitFramebuffer(sx, sy, sx + (x1 - x0), sy + (y1 - y0), dx, dy, dx + (x1 - x0), dy + (y1 - y0), gl.COLOR_BUFFER_BIT, gl.NEAREST);
      }
    }
    gl.bindTexture(gl.TEXTURE_2D, tex0);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
    if (scissor) gl.enable(gl.SCISSOR_TEST);
    return { texture, framebuffer, rect, pooled };
  }

  /**
   * Read `rect` straight from the tiles (no densify). Float32 (0–1) on float
   * colour, else bytes, as `readPixels` from a dense surface would return.
   */
  readRegion(rect: Rect): Uint8Array | Float32Array {
    const t = this.tiled;
    if (!t) throw new Error('layer-surface: readRegion is for tiled surfaces');
    const gl = this.gl;
    const float = isFloatColor(gl);
    const n = rect.width * rect.height * 4;
    const out = float ? new Float32Array(n) : new Uint8Array(n);
    const scale = float ? 1 : 255;
    const fill = this.fill.map((v) => v * scale);
    if (fill.some((v) => v !== 0)) {
      for (let i = 0; i < n; i += 4) { out[i] = fill[0]; out[i + 1] = fill[1]; out[i + 2] = fill[2]; out[i + 3] = fill[3]; }
    }
    const atlas = atlasFor(gl);
    const saved = saveGl(gl);
    const tx0 = Math.floor(rect.x / TILE_SIZE), ty0 = Math.floor(rect.y / TILE_SIZE);
    const tx1 = Math.floor((rect.x + rect.width - 1) / TILE_SIZE), ty1 = Math.floor((rect.y + rect.height - 1) / TILE_SIZE);
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const slot = t.slots.get(packTile(tx, ty));
        if (!slot) continue;
        // The part of this tile inside rect, in doc px.
        const x0 = Math.max(rect.x, tx * TILE_SIZE), y0 = Math.max(rect.y, ty * TILE_SIZE);
        const x1 = Math.min(rect.x + rect.width, tx * TILE_SIZE + TILE_SIZE, t.width);
        const y1 = Math.min(rect.y + rect.height, ty * TILE_SIZE + TILE_SIZE, t.height);
        if (x1 <= x0 || y1 <= y0) continue;
        const w = x1 - x0, h = y1 - y0;
        const o = atlas.origin(slot);
        const part = float ? new Float32Array(w * h * 4) : new Uint8Array(w * h * 4);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, atlas.framebufferOf(slot));
        if (float) readFloat(gl, o.x + (x0 - tx * TILE_SIZE), o.y + (y0 - ty * TILE_SIZE), w, h, part as Float32Array);
        else gl.readPixels(o.x + (x0 - tx * TILE_SIZE), o.y + (y0 - ty * TILE_SIZE), w, h, gl.RGBA, gl.UNSIGNED_BYTE, part);
        for (let row = 0; row < h; row++) {
          const dst = ((y0 - rect.y + row) * rect.width + (x0 - rect.x)) * 4;
          out.set(part.subarray(row * w * 4, (row + 1) * w * 4), dst);
        }
      }
    }
    restoreGl(gl, saved);
    return out;
  }

  /** Free whatever it holds. */
  destroy(): void {
    this.dropTiles();
    if (this.fbo) this.gl.deleteFramebuffer(this.fbo);
    if (this.tex) this.gl.deleteTexture(this.tex);
    this.tex = undefined;
    this.fbo = undefined;
  }

  private dropTiles(): void {
    if (!this.tiled) return;
    const atlas = atlasFor(this.gl);
    for (const s of this.tiled.slots.values()) atlas.free(s);
    this.tiled = null;
  }
}

/** The surfaces behind a layer's `texture`/`framebuffer` and mask pair. */
interface Surfaces {
  color: LayerSurface;
  mask: LayerSurface;
}
const surfaces = new WeakMap<object, Surfaces>();

/** Does the layer have a mask? Never reads the mask texture (which would
 *  make a packed mask dense): use this, not `layer.maskTexture` truthiness. */
export function hasMask(layer: object & { maskTexture?: WebGLTexture }): boolean {
  const s = surfaces.get(layer)?.mask;
  return s ? s.present : !!layer.maskTexture;
}

export function colorSurface(layer: object): LayerSurface | null {
  return surfaces.get(layer)?.color ?? null;
}
export function maskSurface(layer: object): LayerSurface | null {
  return surfaces.get(layer)?.mask ?? null;
}

/**
 * Give `view`, an object made from `source` (`Object.create`), a picture of its
 * own; its mask stays the source's. `dispose` frees that picture only.
 */
export function attachOwnPicture(
  gl: WebGL2RenderingContext,
  view: object,
  source: object,
  texture: WebGLTexture,
  framebuffer: WebGLFramebuffer,
): { dispose(): void } {
  attachSurfaces(gl, view, texture, framebuffer);
  const own = surfaces.get(view)!;
  const mask = surfaces.get(source)?.mask;
  if (mask) {
    own.mask = mask;
    for (const [name, part] of [['maskTexture', 'texture'], ['maskFramebuffer', 'framebuffer']] as const) {
      Object.defineProperty(view, name, { get: () => mask[part], enumerable: false, configurable: true });
    }
  }
  return { dispose: () => own.color.destroy() };
}

/**
 * Put `texture`, `framebuffer`, `maskTexture` and `maskFramebuffer` on a new
 * layer object as accessors over its two surfaces. Not enumerable, so spreading
 * or serializing a layer never densifies it.
 */
export function attachSurfaces(
  gl: WebGL2RenderingContext,
  layer: object,
  texture: WebGLTexture | undefined,
  framebuffer: WebGLFramebuffer | undefined,
  empty?: { width: number; height: number },
): void {
  const s: Surfaces = {
    color: new LayerSurface(gl, TRANSPARENT, texture, framebuffer),
    mask: new LayerSurface(gl, WHITE),
  };
  if (empty && !texture) s.color.startEmpty(empty.width, empty.height);
  surfaces.set(layer, s);
  const accessor = (surface: LayerSurface, part: 'texture' | 'framebuffer'): PropertyDescriptor => ({
    get: () => surface[part],
    set: (v) => { surface[part] = v; },
    enumerable: false,
    configurable: true,
  });
  Object.defineProperties(layer, {
    texture: accessor(s.color, 'texture'),
    framebuffer: accessor(s.color, 'framebuffer'),
    maskTexture: accessor(s.mask, 'texture'),
    maskFramebuffer: accessor(s.mask, 'framebuffer'),
  });
}
