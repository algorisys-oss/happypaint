/**
 * gpu-pool — keep the engine's GPU memory still while painting (v0.253.5).
 *
 * Every stroke's undo snapshot and every autosave strip used to make a
 * texture the exact size of its region and a pixel buffer for reading it
 * back, then delete both when the read landed: ~3 textures, ~5 buffers and
 * their framebuffers per stroke, each a different size (measured 2026-12-21:
 * 179 textures / 297 buffers made and freed over 60 strokes on a 1600×1200
 * drawing, while the live set stayed at 16 textures). Desktop drivers reuse
 * freed memory at once. On iPad, WebGL runs in WebKit's GPU process on
 * Metal, which hands freed memory back lazily; a footprint that spikes under
 * churn is what iOS kills that process for, taking every context with it.
 * The field losses matched: after a minute or more of normal painting, at a
 * stroke, a save or an open, in 8-bit and 16-bit drawings alike.
 *
 * So these scratch objects are pooled. Sizes are rounded up to the 256 px
 * tile grid (buffers to 256 KiB), so regions of similar size share one
 * object; after the first few strokes, painting and saving allocate nothing.
 *
 * A released texture is reused only after the GPU has finished with it — a
 * fence placed at release must have passed. On ANGLE the next operation on
 * a texture with a pending buffer read waited for that read
 * (async-readback.ts), and reusing one at once would have put that wait back
 * into the stroke's last frame. Buffers are released only after their
 * pixels were copied out, so they are free at once.
 *
 * Idle objects are capped (POOL_IDLE_BYTES); past it the oldest go. After a
 * lost context every object is gone: `resetGpuPool`.
 */
import { colorFormatOf, createFramebuffer, createTexture } from './gl-utils';

/** Pooled sizes round up to this grid (px): the history tile size. */
export const POOL_GRID = 256;
/** Pooled pixel buffers round up to this (bytes). */
export const POOL_BUFFER_STEP = 256 * 1024;
/** Most idle bytes kept for reuse, textures and buffers together. */
export const POOL_IDLE_BYTES = 48 * 1024 * 1024;

export interface PooledTarget {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  /** Allocated size (≥ the size asked for). */
  width: number;
  height: number;
  internalFormat: number;
  bytes: number;
}

interface IdleTarget {
  target: PooledTarget;
  /** Placed at release; the target is reusable once it has passed. */
  fence: WebGLSync | null;
  at: number;
}

interface IdleBuffer {
  buffer: WebGLBuffer;
  bytes: number;
  at: number;
}

interface Pool {
  targets: IdleTarget[];
  buffers: IdleBuffer[];
  /** Sizes of live pooled buffers, so a release knows what it returns. */
  bufferBytes: WeakMap<WebGLBuffer, number>;
  idleBytes: number;
  tick: number;
}

/** Counters for tests and the diagnostic report. */
export const gpuPoolStats = { targetsMade: 0, targetsReused: 0, buffersMade: 0, buffersReused: 0, dropped: 0 };

const pools = new WeakMap<WebGL2RenderingContext, Pool>();

function poolOf(gl: WebGL2RenderingContext): Pool {
  let p = pools.get(gl);
  if (!p) {
    p = { targets: [], buffers: [], bufferBytes: new WeakMap(), idleBytes: 0, tick: 0 };
    pools.set(gl, p);
  }
  return p;
}

const roundUp = (n: number, step: number): number => Math.max(step, Math.ceil(n / step) * step);

function bytesPerPixel(gl: WebGL2RenderingContext, internalFormat: number): number {
  if (internalFormat === gl.RGBA32F) return 16;
  if (internalFormat === gl.RGBA16F) return 8;
  return 4;
}

function fencePassed(gl: WebGL2RenderingContext, fence: WebGLSync | null): boolean {
  if (!fence) return true;
  const s = gl.clientWaitSync(fence, 0, 0);
  return s === gl.ALREADY_SIGNALED || s === gl.CONDITION_SATISFIED;
}

/**
 * A colour texture + framebuffer of at least `width × height`, in the
 * context's colour format. Contents are undefined: blit or clear what you
 * use. Return it with `releaseTarget`.
 */
export function acquireTarget(gl: WebGL2RenderingContext, width: number, height: number): PooledTarget {
  const internalFormat = colorFormatOf(gl).internalFormat;
  const w = roundUp(width, POOL_GRID);
  const h = roundUp(height, POOL_GRID);
  const p = poolOf(gl);
  // The smallest passed idle target that fits, and not more than twice the
  // area asked for (a strip must not hold a whole-page texture).
  let best = -1;
  for (let i = 0; i < p.targets.length; i++) {
    const t = p.targets[i].target;
    if (t.internalFormat !== internalFormat || t.width < w || t.height < h) continue;
    if (t.width * t.height > w * h * 2) continue;
    if (best >= 0 && p.targets[best].target.width * p.targets[best].target.height <= t.width * t.height) continue;
    if (!fencePassed(gl, p.targets[i].fence)) continue;
    best = i;
  }
  if (best >= 0) {
    const [idle] = p.targets.splice(best, 1);
    if (idle.fence) gl.deleteSync(idle.fence);
    p.idleBytes -= idle.target.bytes;
    gpuPoolStats.targetsReused++;
    return idle.target;
  }
  const texture = createTexture(gl, w, h);
  const framebuffer = createFramebuffer(gl, texture);
  gpuPoolStats.targetsMade++;
  return { texture, framebuffer, width: w, height: h, internalFormat, bytes: w * h * bytesPerPixel(gl, internalFormat) };
}

/** Give a target back. Reused once the GPU has passed this point. */
export function releaseTarget(gl: WebGL2RenderingContext, target: PooledTarget): void {
  const p = poolOf(gl);
  if (gl.isContextLost()) return;
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  p.targets.push({ target, fence, at: ++p.tick });
  p.idleBytes += target.bytes;
  trim(gl, p);
}

/** A pixel-pack buffer of at least `bytes`. Return it with `releaseBuffer`. */
export function acquireBuffer(gl: WebGL2RenderingContext, bytes: number): WebGLBuffer {
  const size = roundUp(bytes, POOL_BUFFER_STEP);
  const p = poolOf(gl);
  let best = -1;
  for (let i = 0; i < p.buffers.length; i++) {
    const b = p.buffers[i];
    if (b.bytes < size || b.bytes > size * 2) continue;
    if (best >= 0 && p.buffers[best].bytes <= b.bytes) continue;
    best = i;
  }
  if (best >= 0) {
    const [idle] = p.buffers.splice(best, 1);
    p.idleBytes -= idle.bytes;
    gpuPoolStats.buffersReused++;
    return idle.buffer;
  }
  const buffer = gl.createBuffer();
  if (!buffer) throw new Error('gl.createBuffer returned null');
  const prev = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING) as WebGLBuffer | null;
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
  gl.bufferData(gl.PIXEL_PACK_BUFFER, size, gl.STREAM_READ);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, prev);
  p.bufferBytes.set(buffer, size);
  gpuPoolStats.buffersMade++;
  return buffer;
}

/** Give a buffer back, after its pixels were copied out (or abandoned). */
export function releaseBuffer(gl: WebGL2RenderingContext, buffer: WebGLBuffer): void {
  const p = poolOf(gl);
  const bytes = p.bufferBytes.get(buffer);
  if (bytes === undefined || gl.isContextLost()) {
    if (!gl.isContextLost()) gl.deleteBuffer(buffer);
    return;
  }
  p.buffers.push({ buffer, bytes, at: ++p.tick });
  p.idleBytes += bytes;
  trim(gl, p);
}

/** Drop the oldest idle objects until under the cap. */
function trim(gl: WebGL2RenderingContext, p: Pool): void {
  while (p.idleBytes > POOL_IDLE_BYTES) {
    const t = p.targets[0];
    const b = p.buffers[0];
    if (!t && !b) break;
    if (t && (!b || t.at < b.at)) {
      p.targets.shift();
      p.idleBytes -= t.target.bytes;
      if (t.fence) gl.deleteSync(t.fence);
      gl.deleteFramebuffer(t.target.framebuffer);
      gl.deleteTexture(t.target.texture);
    } else {
      p.buffers.shift();
      p.idleBytes -= b.bytes;
      gl.deleteBuffer(b.buffer);
    }
    gpuPoolStats.dropped++;
  }
}

/** Free every idle object (closing a drawing). */
export function disposeGpuPool(gl: WebGL2RenderingContext): void {
  const p = pools.get(gl);
  if (!p) return;
  if (!gl.isContextLost()) {
    for (const t of p.targets) {
      if (t.fence) gl.deleteSync(t.fence);
      gl.deleteFramebuffer(t.target.framebuffer);
      gl.deleteTexture(t.target.texture);
    }
    for (const b of p.buffers) gl.deleteBuffer(b.buffer);
  }
  pools.delete(gl);
}

/** After a lost context: forget everything (the objects went with it). */
export function resetGpuPool(gl: WebGL2RenderingContext): void {
  pools.delete(gl);
}

/** Idle bytes held for reuse (diagnostics). */
export function gpuPoolIdleBytes(gl: WebGL2RenderingContext): number {
  return pools.get(gl)?.idleBytes ?? 0;
}
