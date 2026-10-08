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
import { hexToRgb01, rgbToLinear, SRGB_GLSL } from '../color/color';
import { BLEND_MODE_INDEX, SEPARABLE_BLEND_GLSL } from '../renderer/blend-glsl';
import { activeEffects, CONTOUR_IDS, effectOf, effectReach, shadowOffset, type LayerStyles } from './layer-styles';
import { PATTERN_TILE, patternPixels, type PatternId } from '../../utils/patterns';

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
uniform sampler2D u_pattern;
uniform float u_bvOn;        // master opacity, 0 = no bevel
uniform int u_bvStyle;       // 0 inner, 1 outer, 2 emboss, 3 pillow
uniform int u_bvContour;     // CONTOUR_IDS index
uniform float u_bvSize;
uniform float u_bvSlope;     // size · depth · (±1 for up / down)
uniform float u_bvStep;      // finite-difference step, px (1 + soften)
uniform vec3 u_bvLight;      // unit vector towards the light, doc space (y down)
uniform vec4 u_bvHi;         // highlight rgb + opacity
uniform vec4 u_bvSh;         // shadow rgb + opacity
uniform vec4 u_bvTex;        // on, tile px, depth, ±1 invert
uniform sampler2D u_pattern2; // pattern overlay tile (grey = coverage of A)
uniform float u_poOn;        // opacity, 0 = off
uniform vec3 u_poA; uniform vec3 u_poB;
uniform float u_poTile;      // tile size, doc px
uniform vec4 u_saColor;      // satin rgb + opacity
uniform vec2 u_saOff;
uniform float u_saSize;
uniform sampler2D u_backdrop;
uniform int u_hasBackdrop;
uniform float u_linearBlend;
// BLEND_MODE_INDEX per effect: 0 shadow, 1 outer glow, 2 stroke, 3 pattern,
// 4 gradient, 5 colour, 6 satin, 7 inner glow, 8 inner shadow, 9 bevel
// highlight, 10 bevel shadow.
uniform int u_mode[11];
uniform int u_saContour;
uniform int u_saInvert;
in vec2 v_uv;
out vec4 o;
${GRADIENT_RAMP_GLSL}
${SRGB_GLSL}
float sdf(vec2 docPx) {
  vec2 uv = docPx / u_size;
  // Off the canvas is outside the art.
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return u_cap;
  float f = texture(u_field, uv).r;
  // On the edge pixels the field only knows "½ px in or out"; the art's own
  // anti-aliased alpha says where inside that pixel the edge actually runs.
  if (abs(f) < 1.0) f = clamp(0.5 - texture(u_content, uv).a, -0.5, 0.5);
  return f;
}
// 1 up to f.x, fading to 0 at f.x + f.y (hard ½-px edge when f.y is ~0).
float fall(float x, vec2 f) {
  if (f.y < 0.5) return clamp(f.x + 0.5 - x, 0.0, 1.0);
  return 1.0 - smoothstep(f.x, f.x + f.y, x);
}
// The contour presets, in CONTOUR_IDS order (twin of contourValue()).
float contour(int id, float x) {
  x = clamp(x, 0.0, 1.0);
  if (id == 1) return sqrt(1.0 - (1.0 - x) * (1.0 - x));
  if (id == 2) return x * x * (3.0 - 2.0 * x);
  if (id == 3) return 1.0 - abs(2.0 * x - 1.0);
  if (id == 4) return abs(2.0 * x - 1.0);
  if (id == 5) return 0.5 - 0.5 * cos(12.5663706 * x);
  if (id == 6) return clamp(x + 0.12 * sin(6.2831853 * x), 0.0, 1.0);
  return x;
}
// Bevel height at a doc point, in units of the bevel's size (0..1, below 0
// outside a pillow's edge), with the texture pressed in.
float bevelHeight(vec2 q) {
  float sd = sdf(q);
  float S = u_bvSize;
  float h;
  if (u_bvStyle == 1) h = contour(u_bvContour, 1.0 - clamp(sd / S, 0.0, 1.0));
  else if (u_bvStyle == 2) h = contour(u_bvContour, clamp(0.5 - sd / S, 0.0, 1.0));
  else if (u_bvStyle == 3) h = sd <= 0.0 ? contour(u_bvContour, clamp(-sd / S, 0.0, 1.0))
                                         : -contour(u_bvContour, 1.0 - clamp(sd / S, 0.0, 1.0));
  else h = contour(u_bvContour, clamp(-sd / S, 0.0, 1.0));
  if (u_bvTex.x > 0.5) {
    float t = texture(u_pattern, q / u_bvTex.y).r;
    h += u_bvTex.w * (t - 0.5) * u_bvTex.z * clamp(0.5 - sd, 0.0, 1.0) / max(S, 1.0) * 4.0;
  }
  return h;
}
vec4 over(vec4 top, vec4 bottom) { return top + bottom * (1.0 - top.a); }
vec4 paint(vec3 rgb, float k) { return vec4(rgb * k, k); }
${SEPARABLE_BLEND_GLSL}
vec4 g_backdrop;
// An effect's colour after its blend mode, against what's under it: the
// layers below (the backdrop copy) with "stack" (this layer so far) over them.
// Normal, or no backdrop (a bake, a clip family), leaves the colour as is.
// Like the layer blend shader, the maths runs in sRGB for a linear document.
vec3 eff(int m, vec3 c, vec4 stack) {
  if (m == 0 || u_hasBackdrop == 0) return c;
  vec4 u = over(stack, g_backdrop);
  if (u.a <= 0.0) return c;
  vec3 b = u.rgb / u.a;
  vec3 sc = c;
  if (u_linearBlend > 0.5) { b = lin2srgb(b); sc = lin2srgb(c); }
  vec3 B = vec3(bc(m, b.r, sc.r), bc(m, b.g, sc.g), bc(m, b.b, sc.b));
  if (u_linearBlend > 0.5) B = srgb2lin(B);
  return mix(c, B, u.a);
}
void main() {
  vec2 p = v_uv * u_size;
  vec4 c = texture(u_content, v_uv);
  float a = c.a;
  float s = sdf(p);
  vec4 r = vec4(0.0);
  g_backdrop = u_hasBackdrop == 1 ? texture(u_backdrop, v_uv) : vec4(0.0);
  // Behind the pixels. The layer knocks its own shadow and glow out (Photoshop's
  // default), so a Fill of 0 leaves them outside the shape only.
  // "outside" is the same knockout read from the field, which also keeps a
  // hole erased by a stroke still in progress from showing the shadow behind.
  float outside = clamp(s + 1.5, 0.0, 1.0);
  if (u_dsColor.a > 0.0) r = over(paint(eff(u_mode[0], u_dsColor.rgb, r), fall(sdf(p - u_dsOff), u_dsFall) * u_dsColor.a * (1.0 - a) * outside), r);
  if (u_ogColor.a > 0.0) r = over(paint(eff(u_mode[1], u_ogColor.rgb, r), fall(s, u_ogFall) * u_ogColor.a * (1.0 - a) * outside), r);
  if (u_stColor.a > 0.0 && u_stMode == 0) {
    // Under the pixels so their anti-aliased edge lands on the stroke; the ring
    // stops a pixel inside so a faded Fill doesn't show it through the middle.
    float k = clamp(u_stSize + 0.5 - s, 0.0, 1.0) * clamp(s + 1.5, 0.0, 1.0);
    r = over(paint(eff(u_mode[2], u_stColor.rgb, r), k * u_stColor.a), r);
  }
  // The pixels, then everything drawn inside them.
  vec4 body = c * u_fill;
  if (u_poOn > 0.0) {
    float cov = texture(u_pattern2, p / u_poTile).r;
    body = over(paint(eff(u_mode[3], mix(u_poB, u_poA, cov), over(body, r)), a * u_poOn), body);
  }
  if (u_goOpacity > 0.0) {
    float t = gradientT(p, u_goA, u_goB, u_goShape);
    vec4 g = sampleRamp(u_lut, u_goReverse == 1 ? 1.0 - t : t);
    body = over(paint(eff(u_mode[4], g.rgb, over(body, r)), g.a * a * u_goOpacity), body);
  }
  if (u_coColor.a > 0.0) body = over(paint(eff(u_mode[5], u_coColor.rgb, over(body, r)), a * u_coColor.a), body);
  // Inner effects only where the field knows the shape (its edge included):
  // paint from a stroke still in progress lies outside the field until the
  // stroke lands, and would otherwise read as "all edge" and flood with glow.
  float known = clamp(1.5 - s, 0.0, 1.0);
  // Satin: the shape softened by its size, offset both ways along the angle;
  // where the two copies disagree is the sheen. Contoured, optionally inverted.
  if (u_saColor.a > 0.0) {
    float S = max(u_saSize, 0.5);
    float m1 = 1.0 - smoothstep(-S, S, sdf(p + u_saOff));
    float m2 = 1.0 - smoothstep(-S, S, sdf(p - u_saOff));
    float v = contour(u_saContour, abs(m1 - m2));
    if (u_saInvert == 1) v = 1.0 - v;
    body = over(paint(eff(u_mode[6], u_saColor.rgb, over(body, r)), v * a * known * u_saColor.a), body);
  }
  if (u_igColor.a > 0.0) body = over(paint(eff(u_mode[7], u_igColor.rgb, over(body, r)), fall(-s, u_igFall) * a * known * u_igColor.a), body);
  if (u_isColor.a > 0.0) body = over(paint(eff(u_mode[8], u_isColor.rgb, over(body, r)), fall(-sdf(p - u_isOff), u_isFall) * a * known * u_isColor.a), body);
  if (u_stColor.a > 0.0 && u_stMode == 1) {
    body = over(paint(eff(u_mode[2], u_stColor.rgb, over(body, r)), clamp(u_stSize + 0.5 + s, 0.0, 1.0) * a * known * u_stColor.a), body);
  }
  r = over(body, r);
  // Bevel & Emboss — top of Photoshop's stack. The slope of the height makes
  // a normal; the light screens a highlight on the facing side and a shadow
  // on the far side, painted over the art (so they show at Fill 0 too).
  if (u_bvOn > 0.0) {
    // Sobel over a 3×3 at the soften radius: the field's distances snap to
    // pixel centres, and a two-tap slope turns that into stair-steps.
    float d = u_bvStep;
    float h00 = bevelHeight(p + vec2(-d, -d)), h10 = bevelHeight(p + vec2(0.0, -d)), h20 = bevelHeight(p + vec2(d, -d));
    float h01 = bevelHeight(p + vec2(-d, 0.0)),                                       h21 = bevelHeight(p + vec2(d, 0.0));
    float h02 = bevelHeight(p + vec2(-d, d)),  h12 = bevelHeight(p + vec2(0.0, d)),  h22 = bevelHeight(p + vec2(d, d));
    float gx = ((h20 + 2.0 * h21 + h22) - (h00 + 2.0 * h01 + h02)) / (8.0 * d);
    float gy = ((h02 + 2.0 * h12 + h22) - (h00 + 2.0 * h10 + h20)) / (8.0 * d);
    vec3 n = normalize(vec3(-gx * u_bvSlope, -gy * u_bvSlope, 1.0));
    // 0 on flat ground; ±1 at a strongly lit / turned-away slope.
    float lit = clamp((dot(n, u_bvLight) - u_bvLight.z) * 2.5, -1.0, 1.0);
    // Where it draws: inside the art (inner, emboss, pillow), and on the
    // ring outside it (outer, emboss, pillow). Gated by the field like the
    // inner effects, so a stroke in progress isn't shaded from a stale shape.
    float inside = u_bvStyle == 1 ? 0.0 : a * known;
    float ring = u_bvStyle == 0 ? 0.0 : (1.0 - a) * clamp(u_bvSize + 0.5 - s, 0.0, 1.0) * outside;
    float cover = (inside + ring) * u_bvOn;
    r = over(paint(eff(u_mode[10], u_bvSh.rgb, r), max(-lit, 0.0) * u_bvSh.a * cover), r);
    r = over(paint(eff(u_mode[9], u_bvHi.rgb, r), max(lit, 0.0) * u_bvHi.a * cover), r);
  }
  if (u_stColor.a > 0.0 && u_stMode == 2) {
    float k = clamp(u_stSize * 0.5 + 0.5 - abs(s), 0.0, 1.0);
    r = over(paint(eff(u_mode[2], u_stColor.rgb, r), k * u_stColor.a), r);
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
  /** Bevel texture tiles (grey = height), one per pattern, made on first use. */
  private patterns = new Map<PatternId, WebGLTexture>();

  private patternTex(id: PatternId): WebGLTexture {
    let t = this.patterns.get(id);
    if (t) return t;
    const gl = this.gl;
    const tile = patternPixels(id, [1, 1, 1], [0, 0, 0]);
    t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, tile.width, tile.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, tile.data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    this.patterns.set(id, t);
    return t;
  }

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
      'u_bvOn', 'u_bvStyle', 'u_bvContour', 'u_bvSize', 'u_bvSlope', 'u_bvStep', 'u_bvLight', 'u_bvHi', 'u_bvSh', 'u_bvTex',
      'u_hasBackdrop', 'u_linearBlend', 'u_mode',
      'u_poOn', 'u_poA', 'u_poB', 'u_poTile', 'u_saColor', 'u_saOff', 'u_saSize', 'u_saContour', 'u_saInvert',
    ]) {
      this.u[name] = gl.getUniformLocation(this.styleProgram, name);
    }
    gl.useProgram(this.styleProgram);
    gl.uniform1i(gl.getUniformLocation(this.styleProgram, 'u_content'), 0);
    gl.uniform1i(gl.getUniformLocation(this.styleProgram, 'u_field'), 1);
    gl.uniform1i(gl.getUniformLocation(this.styleProgram, 'u_lut'), 2);
    gl.uniform1i(gl.getUniformLocation(this.styleProgram, 'u_pattern'), 3);
    gl.uniform1i(gl.getUniformLocation(this.styleProgram, 'u_pattern2'), 4);
    gl.uniform1i(gl.getUniformLocation(this.styleProgram, 'u_backdrop'), 5);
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
  /**
   * `backdrop`: a doc-space copy of what is under the layer, for effects with
   * a blend mode; without one (a bake, a clip family) every effect draws
   * Normal. Callers pass it only when `needsBackdrop` says so.
   */
  render(
    layerId: string,
    styles: LayerStyles,
    content: WebGLTexture,
    w: number,
    h: number,
    backdrop: WebGLTexture | null = null,
  ): WebGLTexture {
    const gl = this.gl;
    const out = this.ensureOut(w, h);
    // This pass binds its own textures on units 0-5. The compositor keeps
    // state on some of them (selection on 1, paper on 5) and must get them
    // back: a leftover binding there either reads the wrong texture or, if
    // the compositor then renders into it, is a feedback loop WebGL drops.
    const saved = this.saveUnits(6);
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
    gl.uniform1i(u.u_hasBackdrop, backdrop ? 1 : 0);
    gl.uniform1f(u.u_linearBlend, linear ? 1 : 0);
    gl.uniform1iv(u.u_mode, effectModes(styles));
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, backdrop ?? this.ensureFlatField());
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
    const sa = fieldOk && has('satin') ? effectOf(styles, 'satin') : undefined;
    color4('u_saColor', sa?.color, sa?.opacity ?? 0);
    if (sa) {
      // Photoshop's satin angle runs the same way as its light angle.
      const [dx, dy] = shadowOffset(sa.angle, sa.distance);
      gl.uniform2f(u.u_saOff, dx, dy);
      gl.uniform1f(u.u_saSize, sa.size);
      gl.uniform1i(u.u_saContour, CONTOUR_IDS.indexOf(sa.contour));
      gl.uniform1i(u.u_saInvert, sa.invert ? 1 : 0);
    }
    const po = has('pattern-overlay') ? effectOf(styles, 'pattern-overlay') : undefined;
    gl.uniform1f(u.u_poOn, po?.opacity ?? 0);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.patternTex(po?.pattern ?? 'brick'));
    if (po) {
      const pa = rgb(po.color);
      const pb = rgb(po.colorB);
      gl.uniform3f(u.u_poA, pa[0], pa[1], pa[2]);
      gl.uniform3f(u.u_poB, pb[0], pb[1], pb[2]);
      gl.uniform1f(u.u_poTile, PATTERN_TILE * po.scale);
    }
    const bv = fieldOk && has('bevel') ? effectOf(styles, 'bevel') : undefined;
    gl.uniform1f(u.u_bvOn, bv ? bv.opacity : 0);
    gl.activeTexture(gl.TEXTURE3);
    if (bv) {
      const styleIdx = ['inner', 'outer', 'emboss', 'pillow'].indexOf(bv.style);
      gl.uniform1i(u.u_bvStyle, styleIdx);
      // Contour off = Photoshop's "Smooth" technique, a rounded slope.
      gl.uniform1i(u.u_bvContour, bv.contour.on ? CONTOUR_IDS.indexOf(bv.contour.shape) : CONTOUR_IDS.indexOf('half-round'));
      gl.uniform1f(u.u_bvSize, bv.size);
      gl.uniform1f(u.u_bvSlope, bv.size * bv.depth * (bv.direction === 'up' ? 1 : -1));
      gl.uniform1f(u.u_bvStep, 1 + bv.soften);
      const az = (bv.angle * Math.PI) / 180;
      const alt = (bv.altitude * Math.PI) / 180;
      gl.uniform3f(u.u_bvLight, Math.cos(alt) * Math.cos(az), -Math.cos(alt) * Math.sin(az), Math.sin(alt));
      const hi = rgb(bv.highlightColor);
      const sh = rgb(bv.shadowColor);
      gl.uniform4f(u.u_bvHi, hi[0], hi[1], hi[2], bv.highlightOpacity);
      gl.uniform4f(u.u_bvSh, sh[0], sh[1], sh[2], bv.shadowOpacity);
      const tx = bv.texture;
      gl.uniform4f(u.u_bvTex, tx.on ? 1 : 0, PATTERN_TILE * tx.scale, tx.depth, tx.invert ? -1 : 1);
      gl.bindTexture(gl.TEXTURE_2D, this.patternTex(tx.pattern));
    } else {
      gl.bindTexture(gl.TEXTURE_2D, this.patternTex('brick'));
    }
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
    this.restoreUnits(saved);
    return out.texture;
  }

  private saveUnits(n: number): (WebGLTexture | null)[] {
    const gl = this.gl;
    const saved: (WebGLTexture | null)[] = [];
    for (let i = 0; i < n; i++) {
      gl.activeTexture(gl.TEXTURE0 + i);
      saved.push(gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null);
    }
    gl.activeTexture(gl.TEXTURE0);
    return saved;
  }

  private restoreUnits(saved: (WebGLTexture | null)[]): void {
    const gl = this.gl;
    saved.forEach((t, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t);
    });
    gl.activeTexture(gl.TEXTURE0);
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
    for (const t of this.patterns.values()) gl.deleteTexture(t);
    this.patterns.clear();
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

/** Does any visible effect blend in a mode other than Normal? */
export function needsBackdrop(styles: LayerStyles | undefined): boolean {
  return effectModes(styles).some((m) => m !== 0);
}

/** The shader's per-effect mode array (order in STYLE_SRC's u_mode). */
function effectModes(styles: LayerStyles | undefined): Int32Array {
  const modes = new Int32Array(11);
  const idx = (m: string | undefined) => BLEND_MODE_INDEX[m ?? 'normal'] ?? 0;
  for (const e of activeEffects(styles)) {
    switch (e.kind) {
      case 'drop-shadow': modes[0] = idx(e.blendMode); break;
      case 'outer-glow': modes[1] = idx(e.blendMode); break;
      case 'stroke': modes[2] = idx(e.blendMode); break;
      case 'pattern-overlay': modes[3] = idx(e.blendMode); break;
      case 'gradient-overlay': modes[4] = idx(e.blendMode); break;
      case 'color-overlay': modes[5] = idx(e.blendMode); break;
      case 'satin': modes[6] = idx(e.blendMode); break;
      case 'inner-glow': modes[7] = idx(e.blendMode); break;
      case 'inner-shadow': modes[8] = idx(e.blendMode); break;
      case 'bevel':
        modes[9] = idx(e.highlightMode);
        modes[10] = idx(e.shadowMode);
        break;
    }
  }
  return modes;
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
