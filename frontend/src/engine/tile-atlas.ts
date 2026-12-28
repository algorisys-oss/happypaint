/**
 * tile-atlas — shared GPU storage for 256² layer tiles (round 42 step 4c).
 *
 * A tiled layer keeps only its non-default tiles, each in a slot of an atlas
 * page: a 2048² texture of the context's colour format holding 8 × 8 slots.
 * Pages are allocated as slots are needed and deleted when they empty, so a
 * single tile never pins more than one page (32 MB at 16-bit float). Copies in
 * and out are NEAREST `blitFramebuffer`s between textures of the same format,
 * which are bit-exact.
 *
 * Also here: the occupancy pass that finds which tiles of a dense texture
 * differ from a default value, on the GPU, reading back one byte per tile.
 * See docs/gpu-memory-plan.md §4c.
 */
import { createFramebuffer, createProgram, createTexture } from './renderer/gl-utils';
import { TILE_SIZE } from './history/tile-grid';
import { fetchReadNow, freeRead, issueRead, type PendingRead } from './renderer/pixel-pack';

/** A queued occupancy readback (one RGBA8 texel per tile). */
export interface OccupancyRead {
  read: PendingRead;
  cols: number;
  rows: number;
}

/** The occupied tiles, [tx, ty], from an occupancy readback's bytes. */
export function occupancyTiles(out: Uint8Array | Float32Array, cols: number, rows: number): [number, number][] {
  const tiles: [number, number][] = [];
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) if (out[(ty * cols + tx) * 4] > 127) tiles.push([tx, ty]);
  }
  return tiles;
}

export interface Slot {
  page: number;
  /** Slot index within the page. */
  index: number;
}

interface Page {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  used: Set<number>;
}

/**
 * GL state the atlas operations change, saved and restored around them.
 * Not the scissor box: reading it is a round trip to the GPU process, which
 * waits behind queued work (up to 52 ms while painting, 2026-12-12). None of
 * these operations moves it (they turn the test off), so the box a partial
 * composite set (v0.215.6) is never disturbed. Keep it so: reset a sub-rect
 * by blitting, as tile-materializer does, not by a scissored clear.
 */
export interface SavedGl {
  read: WebGLFramebuffer | null;
  draw: WebGLFramebuffer | null;
  program: WebGLProgram | null;
  vao: WebGLVertexArrayObject | null;
  viewport: Int32Array;
  scissor: boolean;
  blend: boolean;
}

export function saveGl(gl: WebGL2RenderingContext): SavedGl {
  return {
    read: gl.getParameter(gl.READ_FRAMEBUFFER_BINDING),
    draw: gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING),
    program: gl.getParameter(gl.CURRENT_PROGRAM),
    vao: gl.getParameter(gl.VERTEX_ARRAY_BINDING),
    viewport: gl.getParameter(gl.VIEWPORT),
    scissor: gl.isEnabled(gl.SCISSOR_TEST),
    blend: gl.isEnabled(gl.BLEND),
  };
}

export function restoreGl(gl: WebGL2RenderingContext, s: SavedGl): void {
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, s.read);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, s.draw);
  gl.useProgram(s.program);
  gl.bindVertexArray(s.vao);
  gl.viewport(s.viewport[0], s.viewport[1], s.viewport[2], s.viewport[3]);
  if (s.scissor) gl.enable(gl.SCISSOR_TEST);
  else gl.disable(gl.SCISSOR_TEST);
  if (s.blend) gl.enable(gl.BLEND);
  else gl.disable(gl.BLEND);
}

const OCCUPANCY_VS = `#version 300 es
void main() {
  // One triangle covering the target.
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const OCCUPANCY_FS = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D u_src;
uniform vec4 u_fill;
uniform ivec2 u_size;
out vec4 outColor;
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  ivec2 a = t * ${TILE_SIZE};
  ivec2 b = min(a + ${TILE_SIZE}, u_size);
  float hit = 0.0;
  for (int y = a.y; y < b.y; y++) {
    for (int x = a.x; x < b.x; x++) {
      if (texelFetch(u_src, ivec2(x, y), 0) != u_fill) { hit = 1.0; break; }
    }
    if (hit > 0.0) break;
  }
  outColor = vec4(hit);
}`;

export class TileAtlas {
  /** Page edge in px: 2048 (8 × 8 slots) unless the GPU caps textures lower. */
  readonly pageSize: number;
  private readonly perRow: number;
  private pages: (Page | null)[] = [];
  private occupancyProgram: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;

  constructor(private readonly gl: WebGL2RenderingContext) {
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    this.pageSize = Math.max(TILE_SIZE, Math.min(2048, Math.floor(max / TILE_SIZE) * TILE_SIZE));
    this.perRow = this.pageSize / TILE_SIZE;
  }

  get slotsPerPage(): number {
    return this.perRow * this.perRow;
  }

  /** Pages allocated right now (diagnostics, memory accounting). */
  get pageCount(): number {
    return this.pages.filter((p) => p !== null).length;
  }

  /** Bytes the pages hold, at `bpp` bytes per pixel. */
  bytes(bpp: number): number {
    return this.pageCount * this.pageSize * this.pageSize * bpp;
  }

  alloc(): Slot {
    for (let p = 0; p < this.pages.length; p++) {
      const page = this.pages[p];
      if (!page || page.used.size >= this.slotsPerPage) continue;
      for (let i = 0; i < this.slotsPerPage; i++) {
        if (!page.used.has(i)) {
          page.used.add(i);
          return { page: p, index: i };
        }
      }
    }
    const texture = createTexture(this.gl, this.pageSize, this.pageSize);
    const page: Page = { texture, framebuffer: createFramebuffer(this.gl, texture), used: new Set([0]) };
    const free = this.pages.indexOf(null);
    const p = free >= 0 ? free : this.pages.length;
    this.pages[p] = page;
    return { page: p, index: 0 };
  }

  free(slot: Slot): void {
    const page = this.pages[slot.page];
    if (!page) return;
    page.used.delete(slot.index);
    if (page.used.size === 0) {
      this.gl.deleteFramebuffer(page.framebuffer);
      this.gl.deleteTexture(page.texture);
      this.pages[slot.page] = null;
    }
  }

  /** The slot's pixel origin within its page. */
  origin(slot: Slot): { x: number; y: number } {
    return { x: (slot.index % this.perRow) * TILE_SIZE, y: Math.floor(slot.index / this.perRow) * TILE_SIZE };
  }

  /** The page texture holding `slot` (uploads write into it directly). */
  textureOf(slot: Slot): WebGLTexture {
    const page = this.pages[slot.page];
    if (!page) throw new Error('tile-atlas: slot on a freed page');
    return page.texture;
  }

  framebufferOf(slot: Slot): WebGLFramebuffer {
    const page = this.pages[slot.page];
    if (!page) throw new Error('tile-atlas: slot on a freed page');
    return page.framebuffer;
  }

  /**
   * Which 256² tiles of `texture` (w × h) hold anything but `fill`
   * (premultiplied RGBA, 0–1)? A list of [tx, ty]. One GPU pass into a
   * cols × rows target, one byte per tile read back. Saves/restores GL state.
   * Waits for the GPU: idle packing uses `issueOccupancy` instead.
   */
  occupied(texture: WebGLTexture, w: number, h: number, fill: readonly [number, number, number, number]): [number, number][] {
    const q = this.issueOccupancy(texture, w, h, fill);
    try {
      return occupancyTiles(fetchReadNow(this.gl, q.read), q.cols, q.rows);
    } finally {
      freeRead(this.gl, q.read);
    }
  }

  /**
   * Queue the occupancy pass and its readback into a pixel buffer; never
   * waits (2026-12-11: the plain readPixels of 15 × 9 bytes waited ~70 ms
   * for the strokes in flight). Fence it, then `occupancyTiles` the result.
   */
  issueOccupancy(texture: WebGLTexture, w: number, h: number, fill: readonly [number, number, number, number]): OccupancyRead {
    const gl = this.gl;
    const cols = Math.ceil(w / TILE_SIZE);
    const rows = Math.ceil(h / TILE_SIZE);
    if (!this.occupancyProgram) {
      this.occupancyProgram = createProgram(gl, OCCUPANCY_VS, OCCUPANCY_FS);
      this.vao = gl.createVertexArray();
    }
    const saved = saveGl(gl);
    // Work on texture unit 0 only, and put back what was bound there.
    const unit = gl.getParameter(gl.ACTIVE_TEXTURE) as number;
    gl.activeTexture(gl.TEXTURE0);
    const tex0 = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null;
    const target = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, target);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
    gl.viewport(0, 0, cols, rows);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(this.occupancyProgram);
    gl.bindVertexArray(this.vao);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(gl.getUniformLocation(this.occupancyProgram, 'u_src'), 0);
    gl.uniform4f(gl.getUniformLocation(this.occupancyProgram, 'u_fill'), fill[0], fill[1], fill[2], fill[3]);
    gl.uniform2i(gl.getUniformLocation(this.occupancyProgram, 'u_size'), w, h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const read = issueRead(gl, fbo, { x: 0, y: 0, width: cols, height: rows }, false);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(target);
    gl.bindTexture(gl.TEXTURE_2D, tex0);
    gl.activeTexture(unit);
    restoreGl(gl, saved);
    return { read, cols, rows };
  }

  /** Free everything (engine dispose). After a lost context call `forget`. */
  dispose(): void {
    for (const p of this.pages) {
      if (!p) continue;
      this.gl.deleteFramebuffer(p.framebuffer);
      this.gl.deleteTexture(p.texture);
    }
    this.pages = [];
    if (this.occupancyProgram) this.gl.deleteProgram(this.occupancyProgram);
    if (this.vao) this.gl.deleteVertexArray(this.vao);
    this.occupancyProgram = null;
    this.vao = null;
  }

  /** The context was lost: its objects are gone; drop the references. */
  forget(): void {
    this.pages = [];
    this.occupancyProgram = null;
    this.vao = null;
  }
}
