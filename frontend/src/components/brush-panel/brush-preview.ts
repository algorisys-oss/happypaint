import { createGl, releaseGl, type GlOwner } from '../../engine/renderer/gl-contexts';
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
uniform float u_alpha;        // dims smear-only brushes that can't show their blend
in vec2 v_uv;
out vec4 o;
void main() { o = texture(u_tex, v_uv) * u_alpha; }`;

export class BrushPreview {
  private readonly gl: WebGL2RenderingContext;
  private readonly engine: BrushEngine;
  private readonly tex: WebGLTexture;
  private readonly fbo: WebGLFramebuffer;
  private readonly blit: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly w: number;
  private readonly h: number;

  /** `owner`: the brush-library thumbnails share one preview for the page's
   *  life; every other preview is released by `dispose`. */
  constructor(canvas: HTMLCanvasElement, owner: GlOwner = 'brush-preview') {
    const gl = createGl(canvas, owner, {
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

  /**
   * Adapt a brush so a single small swatch reads as a representative *stroke*:
   *   1. Scale an oversized brush down to fit — a 240px stamp in a 46px swatch
   *      would otherwise overflow into a featureless interior crop (no falloff,
   *      no stroke). Size-coupled lengths (taper, grain tile) scale with it so
   *      the brush keeps its character at the smaller size.
   *   2. Report a deposit-alpha for smear-dominant wet brushes (Blender, Fan
   *      Blender): they paint almost no colour of their own (high `wet.mix`),
   *      but the preview has no underlying canvas to smear, so a full deposit
   *      masquerades as solid ink. Dimming the composite reads as a soft blend.
   */
  private forPreview(brush: BrushSettings): { brush: BrushSettings; depositAlpha: number } {
    let b = brush;
    const maxStamp = this.h * 0.85;
    if (brush.size > maxStamp) {
      const k = maxStamp / brush.size;
      b = {
        ...b,
        size: brush.size * k,
        taper: b.taper ? { entry: b.taper.entry * k, exit: b.taper.exit * k } : b.taper,
        grain: b.grain ? { ...b.grain, scale: b.grain.scale * k } : b.grain,
      };
    }
    const mix = brush.wet?.mix ?? 0;
    // mix .7→.95 ramps the deposit from full down to ~0.2 (a faint blend).
    const depositAlpha = mix > 0.7 ? Math.max(0.2, 1 - ((mix - 0.7) / 0.25) * 0.8) : 1;
    return { brush: b, depositAlpha };
  }

  render(brush: BrushSettings, color: Rgb): void {
    const gl = this.gl;
    const { brush: pv, depositAlpha } = this.forPreview(brush);
    // Stroke into the (transparent) FBO via the real brush engine.
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, this.w, this.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const pts = this.samplePath();
    this.engine.begin(pv, color, { framebuffer: this.fbo, width: this.w, height: this.h, mask: null }, pts[0]);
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
    gl.uniform1f(gl.getUniformLocation(this.blit, 'u_alpha'), depositAlpha);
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
    // Free the context now, not at garbage collection (v0.252.7): this
    // preview is made on every open of the brush panel, and WebKit caps the
    // live contexts a page may hold — past the cap it drops the drawing's.
    releaseGl(gl);
  }
}
