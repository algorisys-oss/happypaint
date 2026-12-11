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
 * texture of its own, which costs the CPU nothing. The copy is then read into
 * a pixel buffer at once (renderer/pixel-pack.ts) and freed; the buffer is
 * copied into main memory later, when the editor is idle and a fence says the
 * GPU is done, or at once if the step is undone first. (Until 2026-12-11 the
 * copy itself was read with a plain readPixels when settling, which waited
 * for every stroke painted since: ~125 ms during a save.)
 */
import type { Rect } from './history';
import { createFramebuffer, createTexture } from '../renderer/gl-utils';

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

export function freeCopy(gl: WebGL2RenderingContext, c: RegionCopy): void {
  gl.deleteFramebuffer(c.framebuffer);
  gl.deleteTexture(c.texture);
}
