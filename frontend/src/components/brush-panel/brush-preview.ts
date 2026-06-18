import { BrushEngine } from '../../engine/brush/brush-engine';
import type { BrushSettings } from '../../engine/brush/brush-presets';
import type { Rgb } from '../../engine/color/color';
import type { StampPoint } from '../../engine/stroke/stroke';
import { createFramebuffer, createProgram, createTexture } from '../../engine/renderer/gl-utils';

/**
 * BrushPreview — renders a sample tapered S-stroke with the current brush into
 * an offscreen FBO (via the real BrushEngine), then composites it over white on
 * the visible preview canvas. Reusing BrushEngine means the preview honours
 * every dynamic (tips, grain, dynamics, wet is excluded — it needs the layer).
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

export class BrushPreview {
  private readonly gl: WebGL2RenderingContext;
  private readonly engine: BrushEngine;
  private readonly tex: WebGLTexture;
  private readonly fbo: WebGLFramebuffer;
  private readonly blit: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly w: number;
  private readonly h: number;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      premultipliedAlpha: false,
      // Keep the buffer so callers can snapshot it with toDataURL (thumbnails).
      preserveDrawingBuffer: true,
    });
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
  }

  private samplePath(): StampPoint[] {
    const pts: StampPoint[] = [];
    const n = Math.max(24, Math.round(this.w / 2));
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      pts.push({
        x: this.w * 0.08 + f * this.w * 0.84,
        y: this.h * 0.5 + Math.sin(f * Math.PI * 2) * this.h * 0.26,
        pressure: Math.max(0.04, Math.sin(f * Math.PI)), // taper both ends
        tiltX: 0.45, // a little tilt so tilt-shaped brushes show their nib
        tiltY: 0,
        t: i * 12, // ~constant speed
      });
    }
    return pts;
  }

  render(brush: BrushSettings, color: Rgb): void {
    const gl = this.gl;
    // Stroke into the (transparent) FBO via the real brush engine.
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, this.w, this.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const pts = this.samplePath();
    this.engine.begin(brush, color, { framebuffer: this.fbo, width: this.w, height: this.h, mask: null }, pts[0]);
    this.engine.add(pts.slice(1));
    this.engine.end();

    // Composite the stroke over a white background on the visible canvas.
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

  dispose(): void {
    const gl = this.gl;
    this.engine.dispose();
    gl.deleteTexture(this.tex);
    gl.deleteFramebuffer(this.fbo);
    gl.deleteProgram(this.blit);
    gl.deleteVertexArray(this.vao);
  }
}
