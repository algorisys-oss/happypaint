import { createProgram } from '../renderer/gl-utils';

/**
 * HeightRenderer — wet-engine Phase 3 (docs/wet-engine-spec.md): the impasto
 * height field. Thick brushes stamp paint **height** into a document-level
 * RGBA16F texture (R = height); the compositor's final present shades the
 * artwork with a normal-from-height relief light, so thick strokes catch
 * light along their ridges like real oil paint.
 *
 * Document-level by design (like paper grain): impasto is a property of the
 * physical paint surface, not of any one layer, and it persists after the
 * wet simulation dries. Slice simplifications (tracked in todo.md): height
 * is not serialized (flat after reload), not in undo history, and the eraser
 * doesn't scrape it back yet.
 */

const HEIGHT_VERT = `#version 300 es
in vec2 a_corner;              // unit quad
in vec4 a_dab;                 // cx, cy (doc px), radius, amount
uniform vec2 u_docSize;
out vec2 v_local;
out float v_amount;
void main() {
  v_local = a_corner;
  v_amount = a_dab.w;
  vec2 pos = a_dab.xy + a_corner * a_dab.z;
  gl_Position = vec4(pos / u_docSize * 2.0 - 1.0, 0.0, 1.0);
}`;

const HEIGHT_FRAG = `#version 300 es
precision highp float;
in vec2 v_local;
in float v_amount;
out vec4 outColor;
void main() {
  float d = length(v_local);
  // Bristly dome: full height through the body, quick falloff at the rim —
  // ridges form where strokes overlap and along their edges.
  float cov = (1.0 - smoothstep(0.5, 1.0, d)) * v_amount;
  outColor = vec4(cov, 0.0, 0.0, 0.0); // additive build-up
}`;

export interface HeightDab {
  x: number;
  y: number;
  radius: number;
  amount: number;
}

export class HeightRenderer {
  private readonly gl: WebGL2RenderingContext;
  readonly supported: boolean;
  private program!: WebGLProgram;
  private uDocSize: WebGLUniformLocation | null = null;
  private vao!: WebGLVertexArrayObject;
  private dabBuffer!: WebGLBuffer;
  private tex: WebGLTexture | null = null;
  private fbo: WebGLFramebuffer | null = null;
  private width = 0;
  private height = 0;

  private static readonly DAB_FLOATS = 4;
  private static readonly DAB_BATCH = 256;
  private dabData = new Float32Array(HeightRenderer.DAB_BATCH * HeightRenderer.DAB_FLOATS);

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.supported = !!gl.getExtension('EXT_color_buffer_float');
    if (!this.supported) return;
    this.program = createProgram(gl, HEIGHT_VERT, HEIGHT_FRAG);
    this.uDocSize = gl.getUniformLocation(this.program, 'u_docSize');
    const vao = gl.createVertexArray();
    const dabBuffer = gl.createBuffer();
    const cornerBuf = gl.createBuffer();
    if (!vao || !dabBuffer || !cornerBuf) throw new Error('height buffers failed');
    this.vao = vao;
    this.dabBuffer = dabBuffer;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const cornerLoc = gl.getAttribLocation(this.program, 'a_corner');
    gl.enableVertexAttribArray(cornerLoc);
    gl.vertexAttribPointer(cornerLoc, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, dabBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.dabData.byteLength, gl.DYNAMIC_DRAW);
    const dabLoc = gl.getAttribLocation(this.program, 'a_dab');
    gl.enableVertexAttribArray(dabLoc);
    gl.vertexAttribPointer(dabLoc, 4, gl.FLOAT, false, HeightRenderer.DAB_FLOATS * 4, 0);
    gl.vertexAttribDivisor(dabLoc, 1);
    gl.bindVertexArray(null);
  }

  get active(): boolean {
    return this.tex !== null;
  }

  get texture(): WebGLTexture | null {
    return this.tex;
  }

  get size(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }

  /** Lazily (re)allocate at the document size. */
  ensure(width: number, height: number): boolean {
    if (!this.supported) return false;
    if (this.tex && this.width === width && this.height === height) return true;
    this.release();
    const gl = this.gl;
    const tex = gl.createTexture();
    if (!tex) return false;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    const fbo = gl.createFramebuffer();
    if (!fbo) {
      gl.deleteTexture(tex);
      return false;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.tex = tex;
    this.fbo = fbo;
    this.width = width;
    this.height = height;
    return true;
  }

  /** Additively stamp height dabs. */
  stamp(dabs: HeightDab[]): void {
    if (!this.tex || dabs.length === 0) return;
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.program);
    gl.uniform2f(this.uDocSize, this.width, this.height);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.bindVertexArray(this.vao);
    for (let start = 0; start < dabs.length; start += HeightRenderer.DAB_BATCH) {
      const n = Math.min(HeightRenderer.DAB_BATCH, dabs.length - start);
      for (let i = 0; i < n; i++) {
        const d = dabs[start + i];
        const o = i * HeightRenderer.DAB_FLOATS;
        this.dabData[o] = d.x;
        this.dabData[o + 1] = d.y;
        this.dabData[o + 2] = d.radius;
        this.dabData[o + 3] = d.amount;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.dabBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.dabData.subarray(0, n * HeightRenderer.DAB_FLOATS));
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  release(): void {
    const gl = this.gl;
    if (this.fbo) gl.deleteFramebuffer(this.fbo);
    if (this.tex) gl.deleteTexture(this.tex);
    this.fbo = null;
    this.tex = null;
    this.width = this.height = 0;
  }

  dispose(): void {
    this.release();
    if (this.supported) this.gl.deleteProgram(this.program);
  }
}
