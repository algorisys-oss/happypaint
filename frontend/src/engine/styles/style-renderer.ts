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
import { GRADIENT_RAMP_GLSL, shapeUniform } from '../renderer/gradient-ramp';
import { gradientLut, LUT_SIZE, type ResolvedStop } from '../../utils/gradient';
import { hexToRgb01, rgbToLinear, SRGB_GLSL } from '../color/color';
import { BLEND_GLSL, BLEND_MODE_INDEX } from '../renderer/blend-glsl';
import {
  activeEffects,
  CONTOUR_IDS,
  effectOf,
  effectReach,
  MAX_INSTANCES,
  shadowOffset,
  type EffectByKind,
  type EffectKind,
  type LayerStyles,
  type ShadowEffect,
} from './layer-styles';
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
// Field px per document px: 1 for a document field, the view's scale for a
// stage field (v0.241.5) — the stored distance is always in document px.
uniform float u_unit;
out vec4 o;
void main() {
  vec4 n = texelFetch(u_src, ivec2(gl_FragCoord.xy), 0);
  bool inside = n.r == 0.0 && n.g == 0.0;
  float s = inside
    ? -(n.b > ${(NONE / 2).toFixed(1)} ? u_cap : length(n.ba) - 0.5)
    : (n.r > ${(NONE / 2).toFixed(1)} ? u_cap : length(n.rg) - 0.5);
  o = vec4(clamp(s, -u_cap, u_cap) / u_unit, 0.0, 0.0, 1.0);
}`;

const STYLE_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_content;
uniform sampler2D u_field;
uniform highp sampler2D u_lut;
uniform vec2 u_size;
uniform float u_fill;
uniform float u_cap;
// Region stage (v0.241.4): the output is the stage (u_stage px), the effects
// still work in document px — p = u_view.xy + stage px / u_view.z. z = 0: the
// whole document, as before. u_contentStage: the content is stage-sized too.
uniform vec3 u_view;
uniform vec2 u_stage;
uniform int u_contentStage;
// The field covers the stage (stage px), not the document (v0.241.5).
uniform int u_fieldStage;
// The content's uv at a document point.
vec2 contentUv(vec2 docPx) {
  return u_contentStage == 1 ? (docPx - u_view.xy) * u_view.z / u_stage : docPx / u_size;
}
// The kinds Photoshop lets you repeat (MULTI_KINDS) come as arrays of up to
// MAX_INSTANCES, index 0 = first in the list = drawn on top.
uniform int u_dsN; uniform vec4 u_dsColor[4]; uniform vec2 u_dsOff[4]; uniform vec2 u_dsFall[4]; uniform int u_dsMode[4];
uniform int u_isN; uniform vec4 u_isColor[4]; uniform vec2 u_isOff[4]; uniform vec2 u_isFall[4]; uniform int u_isMode[4];
uniform vec4 u_ogColor; uniform vec2 u_ogFall;
uniform vec4 u_igColor; uniform vec2 u_igFall;
uniform int u_stN; uniform vec4 u_stColor[4]; uniform float u_stSize[4]; uniform int u_stPos[4]; uniform int u_stMode[4];
uniform int u_coN; uniform vec4 u_coColor[4]; uniform int u_coMode[4];
uniform int u_goN; uniform float u_goOpacity[4]; uniform vec2 u_goA[4]; uniform vec2 u_goB[4];
uniform int u_goShape[4]; uniform int u_goReverse[4]; uniform int u_goMode[4];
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
// BLEND_MODE_INDEX for the single effects: 0 outer glow, 1 pattern, 2 satin,
// 3 inner glow, 4 bevel highlight, 5 bevel shadow. (Multi kinds: per array.)
uniform int u_mode[6];
uniform int u_saContour;
uniform int u_saInvert;
in vec2 v_uv;
out vec4 o;
${GRADIENT_RAMP_GLSL}
${SRGB_GLSL}
// One row of the gradient lookup per Gradient Overlay instance.
vec4 sampleRampRow(highp sampler2D lut, float t, int row) {
  int n = textureSize(lut, 0).x;
  float x = t * float(n - 1);
  int i0 = int(floor(x));
  int i1 = min(i0 + 1, n - 1);
  return mix(texelFetch(lut, ivec2(i0, row), 0), texelFetch(lut, ivec2(i1, row), 0), x - float(i0));
}
float sdf(vec2 docPx) {
  // Off the canvas is outside the art.
  vec2 duv = docPx / u_size;
  if (duv.x < 0.0 || duv.y < 0.0 || duv.x > 1.0 || duv.y > 1.0) return u_cap;
  // A stage field: off the stage is past the effects' reach (the stage is
  // grown by it), so it counts as outside too. Its texels are stage px.
  vec2 uv = u_fieldStage == 1 ? (docPx - u_view.xy) * u_view.z / u_stage : duv;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return u_cap;
  float unit = u_fieldStage == 1 ? 1.0 / u_view.z : 1.0;
  float f = texture(u_field, uv).r;
  // On the edge pixels the field only knows "½ px in or out"; the art's own
  // anti-aliased alpha says where inside that pixel the edge actually runs.
  if (abs(f) < unit) f = clamp(0.5 - texture(u_content, contentUv(docPx)).a, -0.5, 0.5) * unit;
  return f;
}
// 1 up to f.x, fading to 0 at f.x + f.y (hard ½-px edge when f.y is ~0).
// A hard edge at d = 0 (d in document px, positive inside the effect),
// anti-aliased over one output pixel: one document px on the document
// stage, one screen px over a stage field (v0.241.5) — whose distances are
// exact to the screen pixel, so the edge can be that sharp.
float edge(float d) {
  return clamp(d * (u_fieldStage == 1 ? u_view.z : 1.0) + 0.5, 0.0, 1.0);
}
float fall(float x, vec2 f) {
  if (f.y < 0.5) return edge(f.x - x);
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
${BLEND_GLSL}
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
  vec3 B = blendRgb(m, b, sc);
  if (u_linearBlend > 0.5) B = srgb2lin(B);
  return mix(c, B, u.a);
}
// The effects stack runs as ONE loop with ONE eff() call. GLSL compilers
// inline every call, and eff() carries the whole blend-mode code: written out
// per effect (13 call sites) the shader took 7 s to compile on Intel Iris Xe,
// as one site about 1.5 s. Each step only picks its colour, coverage, blend
// mode and target; the order is Photoshop's stack, unchanged.
//   0-3 drop shadows · 4 outer glow · 5-8 outside strokes      (under: r)
//   9 pattern · 10-13 gradients · 14-17 colour overlays · 18 satin ·
//   19 inner glow · 20-23 inner shadows · 24-27 inside strokes (in: body)
//   28 body over r · 29 bevel shadow · 30 bevel highlight ·
//   31-34 centre strokes                                       (over: r)
// Repeatable kinds run from instance 3 down to 0, index 0 drawn on top.
// u_step lists the steps worth visiting, ascending (styleSteps() on the JS
// side): walking all 35 per pixel made a lone drop shadow 7x slower to draw.
// Each step still checks its own uniforms, so an extra entry is harmless.
uniform int u_step[35];
uniform int u_stepN;
void main() {
  vec2 p = u_view.z > 0.0 ? u_view.xy + v_uv * u_stage / u_view.z : v_uv * u_size;
  vec4 c = texture(u_content, u_contentStage == 1 ? v_uv : p / u_size);
  float a = c.a;
  float s = sdf(p);
  vec4 r = vec4(0.0);
  g_backdrop = u_hasBackdrop == 1 ? texture(u_backdrop, v_uv) : vec4(0.0);
  // Behind the pixels. The layer knocks its own shadow and glow out (Photoshop's
  // default), so a Fill of 0 leaves them outside the shape only.
  // "outside" is the same knockout read from the field, which also keeps a
  // hole erased by a stroke still in progress from showing the shadow behind.
  float outside = clamp(s + 1.5, 0.0, 1.0);
  // The pixels, then everything drawn inside them.
  vec4 body = c * u_fill;
  // Inner effects only where the field knows the shape (its edge included):
  // paint from a stroke still in progress lies outside the field until the
  // stroke lands, and would otherwise read as "all edge" and flood with glow.
  float known = clamp(1.5 - s, 0.0, 1.0);
  // Satin: the shape softened by its size, offset both ways along the angle;
  // where the two copies disagree is the sheen. Contoured, optionally inverted.
  float satin = 0.0;
  if (u_saColor.a > 0.0) {
    float S = max(u_saSize, 0.5);
    float m1 = 1.0 - smoothstep(-S, S, sdf(p + u_saOff));
    float m2 = 1.0 - smoothstep(-S, S, sdf(p - u_saOff));
    satin = contour(u_saContour, abs(m1 - m2));
    if (u_saInvert == 1) satin = 1.0 - satin;
  }
  // Bevel & Emboss — top of Photoshop's stack. The slope of the height makes
  // a normal; the light screens a highlight on the facing side and a shadow
  // on the far side, painted over the art (so they show at Fill 0 too).
  float lit = 0.0;
  float cover = 0.0;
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
    lit = clamp((dot(n, u_bvLight) - u_bvLight.z) * 2.5, -1.0, 1.0);
    // Where it draws: inside the art (inner, emboss, pillow), and on the
    // ring outside it (outer, emboss, pillow). Gated by the field like the
    // inner effects, so a stroke in progress isn't shaded from a stale shape.
    float inside = u_bvStyle == 1 ? 0.0 : a * known;
    float ring = u_bvStyle == 0 ? 0.0 : (1.0 - a) * edge(u_bvSize - s) * outside;
    cover = (inside + ring) * u_bvOn;
  }
  for (int j = 0; j < u_stepN; j++) {
    int step = u_step[j];
    if (step == 28) {
      r = over(body, r);
      continue;
    }
    bool on = false;
    int m = 0;
    vec3 col = vec3(0.0);
    float k = 0.0;
    if (step < 4) {
      int i = 3 - step;
      if (i < u_dsN) {
        on = true; m = u_dsMode[i]; col = u_dsColor[i].rgb;
        k = fall(sdf(p - u_dsOff[i]), u_dsFall[i]) * u_dsColor[i].a * (1.0 - a) * outside;
      }
    } else if (step == 4) {
      if (u_ogColor.a > 0.0) {
        on = true; m = u_mode[0]; col = u_ogColor.rgb;
        k = fall(s, u_ogFall) * u_ogColor.a * (1.0 - a) * outside;
      }
    } else if (step < 9) {
      int i = 8 - step;
      if (i < u_stN && u_stPos[i] == 0) {
        // Under the pixels so their anti-aliased edge lands on the stroke; the
        // ring stops a pixel inside so a faded Fill doesn't show it through.
        on = true; m = u_stMode[i]; col = u_stColor[i].rgb;
        k = (edge(u_stSize[i] - s) * clamp(s + 1.5, 0.0, 1.0)) * u_stColor[i].a;
      }
    } else if (step == 9) {
      if (u_poOn > 0.0) {
        float cov = texture(u_pattern2, p / u_poTile).r;
        on = true; m = u_mode[1]; col = mix(u_poB, u_poA, cov);
        k = a * u_poOn;
      }
    } else if (step < 14) {
      int i = 13 - step;
      if (i < u_goN) {
        float t = gradientT(p, u_goA[i], u_goB[i], u_goShape[i]);
        vec4 g = sampleRampRow(u_lut, u_goReverse[i] == 1 ? 1.0 - t : t, i);
        on = true; m = u_goMode[i]; col = g.rgb;
        k = g.a * a * u_goOpacity[i];
      }
    } else if (step < 18) {
      int i = 17 - step;
      if (i < u_coN) {
        on = true; m = u_coMode[i]; col = u_coColor[i].rgb;
        k = a * u_coColor[i].a;
      }
    } else if (step == 18) {
      if (u_saColor.a > 0.0) {
        on = true; m = u_mode[2]; col = u_saColor.rgb;
        k = satin * a * known * u_saColor.a;
      }
    } else if (step == 19) {
      if (u_igColor.a > 0.0) {
        on = true; m = u_mode[3]; col = u_igColor.rgb;
        k = fall(-s, u_igFall) * a * known * u_igColor.a;
      }
    } else if (step < 24) {
      int i = 23 - step;
      if (i < u_isN) {
        on = true; m = u_isMode[i]; col = u_isColor[i].rgb;
        k = fall(-sdf(p - u_isOff[i]), u_isFall[i]) * a * known * u_isColor[i].a;
      }
    } else if (step < 28) {
      int i = 27 - step;
      if (i < u_stN && u_stPos[i] == 1) {
        on = true; m = u_stMode[i]; col = u_stColor[i].rgb;
        k = edge(u_stSize[i] + s) * a * known * u_stColor[i].a;
      }
    } else if (step == 29) {
      if (u_bvOn > 0.0) {
        on = true; m = u_mode[5]; col = u_bvSh.rgb;
        k = max(-lit, 0.0) * u_bvSh.a * cover;
      }
    } else if (step == 30) {
      if (u_bvOn > 0.0) {
        on = true; m = u_mode[4]; col = u_bvHi.rgb;
        k = max(lit, 0.0) * u_bvHi.a * cover;
      }
    } else {
      int i = 34 - step;
      if (i < u_stN && u_stPos[i] == 2) {
        on = true; m = u_stMode[i]; col = u_stColor[i].rgb;
        k = edge(u_stSize[i] * 0.5 - abs(s)) * u_stColor[i].a;
      }
    }
    if (!on) continue;
    // Steps 9-27 paint inside the pixels: blended against the layer so far
    // over what's under it, and kept in body until step 28.
    bool inBody = step >= 9 && step < 28;
    vec4 e = paint(eff(m, col, inBody ? over(body, r) : r), k);
    if (inBody) body = over(e, body);
    else r = over(e, r);
  }
  o = r;
}`;

/** Step slots in the style shader's effect loop (see the table above main()). */
export const STYLE_STEPS = 35;

/** What render() sends: instance counts for the repeatable kinds, presence
 *  for the single ones. */
export interface StyleStepCounts {
  ds: number; og: boolean; st: number; po: boolean; go: number;
  co: number; sa: boolean; ig: boolean; is: number; bv: boolean;
}

/**
 * The effect-loop steps worth visiting, ascending. A superset of what draws
 * (strokes are listed for all three positions; the shader keeps the one that
 * matches), never a subset: a missing step would drop an effect. Step 28,
 * body over the effects beneath, is always listed.
 */
export function styleSteps(c: StyleStepCounts): number[] {
  const out: number[] = [];
  // Instances i = n-1 … 0 sit at steps base + (3 - i).
  const multi = (base: number, n: number) => {
    for (let i = Math.min(n, 4) - 1; i >= 0; i--) out.push(base + 3 - i);
  };
  multi(0, c.ds);
  if (c.og) out.push(4);
  multi(5, c.st);
  if (c.po) out.push(9);
  multi(10, c.go);
  multi(14, c.co);
  if (c.sa) out.push(18);
  if (c.ig) out.push(19);
  multi(20, c.is);
  multi(24, c.st);
  out.push(28);
  if (c.bv) out.push(29, 30);
  multi(31, c.st);
  return out;
}

interface FieldCache {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  width: number;
  height: number;
  reach: number;
  epoch: number;
  /** A stage field (v0.241.5): the view it was built for. */
  view?: string;
}

/** Where a region stage sits: stage px (0,0) is document point (x, y), and
 *  `scale` stage px make one document px. */
export interface StageView {
  x: number;
  y: number;
  scale: number;
  stage: { width: number; height: number };
}

const viewKey = (v: StageView) => `${v.x},${v.y},${v.scale},${v.stage.width}x${v.stage.height}`;
const stageId = (layerId: string) => `${layerId}#stage`;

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
  /** JFA ping-pong, shared by every layer (transient): one pair, at the size
   *  of the last field built (the document's or a region stage's). */
  private jfas: { tex: [WebGLTexture, WebGLTexture]; fbo: [WebGLFramebuffer, WebGLFramebuffer]; w: number; h: number }[] = [];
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
      'u_size', 'u_fill', 'u_cap',
      'u_dsN', 'u_dsColor', 'u_dsOff', 'u_dsFall', 'u_dsMode', 'u_isN', 'u_isColor', 'u_isOff', 'u_isFall', 'u_isMode',
      'u_ogColor', 'u_ogFall', 'u_igColor', 'u_igFall',
      'u_stN', 'u_stColor', 'u_stSize', 'u_stPos', 'u_stMode', 'u_coN', 'u_coColor', 'u_coMode',
      'u_goN', 'u_goOpacity', 'u_goA', 'u_goB', 'u_goShape', 'u_goReverse', 'u_goMode',
      'u_bvOn', 'u_bvStyle', 'u_bvContour', 'u_bvSize', 'u_bvSlope', 'u_bvStep', 'u_bvLight', 'u_bvHi', 'u_bvSh', 'u_bvTex',
      'u_hasBackdrop', 'u_linearBlend', 'u_mode',
      'u_poOn', 'u_poA', 'u_poB', 'u_poTile', 'u_saColor', 'u_saOff', 'u_saSize', 'u_saContour', 'u_saInvert',
      'u_step', 'u_stepN', 'u_view', 'u_stage', 'u_contentStage', 'u_fieldStage',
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

  /** Is the layer's stage field current for this view? (v0.241.5) */
  stageFieldFresh(layerId: string, styles: LayerStyles, view: StageView): boolean {
    const reach = effectReach(styles);
    if (reach === 0) return true;
    const f = this.fields.get(stageId(layerId));
    return !!f && f.epoch === this.epoch && f.view === viewKey(view) && f.reach >= reach;
  }

  /** Build (or reuse) the layer's distance field from `source`'s alpha.
   *  `force` rebuilds even a fresh one (a bake reads different pixels). */
  updateField(layerId: string, styles: LayerStyles, source: WebGLTexture, w: number, h: number, force = false): void {
    const reach = effectReach(styles);
    if (!this.available || reach === 0 || (!force && this.fieldFresh(layerId, styles, w, h))) return;
    this.buildField(layerId, reach, source, w, h, 1, undefined);
  }

  /**
   * Build the layer's field over a region stage from `source`, a stage-sized
   * texture (v0.241.5): at screen resolution, so edges are exact to the
   * screen pixel instead of to the document pixel, and from whatever the
   * stage content is (masked pixels, a group's composite). Distances are
   * still stored in document px.
   */
  updateStageField(layerId: string, styles: LayerStyles, source: WebGLTexture, view: StageView, force = false): void {
    const reach = effectReach(styles);
    if (!this.available || reach === 0 || (!force && this.stageFieldFresh(layerId, styles, view))) return;
    this.buildField(stageId(layerId), reach, source, view.stage.width, view.stage.height, view.scale, viewKey(view));
  }

  private buildField(id: string, reach: number, source: WebGLTexture, w: number, h: number, unit: number, view: string | undefined): void {
    const gl = this.gl;
    let f = this.fields.get(id);
    if (!f || f.width !== w || f.height !== h) {
      if (f) {
        gl.deleteFramebuffer(f.framebuffer);
        gl.deleteTexture(f.texture);
      }
      const texture = this.floatTexture(w, h, gl.R16F, gl.RED, gl.LINEAR);
      f = { texture, framebuffer: this.fbo(texture), width: w, height: h, reach: 0, epoch: -1 };
      this.fields.set(id, f);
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
    // Reach in field px: a stage field floods `unit` times as far.
    const fieldReach = Math.ceil(reach * unit);
    for (let s = nextPow2(Math.ceil((fieldReach + 3) / 2)); s >= 1; s = s / 2) steps.push(s);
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
    gl.uniform1f(gl.getUniformLocation(this.distProgram!, 'u_cap'), (reach + 4) * unit);
    gl.uniform1f(gl.getUniformLocation(this.distProgram!, 'u_unit'), unit);
    gl.bindTexture(gl.TEXTURE_2D, j.tex[cur]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f.framebuffer);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND);
    f.reach = reach;
    f.epoch = this.epoch;
    f.view = view;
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
  /**
   * `view` (region stage, v0.241.4): draw the stage — `view.stage` px, where
   * stage px (0,0) is document point (x, y) and `scale` stage px make a
   * document px — instead of the whole document; `w`/`h` stay the document's
   * size, which every effect's geometry (and the field) is in. The backdrop
   * is then stage-sized; the content is when `contentStage`.
   */
  render(
    layerId: string,
    styles: LayerStyles,
    content: WebGLTexture,
    w: number,
    h: number,
    backdrop: WebGLTexture | null = null,
    view: (StageView & { contentStage: boolean; fieldStage?: boolean }) | null = null,
  ): WebGLTexture {
    const gl = this.gl;
    const ow = view ? view.stage.width : w;
    const oh = view ? view.stage.height : h;
    const out = this.ensureOut(ow, oh);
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
    const fieldStage = !!view?.fieldStage;
    const field = reach > 0 ? this.fields.get(fieldStage ? stageId(layerId) : layerId) : undefined;
    const u = this.u;
    gl.bindVertexArray(this.vao);
    gl.useProgram(this.styleProgram);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.framebuffer);
    gl.viewport(0, 0, ow, oh);
    gl.disable(gl.BLEND);
    gl.uniform2f(u.u_size, w, h);
    gl.uniform3f(u.u_view, view?.x ?? 0, view?.y ?? 0, view?.scale ?? 0);
    gl.uniform2f(u.u_stage, ow, oh);
    gl.uniform1i(u.u_contentStage, view?.contentStage ? 1 : 0);
    gl.uniform1i(u.u_fieldStage, fieldStage ? 1 : 0);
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
    // The repeatable kinds go up as arrays, first instance at index 0.
    const list = <K extends EffectKind>(kind: K): EffectByKind[K][] =>
      on.filter((e) => e.kind === kind).slice(0, MAX_INSTANCES) as EffectByKind[K][];
    const colors = (es: { color: string; opacity: number }[]) =>
      new Float32Array(es.flatMap((e) => [...rgb(e.color), e.opacity]).concat(Array(16).fill(0)).slice(0, 16));
    const modes = (es: { blendMode: string }[]) =>
      new Int32Array([...es.map((e) => BLEND_MODE_INDEX[e.blendMode] ?? 0), 0, 0, 0, 0].slice(0, 4));
    const pad = (xs: number[], n: number) => new Float32Array(xs.concat(Array(n).fill(0)).slice(0, n));
    const shadows = (prefix: 'u_ds' | 'u_is', es: ShadowEffect[]) => {
      gl.uniform1i(u[`${prefix}N`], es.length);
      if (!es.length) return;
      gl.uniform4fv(u[`${prefix}Color`], colors(es));
      gl.uniform2fv(u[`${prefix}Off`], pad(es.flatMap((e) => shadowOffset(e.angle, e.distance)), 8));
      gl.uniform2fv(u[`${prefix}Fall`], pad(es.flatMap((e) => [e.size * e.spread, e.size * (1 - e.spread)]), 8));
      gl.uniform1iv(u[`${prefix}Mode`], modes(es));
    };
    shadows('u_ds', fieldOk ? list('drop-shadow') : []);
    shadows('u_is', fieldOk ? list('inner-shadow') : []);
    const og = fieldOk && has('outer-glow') ? effectOf(styles, 'outer-glow') : undefined;
    color4('u_ogColor', og?.color, og?.opacity ?? 0);
    if (og) gl.uniform2f(u.u_ogFall, og.size * og.spread, og.size * (1 - og.spread));
    const ig = fieldOk && has('inner-glow') ? effectOf(styles, 'inner-glow') : undefined;
    color4('u_igColor', ig?.color, ig?.opacity ?? 0);
    if (ig) gl.uniform2f(u.u_igFall, ig.size * ig.spread, ig.size * (1 - ig.spread));
    const strokes = fieldOk ? list('stroke') : [];
    gl.uniform1i(u.u_stN, strokes.length);
    if (strokes.length) {
      gl.uniform4fv(u.u_stColor, colors(strokes));
      gl.uniform1fv(u.u_stSize, pad(strokes.map((e) => e.size), 4));
      gl.uniform1iv(u.u_stPos, new Int32Array([...strokes.map((e) => (e.position === 'outside' ? 0 : e.position === 'inside' ? 1 : 2)), 0, 0, 0, 0].slice(0, 4)));
      gl.uniform1iv(u.u_stMode, modes(strokes));
    }
    const cos = list('color-overlay');
    gl.uniform1i(u.u_coN, cos.length);
    if (cos.length) {
      gl.uniform4fv(u.u_coColor, colors(cos));
      gl.uniform1iv(u.u_coMode, modes(cos));
    }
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
    const gos = list('gradient-overlay');
    gl.uniform1i(u.u_goN, gos.length);
    gl.activeTexture(gl.TEXTURE2);
    // One LUT row per instance (the sampler needs a float texture even when
    // no gradient is on, so the texture always exists).
    const key = `${linear}|${JSON.stringify(gos.map((g) => g.stops))}`;
    if (!this.lut || key !== this.lutKey) {
      this.lut = this.uploadLutRows(gos.map((g) => g.stops), linear);
      this.lutKey = key;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.lut);
    if (gos.length) {
      const ends = gos.map((g) => overlayEnds(g.shape, g.angle, g.scale, w, h));
      gl.uniform1fv(u.u_goOpacity, pad(gos.map((g) => g.opacity), 4));
      gl.uniform2fv(u.u_goA, pad(ends.flatMap(([a]) => a), 8));
      gl.uniform2fv(u.u_goB, pad(ends.flatMap(([, b]) => b), 8));
      gl.uniform1iv(u.u_goShape, new Int32Array([...gos.map((g) => shapeUniform(g.shape)), 0, 0, 0, 0].slice(0, 4)));
      gl.uniform1iv(u.u_goReverse, new Int32Array([...gos.map((g) => (g.reverse ? 1 : 0)), 0, 0, 0, 0].slice(0, 4)));
      gl.uniform1iv(u.u_goMode, modes(gos));
    }
    const steps = styleSteps({
      ds: fieldOk ? list('drop-shadow').length : 0,
      og: !!og,
      st: strokes.length,
      po: !!po,
      go: gos.length,
      co: cos.length,
      sa: !!sa,
      ig: !!ig,
      is: fieldOk ? list('inner-shadow').length : 0,
      bv: !!bv,
    });
    gl.uniform1iv(u.u_step, new Int32Array([...steps, ...Array(STYLE_STEPS - steps.length).fill(0)]));
    gl.uniform1i(u.u_stepN, steps.length);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, field?.texture ?? this.ensureFlatField());
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, content);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND);
    this.restoreUnits(saved);
    return out.texture;
  }

  /** The Gradient Overlay lookup: LUT_SIZE × MAX_INSTANCES RGBA32F, one row
   *  per instance (rows past the last are transparent). */
  private uploadLutRows(rows: ResolvedStop[][], linear: boolean): WebGLTexture {
    const gl = this.gl;
    const data = new Float32Array(LUT_SIZE * MAX_INSTANCES * 4);
    rows.slice(0, MAX_INSTANCES).forEach((stops, i) => {
      data.set(gradientLut(stops, linear ? rgbToLinear : undefined), i * LUT_SIZE * 4);
    });
    let t = this.lut;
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
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, LUT_SIZE, MAX_INSTANCES, 0, gl.RGBA, gl.FLOAT, data);
    return t;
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
    for (const id of [layerId, stageId(layerId)]) {
      const f = this.fields.get(id);
      if (!f) continue;
      this.gl.deleteFramebuffer(f.framebuffer);
      this.gl.deleteTexture(f.texture);
      this.fields.delete(id);
    }
  }

  /** The output texture's framebuffer (for blitting a bake). */
  outFramebuffer(): WebGLFramebuffer | null {
    return this.out?.framebuffer ?? null;
  }

  /** The output texture (the compositor marks it stage-sized on a region stage). */
  outTexture(): WebGLTexture | null {
    return this.out?.texture ?? null;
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
    for (const j of this.jfas) this.deleteJfa(j);
    this.jfas = [];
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
    const i = this.jfas.findIndex((j) => j.w === w && j.h === h);
    if (i >= 0) {
      const [j] = this.jfas.splice(i, 1);
      this.jfas.unshift(j);
      return j;
    }
    const gl = this.gl;
    // One pair at a time (v0.241.11): a second, kept for the other size, was
    // ~90 MB more on an iPad Pro screen — GPU memory iPadOS reclaims by
    // resetting the context. Switching sizes reallocates, which is cheap
    // next to the flood it serves.
    while (this.jfas.length >= 1) this.deleteJfa(this.jfas.pop()!);
    const t0 = this.floatTexture(w, h, gl.RGBA16F, gl.RGBA, gl.NEAREST);
    const t1 = this.floatTexture(w, h, gl.RGBA16F, gl.RGBA, gl.NEAREST);
    const j = { tex: [t0, t1] as [WebGLTexture, WebGLTexture], fbo: [this.fbo(t0), this.fbo(t1)] as [WebGLFramebuffer, WebGLFramebuffer], w, h };
    this.jfas.unshift(j);
    return j;
  }

  private deleteJfa(j: { tex: [WebGLTexture, WebGLTexture]; fbo: [WebGLFramebuffer, WebGLFramebuffer] }): void {
    const gl = this.gl;
    gl.deleteFramebuffer(j.fbo[0]);
    gl.deleteFramebuffer(j.fbo[1]);
    gl.deleteTexture(j.tex[0]);
    gl.deleteTexture(j.tex[1]);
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
  return activeEffects(styles).some((e) =>
    e.kind === 'bevel' ? e.highlightMode !== 'normal' || e.shadowMode !== 'normal' : e.blendMode !== 'normal');
}

/** The shader's mode array for the single effects (order in STYLE_SRC's u_mode). */
function effectModes(styles: LayerStyles | undefined): Int32Array {
  const modes = new Int32Array(6);
  const idx = (m: string | undefined) => BLEND_MODE_INDEX[m ?? 'normal'] ?? 0;
  for (const e of activeEffects(styles)) {
    switch (e.kind) {
      case 'outer-glow': modes[0] = idx(e.blendMode); break;
      case 'pattern-overlay': modes[1] = idx(e.blendMode); break;
      case 'satin': modes[2] = idx(e.blendMode); break;
      case 'inner-glow': modes[3] = idx(e.blendMode); break;
      case 'bevel':
        modes[4] = idx(e.highlightMode);
        modes[5] = idx(e.shadowMode);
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
