import { createProgram } from '../renderer/gl-utils';
import type { Size } from '../../utils/coords';

/**
 * LiquifyRenderer — a single forward-warp pass. For each output pixel it samples
 * the source from a displaced position within the brush radius (smooth
 * falloff), giving push / twirl / pinch / expand distortions. The caller copies
 * the layer into a work texture and warps it back into the layer per dab, so
 * distortion accumulates (no read-write feedback on the same texture).
 */

export type LiquifyMode = 'push' | 'twirl-left' | 'twirl-right' | 'pinch' | 'expand' | 'reconstruct';

const MODE_INDEX: Record<LiquifyMode, number> = {
  push: 0,
  'twirl-left': 1,
  'twirl-right': 2,
  pinch: 3,
  expand: 4,
  reconstruct: 5,
};

const VERTEX_SRC = `#version 300 es
out vec2 v_uv;
void main() {
  vec2 uv = vec2(float((gl_VertexID & 1) << 1), float(gl_VertexID & 2));
  v_uv = uv;
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_src;
uniform sampler2D u_orig;
uniform vec2 u_doc;
uniform vec2 u_center;
uniform vec2 u_prev;
uniform float u_radius;
uniform float u_strength;
uniform int u_mode;
in vec2 v_uv;
out vec4 outColor;
void main() {
  vec2 P = v_uv * u_doc;
  float dd = distance(P, u_center) / max(u_radius, 1.0);
  if (u_mode == 5) {                                // reconstruct → toward original
    float w = dd < 1.0 ? (1.0 - dd * dd) * (1.0 - dd * dd) * u_strength : 0.0;
    outColor = mix(texture(u_src, v_uv), texture(u_orig, v_uv), w);
    return;
  }
  vec2 src = P;
  if (dd < 1.0) {
    float f = 1.0 - dd * dd;
    float w = f * f * u_strength;
    if (u_mode == 0) {
      src = P - w * (u_center - u_prev);            // push
    } else if (u_mode == 1 || u_mode == 2) {
      float ang = w * 0.6 * (u_mode == 1 ? 1.0 : -1.0); // twirl L / R
      vec2 d = P - u_center;
      float c = cos(ang), s = sin(ang);
      src = u_center + vec2(c * d.x - s * d.y, s * d.x + c * d.y);
    } else if (u_mode == 3) {
      src = P + w * 0.5 * (P - u_center);           // pinch
    } else {
      src = P - w * 0.5 * (P - u_center);           // expand
    }
  }
  outColor = texture(u_src, clamp(src / u_doc, 0.0, 1.0));
}`;

export class LiquifyRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.program = createProgram(gl, VERTEX_SRC, FRAGMENT_SRC);
    const vao = gl.createVertexArray();
    if (!vao) throw new Error('gl.createVertexArray returned null');
    this.vao = vao;
  }

  /**
   * Warp `src` into `dstFbo` for one dab at `center` (coming from `prev`).
   * `region` (doc/framebuffer px, bottom-left origin) scissors the write to the
   * brush footprint so a dab only touches its own pixels — the iPad win. The
   * full-doc viewport keeps the shader's `P = v_uv * doc` mapping intact.
   */
  apply(
    src: WebGLTexture,
    orig: WebGLTexture,
    dstFbo: WebGLFramebuffer,
    doc: Size,
    mode: LiquifyMode,
    center: [number, number],
    prev: [number, number],
    radius: number,
    strength: number,
    region: { x: number; y: number; w: number; h: number },
  ): void {
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, dstFbo);
    gl.viewport(0, 0, doc.width, doc.height);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(region.x, region.y, region.w, region.h);
    const u = (n: string) => gl.getUniformLocation(this.program, n);
    gl.uniform2f(u('u_doc'), doc.width, doc.height);
    gl.uniform2f(u('u_center'), center[0], center[1]);
    gl.uniform2f(u('u_prev'), prev[0], prev[1]);
    gl.uniform1f(u('u_radius'), radius);
    gl.uniform1f(u('u_strength'), strength);
    gl.uniform1i(u('u_mode'), MODE_INDEX[mode]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src);
    gl.uniform1i(u('u_src'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, orig);
    gl.uniform1i(u('u_orig'), 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this.gl.deleteVertexArray(this.vao);
  }
}
