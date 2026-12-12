/**
 * tile-materializer — draw a tiled layer without making it dense again
 * (round 42 step 4c-2).
 *
 * The compositor samples layer textures in many passes (blend shaders, masks,
 * clipping, filters, supersampled and level-of-detail stages). Rather than
 * teach each pass about tiles, a tiled surface is *materialized* into a pooled
 * document-sized buffer with the same exact NEAREST blits as a densify, and
 * the passes sample that: identical texels, so identical output at any scale.
 *
 * What keeps it cheap:
 *  - only the tiles a pass will read are made correct: a partial frame passes
 *    the region it draws (Compositor.render), everything else the whole layer.
 *    A buffer remembers which tiles are already correct for the surface it
 *    shows, so a tile is copied at most once per switch (work ∝ tiles in the
 *    region, never ∝ canvas). Before (v0.215.6–v0.215.12) every switch copied
 *    the whole layer; with more tiled layers than buffers, a box composite
 *    re-copied every tiled layer in full, every frame;
 *  - a pooled buffer remembers which tiles hold non-default pixels, so
 *    switching it to another surface clears only those;
 *  - a buffer already holding a surface's current tiles is reused as is (a
 *    tiled surface's pixels cannot change while tiled: any write densifies);
 *  - buffers are held per drawn unit (`begin`/`end` around each unit, nested
 *    for groups) and recycled after it, so a frame holds a handful, not one
 *    per layer; idle ones are freed with the other working targets.
 *
 * Scissor is off while materializing (the bookkeeping needs whole tiles); GL
 * state is saved and restored. A tile is reset to the default by a blit from
 * a 256² tile of that colour, not a scissored clear (2026-12-12): moving the
 * scissor box meant reading it first to put it back, and that read is a
 * round trip to the GPU process — up to 52 ms while painting.
 */
import { TILE_SIZE, packTile } from './history/tile-grid';
import { createFramebuffer, createTexture } from './renderer/gl-utils';
import { LazyTarget, type TargetPair } from './renderer/lazy-target';
import { restoreGl, saveGl } from './tile-atlas';
import { atlasFor, type LayerSurface, type Rgba4 } from './layer-surface';

/** A rectangle in document pixels (GL framebuffer orientation, like tiles). */
export interface TileRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Keys of the tiles of a w×h layer touching `region` (null: every tile). */
export function tileKeysIn(region: TileRegion | null, w: number, h: number): number[] {
  const cols = Math.ceil(w / TILE_SIZE), rows = Math.ceil(h / TILE_SIZE);
  let c0 = 0, r0 = 0, c1 = cols - 1, r1 = rows - 1;
  if (region) {
    if (region.width <= 0 || region.height <= 0) return [];
    c0 = Math.max(0, Math.floor(region.x / TILE_SIZE));
    r0 = Math.max(0, Math.floor(region.y / TILE_SIZE));
    c1 = Math.min(cols - 1, Math.floor((region.x + region.width - 1) / TILE_SIZE));
    r1 = Math.min(rows - 1, Math.floor((region.y + region.height - 1) / TILE_SIZE));
  }
  const keys: number[] = [];
  for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) keys.push(packTile(c, r));
  return keys;
}

interface Entry {
  target: LazyTarget;
  fill: Rgba4;
  /** The pair the bookkeeping below describes (a reallocated pair is blank). */
  pair: TargetPair | null;
  /** Tile keys currently holding non-default pixels. */
  dirty: Set<number>;
  /** Tile keys already correct for `shows` (copied, cleared, or default). */
  valid: Set<number>;
  /** The tiles map this buffer currently shows (identity). */
  shows: ReadonlyMap<number, unknown> | null;
  held: boolean;
}

export class TileMaterializer {
  private entries: Entry[] = [];
  private scopes: Entry[][] = [];
  /** One TILE_SIZE² tile per default colour (transparent, mask white), to
   *  blit over tiles another surface left behind. */
  private fillTiles = new Map<string, { texture: WebGLTexture; framebuffer: WebGLFramebuffer }>();
  /** Materializations this session (tests, diagnostics). */
  count = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    /** The document's own size (tiles are document pixels). */
    private readonly size: () => { width: number; height: number } | null,
  ) {}

  /** Start a scope: buffers taken inside are recycled at the matching end(). */
  begin(): void {
    this.scopes.push([]);
  }

  end(): void {
    const s = this.scopes.pop();
    if (s) for (const e of s) e.held = false;
  }

  /** Release every buffer (start of a frame or a document composite). */
  releaseAll(): void {
    this.scopes = [];
    for (const e of this.entries) e.held = false;
  }

  /**
   * The surface's pixels as a document-sized texture, correct at least inside
   * `region` (document pixels; null = the whole layer). Outside it the texture
   * may hold another layer's tiles: pass a region only when nothing will be
   * read outside it.
   */
  textureFor(surface: LayerSurface, region: TileRegion | null = null): WebGLTexture | null {
    const t = surface.tiles();
    if (!t) return null;
    const fill = surface.fill;
    const same = (e: Entry) => e.fill[0] === fill[0] && e.fill[1] === fill[1] && e.fill[2] === fill[2] && e.fill[3] === fill[3];
    let e = this.entries.find((x) => x.shows === t.slots && same(x));
    if (!e || (e.held && e.shows !== t.slots)) e = this.entries.find((x) => !x.held && same(x));
    if (!e) {
      e = { target: new LazyTarget(this.gl, this.size), fill, pair: null, dirty: new Set(), valid: new Set(), shows: null, held: false };
      this.entries.push(e);
    }
    e.held = true;
    this.scopes[this.scopes.length - 1]?.push(e);
    const pair = e.target.get();
    if (!pair) return null;
    const fresh = pair !== e.pair;
    if (fresh || e.shows !== t.slots) e.valid = new Set();
    const missing = tileKeysIn(region, t.width, t.height).filter((k) => !e!.valid.has(k));
    if (fresh || missing.length > 0) this.draw(e, pair, t.slots, t.width, t.height, missing, fresh);
    return pair.texture;
  }

  /** Make `keys` correct for `slots` in this buffer: copy the surface's
   *  tiles, clear tiles another surface left behind, leave default ones. */
  private draw(
    e: Entry,
    pair: TargetPair,
    slots: ReadonlyMap<number, import('./tile-atlas').Slot>,
    w: number,
    h: number,
    keys: number[],
    fresh: boolean,
  ): void {
    const gl = this.gl;
    const atlas = atlasFor(gl);
    const saved = saveGl(gl);
    this.count++;
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, pair.framebuffer);
    if (fresh) {
      // Fresh (or reallocated) buffer: one full clear, then only tiles.
      gl.clearColor(e.fill[0], e.fill[1], e.fill[2], e.fill[3]);
      gl.clear(gl.COLOR_BUFFER_BIT);
      e.dirty.clear();
      e.pair = pair;
    }
    let fillTile: WebGLFramebuffer | null = null;
    for (const key of keys) {
      if (slots.has(key) || !e.dirty.has(key)) continue; // copied below, or already default
      fillTile ??= this.fillTile(e.fill);
      const x = (key >>> 16) * TILE_SIZE, y = (key & 0xffff) * TILE_SIZE;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fillTile);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, pair.framebuffer);
      // Whole tile even at the canvas edge, as the scissored clear was: the
      // part past the edge is outside the buffer and dropped.
      gl.blitFramebuffer(0, 0, TILE_SIZE, TILE_SIZE, x, y, x + TILE_SIZE, y + TILE_SIZE, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      e.dirty.delete(key);
    }
    for (const key of keys) {
      const slot = slots.get(key);
      if (slot) {
        const x = (key >>> 16) * TILE_SIZE, y = (key & 0xffff) * TILE_SIZE;
        const tw = Math.min(TILE_SIZE, w - x), th = Math.min(TILE_SIZE, h - y);
        const o = atlas.origin(slot);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, atlas.framebufferOf(slot));
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, pair.framebuffer);
        gl.blitFramebuffer(o.x, o.y, o.x + tw, o.y + th, x, y, x + tw, y + th, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        e.dirty.add(key);
      }
      e.valid.add(key);
    }
    e.shows = slots;
    restoreGl(gl, saved);
  }

  /** The framebuffer of a TILE_SIZE² tile cleared to `fill`, made once. */
  private fillTile(fill: Rgba4): WebGLFramebuffer {
    const k = fill.join(',');
    let t = this.fillTiles.get(k);
    if (!t) {
      const gl = this.gl;
      const tex0 = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null;
      const draw0 = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
      const texture = createTexture(gl, TILE_SIZE, TILE_SIZE);
      const framebuffer = createFramebuffer(gl, texture);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer);
      gl.clearColor(fill[0], fill[1], fill[2], fill[3]); // scissor is off here
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw0);
      gl.bindTexture(gl.TEXTURE_2D, tex0);
      t = { texture, framebuffer };
      this.fillTiles.set(k, t);
    }
    return t.framebuffer;
  }

  private freeFillTiles(): void {
    for (const t of this.fillTiles.values()) {
      this.gl.deleteFramebuffer(t.framebuffer);
      this.gl.deleteTexture(t.texture);
    }
    this.fillTiles.clear();
  }

  /** Free buffers unused for `idleMs`; true while any is still allocated. */
  releaseIdle(now: number, idleMs: number): boolean {
    for (const e of this.entries) {
      if (!e.held && e.target.releaseIfIdle(now, idleMs)) {
        e.pair = null;
        e.shows = null;
        e.dirty.clear();
        e.valid.clear();
      }
    }
    const any = this.entries.some((e) => e.target.allocated);
    if (!any) this.freeFillTiles();
    return any;
  }

  get bytes(): number {
    return this.entries.reduce((n, e) => n + e.target.bytes, 0);
  }

  dispose(): void {
    this.freeFillTiles();
    for (const e of this.entries) e.target.release();
    this.entries = [];
    this.scopes = [];
  }
}
