/**
 * gradient-ramp — the GPU half of the gradient model in `utils/gradient.ts`,
 * shared by the Gradient tool (compositor `renderGradientInto`) and the
 * Gradient fill layer (adjustment renderer). One copy of the shape maths and
 * one lookup-texture format, so the two can never drift apart.
 */

import { rgbToLinear } from '../color/color';
import { gradientLut, GRADIENT_SHAPES, LUT_SIZE, type GradientShape, type ResolvedStop } from '../../utils/gradient';

/**
 * GLSL: `gradientT(pos, a, b, shape)` maps a doc-px position to t∈0..1 for a
 * drag a→b (mirrors `shapeT`, line for line), and `sampleRamp(lut, t)` reads
 * the straight-alpha lookup texture.
 */
export const GRADIENT_RAMP_GLSL = `
const float GRAD_TAU = 6.28318530718;
float gradientT(vec2 pos, vec2 a, vec2 b, int shape) {
  vec2 d = pos - a;
  vec2 ab = b - a;
  float len2 = max(dot(ab, ab), 1e-4);
  float along = dot(d, ab) / len2;
  float across = (d.x * ab.y - d.y * ab.x) / len2;
  float t;
  if (shape == 1) t = length(d) / sqrt(len2);
  // atan(0, 0) is undefined in GLSL (NaN on some GPUs): the start point itself is t = 0.
  else if (shape == 2) t = dot(d, d) < 1e-8 ? 0.0 : fract((atan(ab.y, ab.x) - atan(d.y, d.x)) / GRAD_TAU);
  else if (shape == 3) t = abs(along);
  else if (shape == 4) t = abs(along) + abs(across);
  else t = along;
  return clamp(t, 0.0, 1.0);
}
// Linear filtering by hand: RGBA32F isn't filterable without
// OES_texture_float_linear (missing on iOS), and a two-stop ramp is linear in
// the texel index, so this reproduces it exactly.
vec4 sampleRamp(highp sampler2D lut, float t) {
  int n = textureSize(lut, 0).x;
  float x = t * float(n - 1);
  int i0 = int(floor(x));
  int i1 = min(i0 + 1, n - 1);
  return mix(texelFetch(lut, ivec2(i0, 0), 0), texelFetch(lut, ivec2(i1, 0), 0), x - float(i0));
}`;

/** The `shape` uniform for a shape (its index in GRADIENT_SHAPES; unknown → linear). */
export function shapeUniform(shape: GradientShape | undefined): number {
  return Math.max(0, GRADIENT_SHAPES.indexOf(shape ?? 'linear'));
}

/**
 * Upload the stops as a LUT_SIZE×1 RGBA32F texture, creating it when `tex` is
 * null. Scene-linear documents (`linear`) linearise each stop before baking —
 * the order that matches mixing two already-linearised colours. Leaves the
 * texture bound to the active unit.
 */
export function uploadGradientLut(
  gl: WebGL2RenderingContext,
  tex: WebGLTexture | null,
  stops: readonly ResolvedStop[],
  linear: boolean,
): WebGLTexture {
  const lut = gradientLut(stops, linear ? rgbToLinear : undefined);
  let t = tex;
  if (!t) {
    t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, LUT_SIZE, 1, 0, gl.RGBA, gl.FLOAT, lut);
  return t;
}
