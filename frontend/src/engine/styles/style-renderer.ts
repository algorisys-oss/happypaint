/**
 * StyleRenderer — draws a layer's styles (engine/styles/layer-styles.ts) at
 * composite time. Two parts:
 *
 * 1. **A signed distance field** of the layer's silhouette (alpha ≥ ½), built
 *    on the GPU by jump flooding (Rong & Tan 2006): seed every pixel with the
 *    offset to its nearest inside and nearest outside pixel, then halve the
 *    step each pass. Only as many passes as the effects' reach needs (a 3 px
 *    stroke is 3 passes, a 60 px shadow 7), and the result is cached per layer
 *    until its pixels change, because this is the expensive part. Offsets are
 *    stored relative to the pixel, so they are small integers and exact in
 *    16-bit float (absolute coordinates would not be, past 2048 px).
 * 2. **One shader pass** that reads the field and the layer's pixels and
 *    stacks every effect in Photoshop's order: drop shadow, outer glow and an
 *    outside stroke beneath the pixels; colour and gradient overlays, inner
 *    glow, inner shadow and inside/centre strokes over them. Cheap enough to
 *    run every frame, so overlays follow a stroke in progress live while the
 *    field (and so the outline and shadow) catches up when the stroke lands —
 *    the trade the spec makes.
 *
 * Glow and shadow softness is a smooth falloff over distance, which is
 * Photoshop's "Precise" technique, not a Gaussian blur; it needs no blur
 * passes and keeps a hard shadow (size 0) hard.
 *
 * Without renderable float textures (EXT_color_buffer_float), `available` is
 * false and the compositor draws layers unstyled rather than failing.
 */

import { createFramebuffer, createProgram, createTexture, isFloatColor } from '../renderer/gl-utils';
import { GRADIENT_RAMP_GLSL, shapeUniform, uploadGradientLut } from '../renderer/gradient-ramp';
import { hexToRgb01, rgbToLinear } from '../color/color';
import { activeEffects, effectOf, effectReach, shadowOffset, type LayerStyles } from './layer-styles';

const VERTEX_SRC = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos;
  gl_Position = vec4(a_pos * 2.0 - 1.0, 0.0, 1.0);
}`;

/** "No seed found" — far past any reach, still exact in half float. */
const NONE = 30000.0;

const SEED_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_src;
out vec4 o;
void main() {
  float a = texelFetch(u_src, ivec2(gl_FragCoord.xy), 0).a;
  bool inside = a >= 0.5;
  // rg → nearest inside pixel, ba → nearest outside pixel (offsets from here).
  o = vec4(inside ? vec2(0.0) : vec2(${NONE.toFixed(1)}), inside ? vec2(${NONE.toFixed(1)}) : vec2(0.0));
}`;

const JFA_SRC = `#version 300 es
precision highp float;
uniform highp sampler2D u_src;
uniform int u_step;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 size = textureSize(u_src, 0);
  vec4 here = texelFetch(u_src, p, 0);
  vec2 bestIn = here.rg;
  vec2 bestOut = here.ba;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      if (i == 0 && j == 0) continue;
      ivec2 d = ivec2(i, j) * u_step;
      ivec2 q = p + d;
      if (q.x < 0 || q.y < 0 || q.x >= size.x || q.y >= size.y) continue;
      vec4 n = texelFetch(u_src, q, 0);
      if (n.r < ${(NONE / 2).toFixed(1)}) {
        vec2 c = n.rg + vec2(d);
        if (dot(c, c) < dot(bestIn, bestIn)) bestIn = c;
      }
      if (n.b < ${(NONE / 2).toFixed(1)}) {
        vec2 c = n.ba + vec2(d);
        if (dot(c, c) < dot(bestOut, bestOut)) bestOut = c;
      }
    }
  }
  o = vec4(bestIn, bestOut);
}`;

/** Offsets → one signed distance: + outside, − inside, ±½ at the edge. */
const DIST_SRC = `#version 300 es
precision highp float;
uniform highp sampler2D u_src;
uniform float u_cap;
out vec4 o;
void main() {
  vec4 n = texelFetch(u_src, ivec2(gl_FragCoord.xy), 0);
  bool inside = n.r == 0.0 && n.g == 0.0;
  float s = inside
    ? -(n.b > ${(NONE / 2).toFixed(1)} ? u_cap : length(n.ba) - 0.5)
    : (n.r > ${(NONE / 2).toFixed(1)} ? u_cap : length(n.rg) - 0.5);
  o = vec4(clamp(s, -u_cap, u_cap), 0.0, 0.0, 1.0);
}`;

const STYLE_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_content;
uniform sampler2D u_field;
uniform highp sampler2D u_lut;
uniform vec2 u_size;
uniform float u_fill;
uniform float u_cap;
uniform vec4 u_dsColor; uniform vec2 u_dsOff; uniform vec2 u_dsFall;
uniform vec4 u_isColor; uniform vec2 u_isOff; uniform vec2 u_isFall;
uniform vec4 u_ogColor; uniform vec2 u_ogFall;
uniform vec4 u_igColor; uniform vec2 u_igFall;
uniform vec4 u_stColor; uniform float u_stSize; uniform int u_stMode;
uniform vec4 u_coColor;
uniform float u_goOpacity; uniform vec2 u_goA; uniform vec2 u_goB; uniform int u_goShape; uniform int u_goReverse;
in vec2 v_uv;
out vec4 o;
${GRADIENT_RAMP_GLSL}
float sdf(vec2 docPx) {
  vec2 uv = docPx / u_size;
  // Off the canvas is outside the art.
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return u_cap;
  return texture(u_field, uv).r;
}
// 1 up to f.x, fading to 0 at f.x + f.y (hard ½-px edge when f.y is ~0).
float fall(float x, vec2 f) {
  if (f.y < 0.5) return clamp(f.x + 0.5 - x, 0.0, 1.0);
  return 1.0 - smoothstep(f.x, f.x + f.y, x);
}
vec4 over(vec4 top, vec4 bottom) { return top + bottom * (1.0 - top.a); }
vec4 paint(vec3 rgb, float k) { return vec4(rgb * k, k); }
void main() {
  vec2 p = v_uv * u_size;
  vec4 c = texture(u_content, v_uv);
  float a = c.a;
  float s = sdf(p);
  vec4 r = vec4(0.0);
  // Behind the pixels. The layer knocks its own shadow and glow out (Photoshop's
  // default), so a Fill of 0 leaves them outside the shape only.
  // "outside" is the same knockout read from the field, which also keeps a
  // hole erased by a stroke still in progress from showing the shadow behind.
  float outside = clamp(s + 1.5, 0.0, 1.0);
  if (u_dsColor.a > 0.0) r = over(paint(u_dsColor.rgb, fall(sdf(p - u_dsOff), u_dsFall) * u_dsColor.a * (1.0 - a) * outside), r);
  if (u_ogColor.a > 0.0) r = over(paint(u_ogColor.rgb, fall(s, u_ogFall) * u_ogColor.a * (1.0 - a) * outside), r);
  if (u_stColor.a > 0.0 && u_stMode == 0) {
    // Under the pixels so their anti-aliased edge lands on the stroke; the ring
    // stops a pixel inside so a faded Fill doesn't show it through the middle.
    float k = clamp(u_stSize + 0.5 - s, 0.0, 1.0) * clamp(s + 1.5, 0.0, 1.0);
    r = over(paint(u_stColor.rgb, k * u_stColor.a), r);
  }
  // The pixels, then everything drawn inside them.
  vec4 body = c * u_fill;
  if (u_goOpacity > 0.0) {
    float t = gradientT(p, u_goA, u_goB, u_goShape);
    vec4 g = sampleRamp(u_lut, u_goReverse == 1 ? 1.0 - t : t);
    body = over(paint(g.rgb, g.a * a * u_goOpacity), body);
  }
  if (u_coColor.a > 0.0) body = over(paint(u_coColor.rgb, a * u_coColor.a), body);
  // Inner effects only where the field knows the shape (its edge included):
  // paint from a stroke still in progress lies outside the field until the
  // stroke lands, and would otherwise read as "all edge" and flood with glow.
  float known = clamp(1.5 - s, 0.0, 1.0);
  if (u_igColor.a > 0.0) body = over(paint(u_igColor.rgb, fall(-s, u_igFall) * a * known * u_igColor.a), body);
  if (u_isColor.a > 0.0) body = over(paint(u_isColor.rgb, fall(-sdf(p - u_isOff), u_isFall) * a * known * u_isColor.a), body);
  if (u_stColor.a > 0.0 && u_stMode == 1) {
    body = over(paint(u_stColor.rgb, clamp(u_stSize + 0.5 + s, 0.0, 1.0) * a * known * u_stColor.a), body);
  }
  r = over(body, r);
  if (u_stColor.a > 0.0 && u_stMode == 2) {
    float k = clamp(u_stSize * 0.5 + 0.5 - abs(s), 0.0, 1.0);
    r = over(paint(u_stColor.rgb, k * u_stColor.a), r);
  }
  o = r;
}`;

interface FieldCache {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  width: number;
  height: number;
  reach: number;
  epoch: number;
}

const nextPow2 = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(1, n)));

export class StyleRenderer {
  readonly available: boolean;
  private gl: WebGL2RenderingContext;
  private vao: WebGLVertexArrayObject | null = null;
  private seedProgram: WebGLProgram | null = null;
  private jfaProgram: WebGLProgram | null = null;
  private distProgram: WebGLProgram | null = null;
  private styleProgram: WebGLProgram | null = null;
  private u: Record<string, WebGLUniformLocation | null> = {};
  /** JFA ping-pong, shared by every layer (transient). */
  private jfa: { tex: [WebGLTexture, WebGLTexture]; fbo: [WebGLFramebuffer, WebGLFramebuffer]; w: number; h: number } | null = null;
  private fields = new Map<string, FieldCache>();
  private epoch = 0;
  private out: { texture: WebGLTexture; framebuffer: WebGLFramebuffer; w: number; h: number } | null = null;
  private lut: WebGLTexture | null = null;
  private lutKey = '';
  /** 1×1 field for styles that need none (overlays/fill only). */
  private flatField: WebGLTexture | null = null;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.available = !!gl.getExtension('EXT_color_buffer_float');
    if (!this.available) return;
    this.seedProgram = createProgram(gl, VERTEX_SRC, SEED_SRC, { a_pos: 0 });
    this.jfaProgram = createProgram(gl, VERTEX_SRC, JFA_SRC, { a_pos: 0 });
    this.distProgram = createProgram(gl, VERTEX_SRC, DIST_SRC, { a_pos: 0 });
    this.styleProgram = createProgram(gl, VERTEX_SRC, STYLE_SRC, { a_pos: 0 });
    for (const name of [
      'u_size', 'u_fill', 'u_cap', 'u_dsColor', 'u_dsOff', 'u_dsFall', 'u_isColor', 'u_isOff', 'u_isFall',
      'u_ogColor', 'u_ogFall', 'u_igColor', 'u_igFall', 'u_stColor', 'u_stSize', 'u_stMode', 'u_coColor',
      'u_goOpacity', 'u_goA', 'u_goB', 'u_goShape', 'u_goReverse',
    ]) {
      this.u[name] = gl.getUniformLocation(this.styleProgram, name);
    }
    gl.useProgram(this.styleProgram);
    gl.uniform1i(gl.getUniformLocation(this.styleProgram, 'u_content'), 0);
    gl.uniform1i(gl.getUniformLocation(this.styleProgram, 'u_field'), 1);
    gl.uniform1i(gl.getUniformLocation(this.styleProgram, 'u_lut'), 2);
    this.vao = gl.createVertexArray();
    const buf = gl.createBuffer();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  /** Every cached field is stale (the layer pixels changed somewhere). Fields of
   *  layers not drawn since the last invalidation are freed. */
  invalidate(): void {
    for (const [id, f] of this.fields) {
      if (f.epoch < this.epoch) {
        this.gl.deleteFramebuffer(f.framebuffer);
        this.gl.deleteTexture(f.texture);
        this.fields.delete(id);
      }
    }
    this.epoch++;
  }

  /** Is the layer's cached field current? (Callers skip building the source
   *  texture for it when it is.) */
  fieldFresh(layerId: string, styles: LayerStyles, w: number, h: number): boolean {
    const reach = effectReach(styles);
    if (reach === 0) return true;
    const f = this.fields.get(layerId);
    return !!f && f.epoch === this.epoch && f.width === w && f.height === h && f.reach >= reach;
  }

  /** Build (or reuse) the layer's distance field from `source`'s alpha.
   *  `force` rebuilds even a fresh one (a bake reads different pixels). */
  updateField(layerId: string, styles: LayerStyles, source: WebGLTexture, w: number, h: number, force = false): void {
    const reach = effectReach(styles);
    if (!this.available || reach === 0 || (!force && this.fieldFresh(layerId, styles, w, h))) return;
    const gl = this.gl;
    let f = this.fields.get(layerId);
    if (!f || f.width !== w || f.height !== h) {
      if (f) {
        gl.deleteFramebuffer(f.framebuffer);
        gl.deleteTexture(f.texture);
      }
      const texture = this.floatTexture(w, h, gl.R16F, gl.RED, gl.LINEAR);
      f = { texture, framebuffer: this.fbo(texture), width: w, height: h, reach: 0, epoch: -1 };
      this.fields.set(layerId, f);
    }
    const j = this.ensureJfa(w, h);
    gl.bindVertexArray(this.vao);
    gl.disable(gl.BLEND);
    gl.viewport(0, 0, w, h);
    // Seed.
    gl.useProgram(this.seedProgram);
    gl.uniform1i(gl.getUniformLocation(this.seedProgram!, 'u_src'), 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, source);
    gl.bindFramebuffer(gl.FRAMEBUFFER, j.fbo[0]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // Flood: steps sum to ≥ reach + 2, then one extra step-1 pass (JFA+1).
    gl.useProgram(this.jfaProgram);
    gl.uniform1i(gl.getUniformLocation(this.jfaProgram!, 'u_src'), 0);
    const uStep = gl.getUniformLocation(this.jfaProgram!, 'u_step');
    const steps: number[] = [];
    for (let s = nextPow2(Math.ceil((reach + 3) / 2)); s >= 1; s = s / 2) steps.push(s);
    steps.push(1);
    let cur = 0;
    for (const s of steps) {
      gl.bindTexture(gl.TEXTURE_2D, j.tex[cur]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, j.fbo[1 - cur]);
      gl.uniform1i(uStep, s);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      cur = 1 - cur;
    }
    // Offsets → signed distance.
    gl.useProgram(this.distProgram);
    gl.uniform1i(gl.getUniformLocation(this.distProgram!, 'u_src'), 0);
    gl.uniform1f(gl.getUniformLocation(this.distProgram!, 'u_cap'), reach + 4);
    gl.bindTexture(gl.TEXTURE_2D, j.tex[cur]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f.framebuffer);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND);
    f.reach = reach;
    f.epoch = this.epoch;
  }

  /**
   * Draw `content` (premultiplied, mask applied) with its styles into the
   * renderer's output texture and return it. Uses the layer's cached field as
   * it stands (see `updateField`). Leaves BLEND enabled and the program/VAO
   * changed — callers restore their own.
   */
  render(layerId: string, styles: LayerStyles, content: WebGLTexture, w: number, h: number): WebGLTexture {
    const gl = this.gl;
    const out = this.ensureOut(w, h);
    const linear = isFloatColor(gl);
    const rgb = (hex: string): [number, number, number] => {
      const c = hexToRgb01(hex);
      return linear ? rgbToLinear(c) : c;
    };
    const reach = effectReach(styles);
    const field = reach > 0 ? this.fields.get(layerId) : undefined;
    const u = this.u;
    gl.bindVertexArray(this.vao);
    gl.useProgram(this.styleProgram);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.framebuffer);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.uniform2f(u.u_size, w, h);
    gl.uniform1f(u.u_fill, styles.fillOpacity);
    gl.uniform1f(u.u_cap, (field?.reach ?? 0) + 4);
    const on = activeEffects(styles);
    const has = (k: string) => on.some((e) => e.kind === k);
    const color4 = (loc: string, hex: string | undefined, opacity: number) => {
      const c = hex ? rgb(hex) : [0, 0, 0];
      gl.uniform4f(u[loc], c[0], c[1], c[2], hex ? opacity : 0);
    };
    // A field that never got built (no float targets, or a stale-size race)
    // must not draw distance effects from garbage: treat them as off.
    const fieldOk = reach === 0 || !!field;
    const ds = fieldOk && has('drop-shadow') ? effectOf(styles, 'drop-shadow') : undefined;
    color4('u_dsColor', ds?.color, ds?.opacity ?? 0);
    if (ds) {
      const [dx, dy] = shadowOffset(ds.angle, ds.distance);
      gl.uniform2f(u.u_dsOff, dx, dy);
      gl.uniform2f(u.u_dsFall, ds.size * ds.spread, ds.size * (1 - ds.spread));
    }
    const is = fieldOk && has('inner-shadow') ? effectOf(styles, 'inner-shadow') : undefined;
    color4('u_isColor', is?.color, is?.opacity ?? 0);
    if (is) {
      const [dx, dy] = shadowOffset(is.angle, is.distance);
      gl.uniform2f(u.u_isOff, dx, dy);
      gl.uniform2f(u.u_isFall, is.size * is.spread, is.size * (1 - is.spread));
    }
    const og = fieldOk && has('outer-glow') ? effectOf(styles, 'outer-glow') : undefined;
    color4('u_ogColor', og?.color, og?.opacity ?? 0);
    if (og) gl.uniform2f(u.u_ogFall, og.size * og.spread, og.size * (1 - og.spread));
    const ig = fieldOk && has('inner-glow') ? effectOf(styles, 'inner-glow') : undefined;
    color4('u_igColor', ig?.color, ig?.opacity ?? 0);
    if (ig) gl.uniform2f(u.u_igFall, ig.size * ig.spread, ig.size * (1 - ig.spread));
    const st = fieldOk && has('stroke') ? effectOf(styles, 'stroke') : undefined;
    color4('u_stColor', st?.color, st?.opacity ?? 0);
    if (st) {
      gl.uniform1f(u.u_stSize, st.size);
      gl.uniform1i(u.u_stMode, st.position === 'outside' ? 0 : st.position === 'inside' ? 1 : 2);
    }
    const co = has('color-overlay') ? effectOf(styles, 'color-overlay') : undefined;
    color4('u_coColor', co?.color, co?.opacity ?? 0);
    const go = has('gradient-overlay') ? effectOf(styles, 'gradient-overlay') : undefined;
    gl.uniform1f(u.u_goOpacity, go?.opacity ?? 0);
    gl.activeTexture(gl.TEXTURE2);
    if (go) {
      const key = `${linear}|${JSON.stringify(go.stops)}`;
      if (!this.lut || key !== this.lutKey) {
        this.lut = uploadGradientLut(gl, this.lut, go.stops, linear);
        this.lutKey = key;
      }
      gl.bindTexture(gl.TEXTURE_2D, this.lut);
      const [a, b] = overlayEnds(go.shape, go.angle, go.scale, w, h);
      gl.uniform2f(u.u_goA, a[0], a[1]);
      gl.uniform2f(u.u_goB, b[0], b[1]);
      gl.uniform1i(u.u_goShape, shapeUniform(go.shape));
      gl.uniform1i(u.u_goReverse, go.reverse ? 1 : 0);
    } else {
      // The sampler must still point at a float texture (sampler type rules).
      if (!this.lut) {
        this.lut = uploadGradientLut(gl, null, [{ pos: 0, color: [0, 0, 0], opacity: 0 }, { pos: 1, color: [0, 0, 0], opacity: 0 }], false);
        this.lutKey = '';
      }
      gl.bindTexture(gl.TEXTURE_2D, this.lut);
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, field?.texture ?? this.ensureFlatField());
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, content);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND);
    return out.texture;
  }

  /** Drop a layer's field (it was built from pixels the display doesn't use). */
  forget(layerId: string): void {
    const f = this.fields.get(layerId);
    if (!f) return;
    this.gl.deleteFramebuffer(f.framebuffer);
    this.gl.deleteTexture(f.texture);
    this.fields.delete(layerId);
  }

  /** The output texture's framebuffer (for blitting a bake). */
  outFramebuffer(): WebGLFramebuffer | null {
    return this.out?.framebuffer ?? null;
  }

  dispose(): void {
    const gl = this.gl;
    for (const f of this.fields.values()) {
      gl.deleteFramebuffer(f.framebuffer);
      gl.deleteTexture(f.texture);
    }
    this.fields.clear();
    if (this.jfa) {
      gl.deleteFramebuffer(this.jfa.fbo[0]);
      gl.deleteFramebuffer(this.jfa.fbo[1]);
      gl.deleteTexture(this.jfa.tex[0]);
      gl.deleteTexture(this.jfa.tex[1]);
      this.jfa = null;
    }
    if (this.out) {
      gl.deleteFramebuffer(this.out.framebuffer);
      gl.deleteTexture(this.out.texture);
      this.out = null;
    }
    if (this.lut) gl.deleteTexture(this.lut);
    if (this.flatField) gl.deleteTexture(this.flatField);
    this.lut = null;
    this.flatField = null;
  }

  private floatTexture(w: number, h: number, internal: number, format: number, filter: number): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return t;
  }

  private fbo(texture: WebGLTexture): WebGLFramebuffer {
    const gl = this.gl;
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return fb;
  }

  private ensureJfa(w: number, h: number) {
    if (this.jfa && this.jfa.w === w && this.jfa.h === h) return this.jfa;
    const gl = this.gl;
    if (this.jfa) {
      gl.deleteFramebuffer(this.jfa.fbo[0]);
      gl.deleteFramebuffer(this.jfa.fbo[1]);
      gl.deleteTexture(this.jfa.tex[0]);
      gl.deleteTexture(this.jfa.tex[1]);
    }
    const t0 = this.floatTexture(w, h, gl.RGBA16F, gl.RGBA, gl.NEAREST);
    const t1 = this.floatTexture(w, h, gl.RGBA16F, gl.RGBA, gl.NEAREST);
    this.jfa = { tex: [t0, t1], fbo: [this.fbo(t0), this.fbo(t1)], w, h };
    return this.jfa;
  }

  private ensureOut(w: number, h: number) {
    if (this.out && this.out.w === w && this.out.h === h) return this.out;
    const gl = this.gl;
    if (this.out) {
      gl.deleteFramebuffer(this.out.framebuffer);
      gl.deleteTexture(this.out.texture);
    }
    const texture = createTexture(gl, w, h);
    this.out = { texture, framebuffer: createFramebuffer(gl, texture), w, h };
    return this.out;
  }

  private ensureFlatField(): WebGLTexture {
    if (!this.flatField) this.flatField = this.floatTexture(1, 1, this.gl.R16F, this.gl.RED, this.gl.NEAREST);
    return this.flatField;
  }
}

/**
 * Where a gradient overlay runs, in doc px, for the shared `gradientT`: across
 * the whole canvas along the angle (counter-clockwise, y down), `scale` of the
 * way. Linear and Reflected span edge to edge (Reflected from the centre);
 * the round shapes start at the centre.
 */
export function overlayEnds(
  shape: string,
  angleDeg: number,
  scale: number,
  w: number,
  h: number,
): [[number, number], [number, number]] {
  const a = (angleDeg * Math.PI) / 180;
  const dx = Math.cos(a);
  const dy = -Math.sin(a);
  const half = ((Math.abs(dx) * w + Math.abs(dy) * h) / 2) * scale;
  const cx = w / 2;
  const cy = h / 2;
  if (shape === 'linear') return [[cx - dx * half, cy - dy * half], [cx + dx * half, cy + dy * half]];
  return [[cx, cy], [cx + dx * half, cy + dy * half]];
}
