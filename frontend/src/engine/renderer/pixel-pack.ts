/**
 * pixel-pack — read pixels back without making the page wait for the GPU.
 *
 * A plain `readPixels` into page memory waits for EVERYTHING the GPU has
 * queued, not just the pixels asked for: measured on 2026-12-11 (Iris Xe,
 * ANGLE/Vulkan, 4K 16-bit drawing with strokes in flight) a 256-row strip
 * blocked 98–124 ms and a 15 × 9 read 85–100 ms. Read into a pixel buffer
 * instead and copy it out later: issuing took under 1 ms. The copy-out is a
 * round trip too, so it waits for a calm GPU (`waitForCalmGpu`): in the app,
 * with strokes in flight, a copy-out made as soon as its fence passed still
 * waited 80–118 ms.
 *
 * Read from a private copy (a blit), never a live layer: on ANGLE the next
 * operation on a texture with a pending buffer read waited for it
 * (async-readback.ts, round 42 #2).
 */
import type { Rect } from '../history/history';
import { acquireBuffer, releaseBuffer } from './gpu-pool';

export interface PendingRead {
  buffer: WebGLBuffer;
  /** Elements in the result (width × height × 4). */
  length: number;
  float: boolean;
}

/** Queue a read of `rect` of `framebuffer` into a new pixel buffer. Never
 *  waits. Leaves the pack buffer and read framebuffer bindings as they were.
 *  The buffer is pooled (v0.253.5, gpu-pool.ts): no allocation per read. */
export function issueRead(gl: WebGL2RenderingContext, framebuffer: WebGLFramebuffer, rect: Rect, float: boolean): PendingRead {
  const length = rect.width * rect.height * 4;
  const prevRead = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
  const buffer = acquireBuffer(gl, length * (float ? 4 : 1));
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, framebuffer);
  gl.readPixels(rect.x, rect.y, rect.width, rect.height, gl.RGBA, float ? gl.FLOAT : gl.UNSIGNED_BYTE, 0);
  // Every other readPixels in the app reads into an array, which a bound
  // pack buffer turns into INVALID_OPERATION.
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, prevRead);
  return { buffer, length, float };
}

/** A fence after the reads issued so far; flushed so it can signal. */
export function fenceReads(gl: WebGL2RenderingContext): WebGLSync | null {
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  return fence;
}

/** Has the GPU passed this fence? Never waits. A null fence (the driver
 *  refused one) counts as passed: fetching then waits, as readPixels did. */
export function fencePassed(gl: WebGL2RenderingContext, fence: WebGLSync | null): boolean {
  if (!fence) return true;
  const s = gl.clientWaitSync(fence, 0, 0);
  return s === gl.ALREADY_SIGNALED || s === gl.CONDITION_SATISFIED;
}

/** Copy a read's pixels out of its buffer. A round trip: it waits for the
 *  GPU unless the read is done AND the GPU is calm (`waitForCalmGpu`). */
export function fetchReadNow(gl: WebGL2RenderingContext, r: PendingRead): Uint8Array | Float32Array {
  const out = r.float ? new Float32Array(r.length) : new Uint8Array(r.length);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, r.buffer);
  gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, out);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  return out;
}

export function freeRead(gl: WebGL2RenderingContext, r: PendingRead): void {
  releaseBuffer(gl, r.buffer);
}

/** Bytes a read holds on the GPU. */
export function readBytes(r: PendingRead): number {
  return r.length * (r.float ? 4 : 1);
}

/** A fence that passes within this long of being placed means the GPU had
 *  (almost) nothing queued: a synchronous call made at once is cheap. */
export const CALM_FENCE_MS = 12;

/**
 * Wait, without blocking, for a moment when the GPU has caught up with what
 * the page sent it (2026-12-11). Any synchronous WebGL call that returns
 * data (`getBufferSubData`, `readPixels`, `getError`, …) waits for the GPU
 * process to work through EVERYTHING queued before it: while painting a 4K
 * 16-bit drawing that queue ran 80–150 ms deep, and a fetch of finished
 * pixels still blocked that long. So: never while `busy()` (a stroke in
 * progress), and only after a fence placed now passes within CALM_FENCE_MS.
 *
 * True when calm: make the synchronous call AT ONCE, before awaiting
 * anything, or new work queues up again. False when `maxMs` of waiting while
 * NOT busy ran out (the caller proceeds anyway: a GPU that never rests must
 * not stall a save forever; time spent waiting out a stroke does not count,
 * or a long stroke would force the call mid-stroke) or `gone()`.
 */
export async function waitForCalmGpu(
  gl: WebGL2RenderingContext,
  o: { busy: () => boolean; gone: () => boolean; maxMs: number; pollMs?: number },
): Promise<boolean> {
  const pollMs = o.pollMs ?? 2;
  let deadline = performance.now() + o.maxMs;
  const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));
  while (performance.now() < deadline) {
    if (o.gone()) return false;
    if (o.busy()) {
      const t = performance.now();
      await sleep(16);
      deadline += performance.now() - t;
      continue;
    }
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const placed = performance.now();
    let passed = false;
    while (!o.gone() && !o.busy() && performance.now() < deadline) {
      if (fencePassed(gl, fence)) {
        passed = true;
        break;
      }
      await sleep(pollMs);
    }
    if (fence && !o.gone()) gl.deleteSync(fence);
    if (passed && performance.now() - placed <= CALM_FENCE_MS && !o.busy() && !o.gone()) return true;
  }
  return false;
}
