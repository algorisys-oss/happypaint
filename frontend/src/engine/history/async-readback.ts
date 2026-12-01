/**
 * async-readback — take stroke snapshots without waiting for the GPU (round 42 #2).
 *
 * At the end of a stroke the engine read the stroke's area back for undo,
 * before and after flattening it, with `readPixels` into client memory: the
 * CPU waited for the GPU each time, 15–115 ms per stroke on a 3840×2160
 * 16-bit drawing. Reading into a pixel buffer instead did not help on ANGLE:
 * the next operation on that texture waited for the copy anyway (~20 ms per
 * large region).
 *
 * So the snapshot is a GPU-to-GPU copy: `copyRegion` blits the region into a
 * texture of its own, which costs the CPU nothing. The readback into main
 * memory (`takeCopy`) happens later, when the editor is idle, after a fence
 * says the GPU is done, or at once if the step is undone first.
 */
import type { Rect } from './history';
import { createFramebuffer, createTexture, isFloatColor } from '../renderer/gl-utils';

export interface RegionCopy {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  rect: Rect;
}

/** Copy `rect` of `framebuffer` into a new texture of its size (GPU only). */
export function copyRegion(gl: WebGL2RenderingContext, framebuffer: WebGLFramebuffer, rect: Rect): RegionCopy {
  const read = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
  const draw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
  const scissor = gl.isEnabled(gl.SCISSOR_TEST);
  const texture = createTexture(gl, rect.width, rect.height);
  const fbo = createFramebuffer(gl, texture);
  gl.disable(gl.SCISSOR_TEST);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, framebuffer);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fbo);
  gl.blitFramebuffer(rect.x, rect.y, rect.x + rect.width, rect.y + rect.height, 0, 0, rect.width, rect.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
  if (scissor) gl.enable(gl.SCISSOR_TEST);
  return { texture, framebuffer: fbo, rect };
}

/** The copy's pixels in main memory (waits for the GPU if it has not finished). */
export function takeCopy(gl: WebGL2RenderingContext, c: RegionCopy): Uint8Array | Float32Array {
  const float = isFloatColor(gl);
  const n = c.rect.width * c.rect.height * 4;
  const out = float ? new Float32Array(n) : new Uint8Array(n);
  const read = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, c.framebuffer);
  gl.readPixels(0, 0, c.rect.width, c.rect.height, gl.RGBA, float ? gl.FLOAT : gl.UNSIGNED_BYTE, out);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
  return out;
}

export function freeCopy(gl: WebGL2RenderingContext, c: RegionCopy): void {
  gl.deleteFramebuffer(c.framebuffer);
  gl.deleteTexture(c.texture);
}

/** Bytes a copy holds on the GPU. */
export function copyBytes(gl: WebGL2RenderingContext, c: RegionCopy): number {
  return c.rect.width * c.rect.height * (isFloatColor(gl) ? 16 : 4);
}

/** Has the GPU passed this fence? Never waits. */
export function fenceDone(gl: WebGL2RenderingContext, fence: WebGLSync): boolean {
  const s = gl.clientWaitSync(fence, 0, 0);
  return s === gl.ALREADY_SIGNALED || s === gl.CONDITION_SATISFIED;
}
