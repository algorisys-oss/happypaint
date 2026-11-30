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
 *  - a pooled buffer remembers which tiles hold non-default pixels, so
 *    switching it to another surface clears only those and blits only the new
 *    surface's tiles (work ∝ tiles, never ∝ canvas);
 *  - a buffer already holding a surface's current tiles is reused as is (a
 *    tiled surface's pixels cannot change while tiled: any write densifies);
 *  - buffers are held per drawn unit (`begin`/`end` around each unit, nested
 *    for groups) and recycled after it, so a frame holds a handful, not one
 *    per layer; idle ones are freed with the other working targets.
 *
 * Scissor is off while materializing (the bookkeeping needs whole tiles); GL
 * state is saved and restored.
 */
import { TILE_SIZE } from './history/tile-grid';
import { LazyTarget, type TargetPair } from './renderer/lazy-target';
import { restoreGl, saveGl } from './tile-atlas';
import { atlasFor, type LayerSurface, type Rgba4 } from './layer-surface';

interface Entry {
  target: LazyTarget;
  fill: Rgba4;
  /** The pair the bookkeeping below describes (a reallocated pair is blank). */
  pair: TargetPair | null;
  /** Tile keys currently holding non-default pixels. */
  dirty: Set<number>;
  /** The tiles map this buffer currently shows (identity). */
  shows: ReadonlyMap<number, unknown> | null;
  held: boolean;
}

export class TileMaterializer {
  private entries: Entry[] = [];
  private scopes: Entry[][] = [];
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

  /** The surface's pixels as a document-sized texture. */
  textureFor(surface: LayerSurface): WebGLTexture | null {
    const t = surface.tiles();
    if (!t) return null;
    const fill = surface.fill;
    const same = (e: Entry) => e.fill[0] === fill[0] && e.fill[1] === fill[1] && e.fill[2] === fill[2] && e.fill[3] === fill[3];
    let e = this.entries.find((x) => x.shows === t.slots && same(x));
    if (!e || (e.held && e.shows !== t.slots)) e = this.entries.find((x) => !x.held && same(x));
    if (!e) {
      e = { target: new LazyTarget(this.gl, this.size), fill, pair: null, dirty: new Set(), shows: null, held: false };
      this.entries.push(e);
    }
    e.held = true;
    this.scopes[this.scopes.length - 1]?.push(e);
    const pair = e.target.get();
    if (!pair) return null;
    if (pair === e.pair && e.shows === t.slots) return pair.texture;
    this.draw(e, pair, t.slots, t.width, t.height);
    return pair.texture;
  }

  private draw(e: Entry, pair: TargetPair, slots: ReadonlyMap<number, import('./tile-atlas').Slot>, w: number, h: number): void {
    const gl = this.gl;
    const atlas = atlasFor(gl);
    const saved = saveGl(gl);
    this.count++;
    gl.bindFramebuffer(gl.FRAMEBUFFER, pair.framebuffer);
    gl.clearColor(e.fill[0], e.fill[1], e.fill[2], e.fill[3]);
    if (pair !== e.pair) {
      // Fresh (or reallocated) buffer: one full clear, then only tiles.
      gl.disable(gl.SCISSOR_TEST);
      gl.clear(gl.COLOR_BUFFER_BIT);
      e.dirty.clear();
      e.pair = pair;
    } else {
      gl.enable(gl.SCISSOR_TEST);
      for (const key of e.dirty) {
        if (slots.has(key)) continue; // overwritten by a blit below
        gl.scissor((key >>> 16) * TILE_SIZE, (key & 0xffff) * TILE_SIZE, TILE_SIZE, TILE_SIZE);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      gl.disable(gl.SCISSOR_TEST);
    }
    for (const [key, slot] of slots) {
      const x = (key >>> 16) * TILE_SIZE, y = (key & 0xffff) * TILE_SIZE;
      const tw = Math.min(TILE_SIZE, w - x), th = Math.min(TILE_SIZE, h - y);
      const o = atlas.origin(slot);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, atlas.framebufferOf(slot));
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, pair.framebuffer);
      gl.blitFramebuffer(o.x, o.y, o.x + tw, o.y + th, x, y, x + tw, y + th, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    e.dirty = new Set(slots.keys());
    e.shows = slots;
    restoreGl(gl, saved);
  }

  /** Free buffers unused for `idleMs`; true while any is still allocated. */
  releaseIdle(now: number, idleMs: number): boolean {
    for (const e of this.entries) {
      if (!e.held && e.target.releaseIfIdle(now, idleMs)) {
        e.pair = null;
        e.shows = null;
        e.dirty.clear();
      }
    }
    return this.entries.some((e) => e.target.allocated);
  }

  get bytes(): number {
    return this.entries.reduce((n, e) => n + e.target.bytes, 0);
  }

  dispose(): void {
    for (const e of this.entries) e.target.release();
    this.entries = [];
    this.scopes = [];
  }
}
