import { createGl, releaseGl } from '../../engine/renderer/gl-contexts';
import { BrushEngine } from '../../engine/brush/brush-engine';
import type { BrushSettings } from '../../engine/brush/brush-presets';
import type { Rgb } from '../../engine/color/color';
import type { StampPoint } from '../../engine/stroke/stroke';
import { createFramebuffer, createProgram, createTexture } from '../../engine/renderer/gl-utils';

/**
 * BrushTryCanvas — an interactive scratch surface for the brush editor (the
 * "try the brush" window à la Krita / Procreate). Unlike BrushPreview (which
 * renders a fixed sample stroke), this keeps a persistent FBO that accumulates
 * the strokes you draw with the pointer, so you can test a brush live while you
 * tweak it. Strokes go through the real BrushEngine, so every dynamic (tip,
 * grain, pressure/tilt curves) behaves exactly as on the canvas. Wet color-mix
 * needs the layer pickup path and is not simulated here (same as BrushPreview).
 */

const BLIT_VS = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const BLIT_FS = `#version 300 es
precision mediump float;
uniform sampler2D u_tex;
in vec2 v_uv;
out vec4 o;
void main() { o = texture(u_tex, v_uv); }`;

export class BrushTryCanvas {
  private readonly gl: WebGL2RenderingContext;
  private readonly engine: BrushEngine;
  private readonly tex: WebGLTexture;
  private readonly fbo: WebGLFramebuffer;
  private readonly blit: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly w: number;
  private readonly h: number;

  constructor(canvas: HTMLCanvasElement) {
    const gl = createGl(canvas, 'brush-try', { alpha: false, premultipliedAlpha: false });
    if (!gl) throw new Error('webgl2 unavailable');
    this.gl = gl;
    this.w = canvas.width;
    this.h = canvas.height;
    this.engine = new BrushEngine(gl);
    this.tex = createTexture(gl, this.w, this.h);
    this.fbo = createFramebuffer(gl, this.tex);
    this.blit = createProgram(gl, BLIT_VS, BLIT_FS);
    const vao = gl.createVertexArray();
    if (!vao) throw new Error('createVertexArray returned null');
    this.vao = vao;
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(this.blit, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    // Start from a clean (transparent) scratch layer over white.
    this.clear();
  }

  /** Composite the persistent stroke texture over white onto the visible canvas. */
  private composite(): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.w, this.h);
    gl.clearColor(1, 1, 1, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.blit);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // premultiplied over
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.uniform1i(gl.getUniformLocation(this.blit, 'u_tex'), 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }

  begin(brush: BrushSettings, color: Rgb, first: StampPoint): void {
    this.engine.begin(
      brush,
      color,
      { framebuffer: this.fbo, width: this.w, height: this.h, mask: null },
      first,
    );
    this.composite();
  }

  add(points: StampPoint[]): void {
    if (!this.engine.active || points.length === 0) return;
    this.engine.add(points);
    this.composite();
  }

  end(): void {
    if (this.engine.active) this.engine.end();
    this.composite();
  }

  /** Wipe the scratch layer back to blank. */
  clear(): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, this.w, this.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.composite();
  }

  dispose(): void {
    const gl = this.gl;
    this.engine.dispose();
    gl.deleteTexture(this.tex);
    gl.deleteFramebuffer(this.fbo);
    gl.deleteProgram(this.blit);
    gl.deleteVertexArray(this.vao);
    // Free the context now, not at garbage collection (v0.252.7): this
    // preview is made on every open of the brush panel, and WebKit caps the
    // live contexts a page may hold — past the cap it drops the drawing's.
    releaseGl(gl);
  }
}
