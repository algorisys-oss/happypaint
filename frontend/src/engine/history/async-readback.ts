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
 *
 * The copy textures are pooled (v0.253.5, renderer/gpu-pool.ts): one texture
 * per stroke, each a different size, made and deleted, was the churn iPad's
 * GPU process could not take. A copy may be larger than its rect; only
 * `rect.width × rect.height` at its origin holds the region.
 */
import type { Rect } from './history';
import { acquireTarget, releaseTarget, type PooledTarget } from '../renderer/gpu-pool';

export interface RegionCopy {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  rect: Rect;
  /** The pooled target behind it (absent: a texture the caller owns). */
  pooled?: PooledTarget;
}

/** Copy `rect` of `framebuffer` to the origin of a pooled texture (GPU only). */
export function copyRegion(gl: WebGL2RenderingContext, framebuffer: WebGLFramebuffer, rect: Rect): RegionCopy {
  const read = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
  const draw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
  const scissor = gl.isEnabled(gl.SCISSOR_TEST);
  const pooled = acquireTarget(gl, rect.width, rect.height);
  const fbo = pooled.framebuffer;
  gl.disable(gl.SCISSOR_TEST);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, framebuffer);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fbo);
  gl.blitFramebuffer(rect.x, rect.y, rect.x + rect.width, rect.y + rect.height, 0, 0, rect.width, rect.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
  if (scissor) gl.enable(gl.SCISSOR_TEST);
  return { texture: pooled.texture, framebuffer: fbo, rect, pooled };
}

/** Done with a copy: back to the pool (reused once the GPU passes this point). */
export function freeCopy(gl: WebGL2RenderingContext, c: RegionCopy): void {
  if (c.pooled) {
    releaseTarget(gl, c.pooled);
    return;
  }
  gl.deleteFramebuffer(c.framebuffer);
  gl.deleteTexture(c.texture);
}
