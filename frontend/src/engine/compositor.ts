import { blendIfIsOff, FULL_RANGE, type BlendIf } from './look-meta';
import type { MotionAt } from './anim/motion';
import { rasterizeVectorMask, transformVectorMask, vectorMaskActive, type VectorMaskSpec } from './vector-mask';
import type { AdjustCtx, AdjustmentRenderer } from './adjustments/adjustment-renderer';
import type { PaintDocument } from './document';
import { ENGINE_DEFAULT_DPI, flattenPaintLayers } from './document';
import { fieldBlurMax, isFillKind, readsBackdrop } from './adjustments/adjustment-renderer';
import type { BlendMode, Layer, LayerGroup, LayerNode } from './layer';
import { activeFilters, isAdjustmentLayer, isGroup, isSmartFilterKind, panelBorderChild } from './layer';
import { colorFormatOf, createFramebuffer, createProgram, createTexture, isFloatColor } from './renderer/gl-utils';
import { LazyTarget } from './renderer/lazy-target';
import { TileMaterializer, type TileRegion } from './tile-materializer';
import { colorSurface, maskSurface } from './layer-surface';
import { PIGMENT_GLSL, usePigmentModel } from './color/pigment';
import { P3_GLSL, SRGB_GLSL } from './color/color';
import type { Size, ViewportState } from '../utils/coords';
import type { GradientShape, ResolvedStop } from '../utils/gradient';
import { GRADIENT_RAMP_GLSL, shapeUniform, uploadGradientLut } from './renderer/gradient-ramp';
import { needsBackdrop, StyleRenderer, type StageView } from './styles/style-renderer';
import { aboveFlattenable, cacheSplit, rangeHolds } from './layer-cache';
import { partialComposite, planStage, stageSize, treeReach, treeUsesViewRotation, type StageFrame } from './partial-composite';
import type { Rect } from './history/history';

/** Dither a stroke's flatten (see the blend shader's `ditherOut`): the seed
 *  varies the grain from stroke to stroke, the rect bounds the pass. */
export interface StrokeDither {
  seed: number;
  rect: Rect;
}
import type { AddModel } from './color/add-model';
import { BLEND_GLSL, BLEND_MODE_INDEX, DISSOLVE_INDEX } from './renderer/blend-glsl';
import { effectReach, hasActiveStyles, type LayerStyles } from './styles/layer-styles';

/**
 * Compositor — draws the document's visible layers onto the display canvas
 * through the viewport transform, including the in-progress stroke overlay.
 *
 * Everything is premultiplied alpha. Simple blend modes use fixed-function GL
 * blending; shader-based blend modes (overlay, …) come with the layers phase.
 *
 * Active stroke compositing:
 *  - paint: stroke texture is drawn over the active layer at the brush's
 *    opacity cap ("stroke over layer over below" ≡ "(stroke over layer) over
 *    below", so no extra pass is needed).
 *  - erase: must only remove the active layer's own pixels, so layer+stroke
 *    are combined in a scratch framebuffer (dest-out) and the result is drawn
 *    in the layer's place.
 */

/**
 * How much of the paper's own strength becomes *visible* tooth (v0.152.0). The
 * paper's 0..1 drives the wet sim's physics, where 0.85 (Rough) is a strong but
 * sane absorption/granulation figure. Shading the canvas by that much would
 * bury the artwork under noise, so the visible pass takes a fraction of it —
 * enough that Linen reads as linen at 100% zoom, not so much that a drawing
 * looks dirty.
 */
const VISIBLE_PAPER_SCALE = 0.42;

const VERTEX_SRC = `#version 300 es
in vec2 a_pos;                // unit quad, (0,0)..(1,1)
uniform mat3 u_matrix;        // unit quad -> clip space
out vec2 v_uv;
void main() {
  v_uv = a_pos;
  vec3 p = u_matrix * vec3(a_pos, 1.0);
  gl_Position = vec4(p.xy, 0.0, 1.0);
}`;

// Projective (4-corner distort) variant: u_matrix is a homography mapping the
// unit square to an arbitrary destination quad. Keeping gl_Position.w = p.z lets
// the hardware interpolate v_uv perspective-correctly (no two-triangle artifact).
// u_uvRect addresses the content's bbox region within the doc-sized texture.
const DISTORT_VERTEX_SRC = `#version 300 es
in vec2 a_pos;
uniform mat3 u_matrix;
uniform vec4 u_uvRect;        // content bbox in texture UV: (x, y, width, height)
out vec2 v_uv;
void main() {
  v_uv = u_uvRect.xy + a_pos * u_uvRect.zw;
  vec3 p = u_matrix * vec3(a_pos, 1.0);
  gl_Position = vec4(p.xy, 0.0, p.z);
}`;

// Multiply a source texture's coverage by a mask's red channel (layer masks).
// Premultiplied alpha → scaling all four channels by mask.r scales coverage.
const MASKMUL_FRAGMENT_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_src;
uniform sampler2D u_mask;
uniform sampler2D u_vmask;  // the vector mask, rasterized (coverage in .r)
uniform float u_hasMask;
uniform float u_hasVmask;
uniform float u_density; // Photoshop mask density: 1 = the mask hides fully
// Region stage (v0.229.0): x = on, y = the source is stage-sized, z = the
// mask is stage-sized (a live mask preview), w = the vector mask is
// (v0.241.3); u_regionSize = stage px.
uniform vec4 u_region;
uniform vec2 u_regionSize;
in vec2 v_uv;
out vec4 outColor;
void main() {
  vec2 st = gl_FragCoord.xy / max(u_regionSize, vec2(1.0));
  vec2 muv = u_region.x > 0.5 && u_region.z > 0.5 ? st : v_uv;
  vec2 suv = u_region.x > 0.5 && u_region.y > 0.5 ? st : v_uv;
  float m = u_hasMask > 0.5 ? 1.0 - u_density * (1.0 - texture(u_mask, muv).r) : 1.0;
  vec2 vuv = u_region.x > 0.5 && u_region.w > 0.5 ? st : v_uv;
  float v = u_hasVmask > 0.5 ? texture(u_vmask, vuv).r : 1.0;
  outColor = texture(u_src, suv) * (m * v);
}`;

/**
 * A clipped adjustment layer's result, written straight over its clip family
 * (blending off). `u_base` is the family before the adjustment, `u_adj` the
 * same pixels adjusted; the result mixes them by opacity × mask in
 * UNpremultiplied colour and keeps the family's alpha exactly.
 *
 * It used to be drawn with the clip blend (src·dstA): the adjusted family is
 * already premultiplied by that alpha, so it was multiplied twice, and
 * wherever the base was semi-transparent — every soft brush edge — the
 * adjustment only half applied, with the original colour showing through.
 * Keeping the family's alpha also keeps a blur or a generator inside the base,
 * which is what clipping means (artist feedback round 21).
 */
const KNOCKOUT_FRAGMENT_SRC = `#version 300 es
precision highp float;
// Knockout (PSD parity 3e, v0.202.2): where the layer's shape is, replace the
// composite so far with what the hole reveals — transparent (the hole shows
// what is under the group once the group lands) or the Background snapshot.
//   out = mix(cur, bg, cov.a · opacity)
uniform sampler2D u_cov;   // the layer's masked content: its shape is .a
uniform sampler2D u_cur;   // the target so far (backdrop copy)
uniform sampler2D u_bg;    // what the hole reveals
uniform float u_hasBg;
uniform float u_opacity;
// Region stage (v0.240.2): which inputs are stage-sized, read at the
// fragment's own pixel (x: cov, y: cur, z: bg) — the rest at document uv.
uniform vec3 u_stageIn;
uniform vec2 u_stageSize;
in vec2 v_uv;
out vec4 outColor;
void main() {
  vec2 suv = gl_FragCoord.xy / max(u_stageSize, vec2(1.0));
  float k = texture(u_cov, u_stageIn.x > 0.5 ? suv : v_uv).a * u_opacity;
  vec4 bg = u_hasBg > 0.5 ? texture(u_bg, u_stageIn.z > 0.5 ? suv : v_uv) : vec4(0.0);
  outColor = mix(texture(u_cur, u_stageIn.y > 0.5 ? suv : v_uv), bg, k);
}`;

/** Adjustment kinds whose result at a pixel depends on that pixel alone:
 *  safe on a region stage as they are (v0.240.1). */
const REGION_POINTWISE_KINDS: ReadonlySet<string> = new Set([
  'brightness-contrast', 'hue-saturation', 'color-balance', 'gradient-map', 'color-to-alpha',
  'replace-color', 'selective-color', 'exposure', 'vibrance', 'photo-filter', 'color-lookup',
  'cmyk-selective-color', 'channel-mixer', 'black-white', 'threshold', 'posterize', 'levels',
  'curves', 'invert', 'solid-fill',
]);

/** Adjustment kinds anchored to document positions (grain, tiles, dot screens,
 *  facets): on a region stage their shaders work in doc px through `u_view`,
 *  and the stage reaches past the view by `regionReach` (v0.240.3). */
const REGION_POSITIONAL_KINDS: ReadonlySet<string> = new Set([
  'noise', 'halftone', 'tone', 'mosaic', 'crystallize',
  // v0.241.2: blurs — their radius scaled to stage px, the stage grown by it.
  'gaussian-blur', 'motion-blur', 'sharpen', 'bloom',
  // v0.241.6: generated kinds — a picture of document positions alone
  // (genPx), read from nothing beneath, so no reach.
  'gradient-fill', 'pattern-fill', 'clouds', 'fog', 'smoke', 'nebula', 'starfield', 'lens-flare',
  // v0.241.7: neighbour filters with a bounded reach — offsets in doc px
  // (docPx / uvOf) or radii scaled to stage px; regionReach adds each reach.
  'chromatic-aberration', 'emboss', 'oil-paint', 'wind', 'line-art', 'tilt-shift', 'iris-blur', 'field-blur',
]);

const CLIP_ADJUST_FRAGMENT_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_base;
uniform sampler2D u_adj;
uniform sampler2D u_mask;
uniform sampler2D u_vmask;
uniform float u_hasMask;
uniform float u_hasVmask;
uniform float u_density;
uniform float u_opacity;
// Region stage (v0.240.1): base and adjusted are stage-sized there, read at
// the fragment's own pixel (x: base, y: adjusted; zw: the stage size); the
// masks are the document's, read at document uv — except a vector mask
// rasterized for the stage (u_vmaskStage, v0.241.3).
uniform vec4 u_stage;
uniform float u_vmaskStage;
in vec2 v_uv;
out vec4 outColor;
void main() {
  vec2 suv = gl_FragCoord.xy / max(u_stage.zw, vec2(1.0));
  vec4 f = texture(u_base, u_stage.x > 0.5 ? suv : v_uv);
  vec4 a = texture(u_adj, u_stage.y > 0.5 ? suv : v_uv);
  float k = u_opacity * (u_hasMask > 0.5 ? 1.0 - u_density * (1.0 - texture(u_mask, v_uv).r) : 1.0)
    * (u_hasVmask > 0.5 ? texture(u_vmask, u_vmaskStage > 0.5 ? suv : v_uv).r : 1.0);
  vec3 fc = f.a > 0.0 ? f.rgb / f.a : vec3(0.0);
  vec3 ac = a.a > 0.0 ? a.rgb / a.a : fc;
  outColor = vec4(mix(fc, ac, k) * f.a, f.a);
}`;

const FRAGMENT_SRC = `#version 300 es
precision highp float;
${SRGB_GLSL}
${P3_GLSL}
uniform sampler2D u_tex;
uniform float u_opacity;
uniform sampler2D u_selMask;
uniform float u_maskMode;     // 0 = off, 1 = keep selected, -1 = keep unselected
uniform float u_grayscale;    // 0 = colour, 1 = desaturate (value-check view)
uniform vec4 u_ghost;         // onion-skin tint (rgb) + mix strength (a); 0 = off
uniform float u_proof;        // 1 = CMYK soft-proof present (print preview)
uniform highp sampler3D u_proofLut; // sRGB → printed sRGB + gamut ΔE in alpha
uniform float u_lutGrid;      // proof LUT edge length (points per axis)
uniform vec3 u_proofLo;       // linear black the proof is normalised against
uniform vec3 u_proofHi;       // linear white the proof is normalised against
uniform float u_gamutWarn;    // flag colours above this ΔE (×8, LUT units); 0 = off
uniform float u_oetf;         // 1 = encode linear→sRGB (final present of a scene-linear doc)
uniform float u_gamut;        // 1 = re-encode sRGB→Display-P3 (final present of a P3 doc)
uniform float u_relief;       // 1 = impasto relief lighting (final present only)
uniform sampler2D u_height;   // impasto height field (doc-sized, R = height)
uniform vec2 u_heightTexel;
uniform float u_metallic;     // per-layer metallic paint strength (0 = off)
uniform vec2 u_lightRot;      // cos/sin of the canvas rotation (glints shimmer)
uniform vec2 u_metalDoc;      // doc size in px (flake noise is doc-anchored)
uniform float u_paperVis;     // 1 = draw the document paper's tooth (final present only)
uniform sampler2D u_paperTex; // paper grain tile (R8, REPEAT) on unit 5
// Sheet look (v0.198.2): mottle (r) and fleck (g) tile on unit 8, same uv as
// the grain. Mottle swings the sheet's tone, fleck < 0.5 tints toward the
// paper's speck colour (u_paperFleck, a ratio of the sheet colour), > 0.5 is
// a light fibre. Folded into the same multiplicative factor as the relief.
uniform float u_paperLookOn;
uniform sampler2D u_paperLook;
uniform float u_paperMottle;
uniform vec3 u_paperFleck;
uniform float u_paperTexel;   // 1 / (tile px × scale): doc px → grain uv
uniform float u_paperAmt;     // visible-tooth strength 0..1
uniform vec2 u_paperDoc;      // doc size in px (the tooth is doc-anchored)
uniform float u_paperLinear;  // 1 = the tooth is shading scene-linear pixels
// Region stage (v0.229.0): a stage-sized source (a scratch, a region display
// texture) is read at the fragment's own stage pixel, since the quad's uv is
// document uv there. x = on, yz = stage size in px.
uniform vec3 u_stageUV;
// Doc uv of the quad's uv: identity, except when presenting a region stage
// (its quad is the region): offset xy, scale zw. Paper, relief, metallic and
// the selection mask are anchored to the document, so they read this.
uniform vec4 u_docUv;
in vec2 v_uv;
out vec4 outColor;
float mhash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
void main() {
  vec2 duv = u_docUv.xy + v_uv * u_docUv.zw;
  float keep = 1.0;
  if (u_maskMode > 0.5) keep = texture(u_selMask, duv).r;
  else if (u_maskMode < -0.5) keep = 1.0 - texture(u_selMask, duv).r;
  // Premultiplied alpha: scaling the whole color applies opacity.
  vec2 tuv = u_stageUV.x > 0.5 ? gl_FragCoord.xy / u_stageUV.yz : v_uv;
  vec4 c = texture(u_tex, tuv) * u_opacity * keep;
  // Impasto relief (wet-engine Phase 3): normal from the height field, one
  // fixed directional light — thick paint catches light along its ridges.
  // Gated to height presence so flat canvas is byte-identical.
  if (u_relief > 0.5) {
    float hl = texture(u_height, duv - vec2(u_heightTexel.x, 0.0)).r;
    float hr = texture(u_height, duv + vec2(u_heightTexel.x, 0.0)).r;
    float hu = texture(u_height, duv - vec2(0.0, u_heightTexel.y)).r;
    float hd = texture(u_height, duv + vec2(0.0, u_heightTexel.y)).r;
    float amt = smoothstep(0.02, 0.25, max(max(hl, hr), max(hu, hd)));
    vec3 n = normalize(vec3((hl - hr) * 9.0, (hu - hd) * 9.0, 1.0));
    if (amt > 0.0) {
      // Strong normal response on purpose: stroke-edge height gradients are
      // only a few % per px, and a timid scale shades flanks by ~1 lum —
      // invisible. Impasto should read like Fresco's thick paint.
      vec3 L = normalize(vec3(-0.45, -0.6, 0.66));
      float diff = clamp(dot(n, L), 0.0, 1.0);
      float spec = pow(clamp(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0, 1.0), 22.0);
      c.rgb *= mix(1.0, 0.62 + 0.62 * diff, amt);
      c.rgb += spec * 0.3 * amt * c.a;
    }
    // Metallic paint (v0.136.1, per layer): flake micro-normals + the paint's
    // own colour tinting the reflection (gold reflects gold). Flakes are a
    // static doc-anchored hash (deterministic replays); the light azimuth
    // follows the canvas ROTATION, so turning the canvas shimmers the metal
    // like tilting a gilded page. Rides the impasto normal when heights
    // exist; flat metallic strokes still glint from the flakes alone.
    if (u_metallic > 0.003 && c.a > 0.003) {
      vec3 straight = c.rgb / max(c.a, 1e-4);
      vec2 fp = floor(duv * u_metalDoc);
      vec2 fj = vec2(mhash(fp), mhash(fp + 17.7)) - 0.5;
      vec3 nm = normalize(vec3(n.xy * 2.0 + fj * 1.6, 1.0));
      vec3 Lm = normalize(vec3(
        -0.45 * u_lightRot.x + 0.6 * u_lightRot.y,
        -0.6 * u_lightRot.x + 0.45 * u_lightRot.y,
        0.66));
      float diffM = clamp(dot(nm, Lm), 0.0, 1.0);
      float specM = pow(clamp(dot(reflect(-Lm, nm), vec3(0.0, 0.0, 1.0)), 0.0, 1.0), 22.0);
      vec3 metal = straight * (0.30 + 0.55 * diffM) + straight * specM * 1.5 + vec3(specM * 0.22);
      c.rgb = mix(c.rgb, min(metal, vec3(1.0)) * c.a, u_metallic);
    }
  }
  // Scene-linear present: encode straight color to sRGB for the display, then
  // re-premultiply. Only set on the final stage→screen blit; intermediate
  // composites stay linear so the "over" math is correct.
  if (u_oetf > 0.5) {
    vec3 straight = c.a > 0.0 ? c.rgb / c.a : c.rgb;
    c.rgb = lin2srgb(straight) * c.a;
  }
  // Value-check preview: collapse to perceptual luminance (Rec.709). The
  // weights are linear over the premultiplied rgb, so alpha is untouched.
  float lum = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  c.rgb = mix(c.rgb, u_ghost.rgb * c.a, u_ghost.a); // onion-skin tint (premult)
  outColor = vec4(mix(c.rgb, vec3(lum), u_grayscale), c.a);
  // Visible paper tooth (v0.152.0). Until now the document's paper only fed the
  // wet sim, so choosing Linen left the canvas looking blank — the artist's
  // report. Rebelle renders the surface itself, and paint sits *in* it.
  //
  // Relief lighting from the grain as a height field (same normal-from-gradient
  // trick as impasto above, one fixed light), so the weave reads as a lit
  // surface rather than flat noise. Anchored in DOC pixels, so the tooth stays
  // put on the paper as you pan and zoom instead of crawling with the viewport.
  //
  // Darken-only on purpose: outColor is premultiplied, so scaling rgb by <=1 is
  // always valid, while brightening could push rgb past alpha and produce a
  // colour that can't exist. On white paper a pure darken still reads as tooth.
  if (u_paperVis > 0.5) {
    vec2 pUv = duv * u_paperDoc * u_paperTexel;
    vec2 pTexel = vec2(u_paperTexel);
    float pl = texture(u_paperTex, pUv - vec2(pTexel.x, 0.0)).r;
    float pr = texture(u_paperTex, pUv + vec2(pTexel.x, 0.0)).r;
    float pu = texture(u_paperTex, pUv - vec2(0.0, pTexel.y)).r;
    float pd = texture(u_paperTex, pUv + vec2(0.0, pTexel.y)).r;
    vec3 pn = normalize(vec3((pl - pr) * 2.0, (pu - pd) * 2.0, 1.0));
    vec3 pL = normalize(vec3(-0.45, -0.6, 0.66));
    float lambert = clamp(dot(pn, pL), 0.0, 1.0);
    // Height itself also shades: valleys sit in shadow even where the surface
    // is locally flat, which is what stops a fine weave reading as pure noise.
    float h = texture(u_paperTex, pUv).r;
    float shade = mix(1.0, 0.55 + 0.45 * (0.35 + 0.65 * lambert) * (0.4 + 0.6 * h), u_paperAmt);
    vec3 look = vec3(shade);
    if (u_paperLookOn > 0.5) {
      vec2 lk = texture(u_paperLook, pUv).rg;
      float amt = u_paperAmt / ${VISIBLE_PAPER_SCALE.toFixed(3)};
      look *= 1.0 + (lk.r - 0.5) * u_paperMottle * 2.0 * amt;
      float fl = (lk.g - 0.5) * 2.0 * amt;
      look *= fl < 0.0 ? mix(vec3(1.0), u_paperFleck, -fl) : vec3(1.0 + 0.12 * fl);
    }
    // On screen the tooth shades the sRGB-encoded present. The export pass
    // shades a scene-linear stage instead (a float document is encoded to sRGB
    // afterwards, JS-side), so raise the factor to the sRGB exponent there —
    // otherwise the same paper reads weaker in the file than on the canvas.
    outColor.rgb *= u_paperLinear > 0.5 ? pow(look, vec3(2.2)) : look;
    // A light fibre or mottle can brighten: keep premultiplied rgb ≤ alpha.
    outColor.rgb = min(outColor.rgb, vec3(outColor.a));
  }
  // CMYK soft-proof (print preview). A print has no transparency, so composite
  // over white, then sample the press LUT — built-in model or loaded ICC
  // profile, both baked the same way (engine/color/press-profile.ts). The LUT's
  // rgb is the *absolute* print (paper white and ink black included) and its
  // alpha carries the gamut error (ΔE × 8) for this colour.
  //
  // u_proofLo/u_proofHi normalise that absolute print back onto the display's
  // black/white. Both default to the press's own black/white — so paper tint
  // and the fact that ink black isn't display black don't wash out the whole
  // preview — and "simulate paper white" / "simulate black ink" put them back
  // to 0/1, which is the *absolute* rendering. Same idea as a proofing app's
  // paper-simulation checkbox, plus black-point compensation.
  //
  // The gamut warning shares the lookup but is an independent toggle (as in
  // Photoshop/Affinity): the proof shows what a colour *becomes*, the warning
  // shows *where the press had to move it* — useful while painting, before
  // committing to the proofed view.
  if (u_proof > 0.5 || u_gamutWarn > 0.0) {
    vec3 onWhite = clamp(outColor.rgb + vec3(1.0 - outColor.a), 0.0, 1.0);
    vec3 uvw = onWhite * ((u_lutGrid - 1.0) / u_lutGrid) + vec3(0.5 / u_lutGrid);
    vec4 press = texture(u_proofLut, uvw);
    if (u_proof > 0.5) {
      vec3 rel = (srgb2lin(press.rgb) - u_proofLo) / max(u_proofHi - u_proofLo, vec3(1e-4));
      outColor = vec4(lin2srgb(clamp(rel, 0.0, 1.0)), 1.0);
    }
    // Flat red, the way proofing apps flag "non-printable colours".
    if (u_gamutWarn > 0.0 && press.a * 255.0 >= u_gamutWarn) outColor = vec4(0.78, 0.06, 0.10, 1.0);
  }
  // P3-tagged canvas: re-encode the sRGB present into Display-P3 so our sRGB
  // content displays correctly (in-gamut sRGB is unchanged; only set on the
  // final present of a P3 document). Straight → convert → re-premultiply.
  if (u_gamut > 0.5) {
    vec3 s = outColor.a > 0.0 ? outColor.rgb / outColor.a : outColor.rgb;
    outColor.rgb = srgb2displayP3(s) * outColor.a;
  }
}`;

const GRADIENT_FRAGMENT_SRC = `#version 300 es
precision highp float;
uniform vec2 u_a;             // gradient start, doc px
uniform vec2 u_b;             // gradient end, doc px
uniform int u_shape;          // GRADIENT_SHAPES index: linear radial angle reflected diamond
uniform highp sampler2D u_lut; // N×1 RGBA32F straight-alpha ramp, texel i at t = i/(N-1)
uniform vec2 u_docSize;
uniform sampler2D u_tex;      // selection mask
uniform float u_useMask;
in vec2 v_uv;
out vec4 outColor;
${GRADIENT_RAMP_GLSL}
void main() {
  // Shape maths + ramp read shared with the Gradient fill layer (renderer/gradient-ramp.ts).
  vec4 c = sampleRamp(u_lut, gradientT(v_uv * u_docSize, u_a, u_b, u_shape));
  float a = c.a * mix(1.0, texture(u_tex, v_uv).r, u_useMask);
  outColor = vec4(c.rgb * a, a); // premultiplied
}`;

const ANTS_FRAGMENT_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_tex;      // selection mask (R channel)
uniform vec2 u_texel;         // 1/docSize
uniform float u_time;         // seconds, drives the crawl
in vec2 v_uv;
out vec4 outColor;
void main() {
  float m = texture(u_tex, v_uv).r;
  float n = min(
    min(texture(u_tex, v_uv + vec2(u_texel.x, 0.0)).r,
        texture(u_tex, v_uv - vec2(u_texel.x, 0.0)).r),
    min(texture(u_tex, v_uv + vec2(0.0, u_texel.y)).r,
        texture(u_tex, v_uv - vec2(0.0, u_texel.y)).r));
  // Inner boundary: selected pixel with an unselected neighbor.
  if (m < 0.5 || n > 0.5) discard;
  float d = mod(gl_FragCoord.x + gl_FragCoord.y + u_time * 24.0, 12.0);
  outColor = d < 6.0 ? vec4(0.0, 0.0, 0.0, 1.0) : vec4(1.0, 1.0, 1.0, 1.0);
}`;

/**
 * Shader blend for modes that need the backdrop (everything beyond
 * normal/add/multiply/screen). Premultiplied W3C source-over compositing with a
 * blend function B(Cb,Cs). Separable modes blend per channel; the last four are
 * non-separable (operate on the whole colour).
 */
const BLEND_FRAGMENT_SRC = `#version 300 es
precision highp float;
${SRGB_GLSL}
uniform sampler2D u_src;
uniform sampler2D u_backdrop;
uniform float u_opacity;
uniform int u_mode;
uniform float u_linear;       // 1 = scene-linear doc: wrap blend math in sRGB; 2 = and Add model 2
uniform float u_alphaLock;    // 1 = recolour inside the backdrop's own alpha
// Stroke flatten onto an 8-bit layer (v0.255.3): 1 = add ±½ level of noise
// where the stroke covers, seeded per stroke, so the float stroke's fine
// steps survive the rounding to 1/255 as grain instead of bands.
uniform float u_dither;
uniform uint u_ditherSeed;
// Blend If (Photoshop's blending ranges): [gray, r, g, b] slider pairs as
// (black low, black high, white low, white high) in 0..255.
uniform int u_blendIf;
uniform vec4 u_bifSrc[4];
uniform vec4 u_bifDst[4];
// Region stage (v0.229.0): x = on, y = the source is stage-sized, zw = stage
// size. The backdrop is always a stage-sized copy, read at the fragment's
// stage pixel; a doc-sized source keeps the quad's (doc) uv.
uniform vec4 u_region;
in vec2 v_uv;
out vec4 outColor;
${PIGMENT_GLSL}
float bifWeight(vec4 r, float v) {
  v = floor(v * 255.0 + 0.5);
  if (v < r.x || v > r.w) return 0.0;
  if (v < r.y) return (v - r.x) / (r.y - r.x);
  if (v > r.z) return (r.w - v) / (r.w - r.z);
  return 1.0;
}
float blendIfAt(vec3 s, vec3 b) {
  float g = 0.3, gG = 0.59, gB = 0.11;
  float w = bifWeight(u_bifSrc[0], dot(s, vec3(g, gG, gB))) * bifWeight(u_bifDst[0], dot(b, vec3(g, gG, gB)));
  for (int i = 0; i < 3; i++) w *= bifWeight(u_bifSrc[i + 1], s[i]) * bifWeight(u_bifDst[i + 1], b[i]);
  return w;
}
// Premultiplied linear ⇄ premultiplied sRGB (blend math runs in sRGB so modes
// look identical to an 8-bit doc; the result is stored back in linear).
vec4 premLin2Srgb(vec4 p) {
  vec3 s = p.a > 0.0 ? p.rgb / p.a : p.rgb;
  return vec4(lin2srgb(s) * p.a, p.a);
}
vec4 premSrgb2Lin(vec4 p) {
  vec3 s = p.a > 0.0 ? p.rgb / p.a : p.rgb;
  return vec4(srgb2lin(s) * p.a, p.a);
}
${BLEND_GLSL}
uint ditherHash(uint x) {
  x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16;
  return x;
}
// Uniform noise of one level, centred: the rounding that follows then keeps
// every value's mean exact (a value 0.3 level above k lands on k+1 30% of the
// time). One noise value for all four channels, so the grain is in lightness,
// not colour; rgb stays ≤ a (premultiplied). Only where the stroke covers, so
// the rest of the layer is written back unchanged.
vec4 ditherOut(vec4 c, float cover) {
  if (u_dither < 0.5 || cover <= 0.0) return c;
  uvec2 p = uvec2(gl_FragCoord.xy);
  float n = float(ditherHash(p.x ^ ditherHash(p.y ^ ditherHash(u_ditherSeed)))) / 4294967296.0 - 0.5;
  vec4 d = clamp(c + n / 255.0, 0.0, 1.0);
  d.rgb = min(d.rgb, vec3(d.a));
  return d;
}
vec3 blendColor(int m, vec3 b, vec3 s) {
  if (m == 19) return pigmentMix(b, s, 0.5);               // subtractive pigment glaze
  return blendRgb(m, b, s);
}
void main() {
  vec2 stuv = gl_FragCoord.xy / max(u_region.zw, vec2(1.0));
  vec4 sp = texture(u_src, u_region.x > 0.5 && u_region.y > 0.5 ? stuv : v_uv) * u_opacity;
  vec4 bp = texture(u_backdrop, u_region.x > 0.5 ? stuv : v_uv);
  // Scene-linear doc: convert to sRGB so the blend + over math reproduces the
  // 8-bit look exactly, then convert the result back to linear for storage.
  if (u_linear > 0.5) { sp = premLin2Srgb(sp); bp = premLin2Srgb(bp); }
  float as = sp.a, ab = bp.a;
  vec3 Cs = as > 0.0 ? sp.rgb / as : vec3(0.0);
  vec3 Cb = ab > 0.0 ? bp.rgb / ab : vec3(0.0);
  // Dissolve: Normal, with the layer's coverage turned into a random dither
  // (Photoshop) — each pixel is fully the layer or fully the backdrop. The
  // hash is per document pixel, so the pattern is stable while you work.
  if (u_mode == ${DISSOLVE_INDEX}) {
    float r = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453);
    as = r < as ? 1.0 : 0.0;
  }
  // Blend If: the layer shows only where its own tones (This Layer) and the
  // tones under it (Underlying Layer) fall inside the sliders.
  if (u_blendIf == 1) as *= blendIfAt(Cs, Cb);
  vec3 B = blendColor(u_mode, Cb, Cs);
  // Transparency (alpha) lock: the paint may only recolour pixels the layer
  // already has, and may never change their alpha. So the blend runs as if the
  // backdrop were opaque — Co = mix(Cb, B, as) — and the result is
  // re-premultiplied by the backdrop's own alpha, which is also the output
  // alpha. (Forcing ab = 1 in the formula below and multiplying through by ab
  // gives exactly this, so a locked Multiply matches an unlocked one inside
  // the shape.) Without it, a locked stroke had to fall back to the
  // fixed-function recolour, which silently treated every brush blend mode as
  // Normal — see docs/bugs/bug-fixes.md (v0.176.5).
  if (u_alphaLock > 0.5) {
    outColor = ditherOut(vec4((as * B + (1.0 - as) * Cb) * ab, ab), as);
    if (u_linear > 1.5 && u_mode == 18) outColor.rgb = min(outColor.rgb, max(vec3(ab), bp.rgb));
    if (u_linear > 0.5) outColor = premSrgb2Lin(outColor);
    return;
  }
  float ao = as + ab * (1.0 - as);
  vec3 outPremult = as * (1.0 - ab) * Cs + as * ab * B + (1.0 - as) * ab * Cb;
  outColor = ditherOut(vec4(outPremult, ao), as);
  // Add model 2: stop at white, as an 8-bit buffer does — but never darken a
  // backdrop that is already brighter than white.
  if (u_linear > 1.5 && u_mode == 18) outColor.rgb = min(outColor.rgb, max(vec3(1.0), bp.rgb));
  if (u_linear > 0.5) outColor = premSrgb2Lin(outColor);
}`;

/** Stage (area around the document) clear color — the dark-theme default.
 *  The UI overrides it per theme via `Compositor.stageColor` (light theme
 *  uses a neutral light gray, Photoshop-pasteboard style). */
const STAGE_COLOR_DARK: [number, number, number] = [0.1, 0.1, 0.1];

// Transparency checkerboard drawn behind the document. Squares are screen-fixed
// (sized from gl_FragCoord in device px) so they don't zoom with the canvas —
// the Photoshop/Krita/Procreate convention. It fills the document quad only, so
// the canvas bounds stay visible even when the artwork is fully transparent.
const CHECKER_FRAGMENT_SRC = `#version 300 es
precision highp float;
uniform float u_square;        // checker square size, device px
out vec4 outColor;
void main() {
  vec2 cell = floor(gl_FragCoord.xy / u_square);
  float c = mod(cell.x + cell.y, 2.0);
  outColor = vec4(mix(vec3(0.85), vec3(0.64), c), 1.0);
}`;

// Decode a premultiplied sRGB texture to premultiplied linear-light. Used after
// uploading an sRGB DOM image/text canvas into a scene-linear (float) layer.
const SRGB_DECODE_FRAGMENT_SRC = `#version 300 es
precision highp float;
${SRGB_GLSL}
uniform sampler2D u_tex;
// The target pixel's texel: fragment position minus the viewport origin. An
// exact fetch, so a region upload decodes bit-for-bit like a whole one (a
// filtered read at computed coordinates can mix in a neighbour's low bits).
uniform ivec2 u_origin;
in vec2 v_uv;
out vec4 outColor;
void main() {
  vec4 p = texelFetch(u_tex, ivec2(gl_FragCoord.xy) - u_origin, 0);
  vec3 s = p.a > 0.0 ? p.rgb / p.a : p.rgb;
  outColor = vec4(srgb2lin(s) * p.a, p.a);
}`;

/** Modes expressible with fixed-function GL blending (fast path, no backdrop copy). */
const FIXED_MODES = new Set<BlendMode>(['normal', 'add', 'multiply', 'screen']);

/** Shader mode index for the backdrop-based blend program. */

/** Unit quad → full framebuffer in document orientation (no y-flip). */
const DOC_SPACE_MATRIX = new Float32Array([2, 0, 0, 0, 2, 0, -1, -1, 1]);
/** Doc px added around a partial composite's damage, so a pixel at its edge
 *  that samples a neighbour (bilinear upscale into a supersampled stage)
 *  still reads fresh pixels. */
const PARTIAL_PAD = 4;

/**
 * The children a TRACK group draws for one sheet: the sheet itself plus the
 * clipped layers riding on it (a colour sheet clipped to its line sheet has to
 * come along, or the drawing loses its clip family the moment it's a track).
 */
function sheetFamily(children: LayerNode[], sheetId: string): LayerNode[] {
  const at = children.findIndex((c) => c.id === sheetId);
  if (at < 0) return [];
  const out: LayerNode[] = [children[at]];
  for (let i = at + 1; i < children.length; i++) {
    const next = children[i];
    if (isGroup(next) || !next.clipped) break;
    out.push(next);
  }
  return out;
}

export interface ActiveStrokeState {
  texture: WebGLTexture;
  /** Doc-space rect the texture covers (wet-rect sim preview). Omitted =
   *  the texture is document-sized/aligned (normal stroke textures). */
  rect?: { x: number; y: number; width: number; height: number };
  /** Brush stroke-level opacity cap. */
  opacity: number;
  erase: boolean;
  /** How the stroke composites into its layer (default 'normal'). */
  blendMode: BlendMode;
  /** Id of the paint layer being painted (anywhere in the tree). */
  layerId: string;
  /** The stroke is editing the layer's MASK, not its colour (live preview folds
   *  the stroke into the mask instead of the layer pixels). */
  maskTarget?: boolean;
  /** Identity of the stroke: the same object for every frame of one stroke, a
   *  new one for the next. Lets the zoomed-out preview (mergeLiveStroke) keep
   *  its merged layer between frames. Absent = rebuild it every frame. */
  key?: object;
}

/** Marching-ants overlay state for the current selection. */
export interface SelectionOverlay {
  texture: WebGLTexture;
  /** Seconds; drives the ant crawl. */
  time: number;
}

/** Affine transform in document space, rotation/scale about the doc center. */
export interface DocTransform {
  dx: number;
  dy: number;
  /** X-axis scale. */
  scale: number;
  /** Y-axis scale; defaults to `scale` (uniform) when omitted. */
  scaleY?: number;
  rotation: number;
}

/**
 * Unit quad (a_pos ∈ [0,1]²) → clip, applying a DocTransform about the document
 * centre (no y-flip; doc orientation). Linear part M = R(rot)·diag(scaleX,scaleY).
 */
export function docTransformMatrix(target: Size, t: DocTransform): Float32Array {
  const { width: w, height: h } = target;
  const sx = t.scale;
  const sy = t.scaleY ?? t.scale;
  const cos = Math.cos(t.rotation);
  const sin = Math.sin(t.rotation);
  const a = cos * sx;
  const b = -sin * sy;
  const e = sin * sx;
  const f = cos * sy;
  return new Float32Array([
    2 * a, 2 * e * (w / h), 0,
    2 * b * (h / w), 2 * f, 0,
    -a - b * (h / w) + (2 * t.dx) / w,
    -e * (w / h) - f + (2 * t.dy) / h,
    1,
  ]);
}

/**
 * Homography mapping the unit square corners (0,0),(1,0),(1,1),(0,1) to four
 * arbitrary destination points (Heckbert's square→quad). Returned column-major
 * for `p = M · vec3(u,v,1)`. Falls back to the affine form for a parallelogram.
 */
export function quadHomography(c: { x: number; y: number }[]): Float32Array {
  const [p0, p1, p2, p3] = c;
  const { x: x0, y: y0 } = p0, { x: x1, y: y1 } = p1, { x: x2, y: y2 } = p2, { x: x3, y: y3 } = p3;
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  let a: number, b: number, d: number, e: number, g: number, h: number;
  if (Math.abs(dx3) < 1e-9 && Math.abs(dy3) < 1e-9) {
    a = x1 - x0; b = x2 - x1; d = y1 - y0; e = y2 - y1; g = 0; h = 0;
  } else {
    const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
    g = (dx3 * dy2 - dx2 * dy3) / den;
    h = (dx1 * dy3 - dx3 * dy1) / den;
    a = x1 - x0 + g * x1; b = x3 - x0 + h * x3;
    d = y1 - y0 + g * y1; e = y3 - y0 + h * y3;
    // A projective quad only rasterizes as a quad while w > 0 across it. The
    // shader feeds w = p.z = g·u + h·v + 1, which is affine in (u,v), so its
    // extrema over the unit square ARE the four corners — this test is exact,
    // not a heuristic. Let w touch or cross zero and the quad wraps through
    // infinity: the GPU rasterizes far outside the intended shape and smears the
    // source across the whole target. That is easy to hit in mesh warp, where a
    // wide, shallow content bbox subdivides into sliver cells whose near-parallel
    // edges make `den` tiny and blow g/h up past 1. Degrade those cells to the
    // affine (parallelogram) map: over one cell of a WARP_GRID subdivision the
    // difference is sub-pixel, and it is unconditionally well behaved — whereas
    // the projective map here is not merely imprecise but wrong.
    if (Math.min(1, g + 1, h + 1, g + h + 1) <= 1e-3) {
      a = x1 - x0; b = x3 - x0; d = y1 - y0; e = y3 - y0; g = 0; h = 0;
    }
  }
  return new Float32Array([a, d, g, b, e, h, x0, y0, 1]);
}

export class Compositor {
  /** The drawing's pigment model (1 or 2) for the Pigment Glaze blend. */
  pigmentModel = 1;
  /** The drawing's Add model (color/add-model.ts); only matters in a float doc. */
  addModel: AddModel = 1;
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly distortProgram: WebGLProgram;
  private readonly uDistortMatrix: WebGLUniformLocation | null;
  private readonly uDistortUvRect: WebGLUniformLocation | null;
  private readonly uDistortOpacity: WebGLUniformLocation | null;
  private readonly uDistortMaskMode: WebGLUniformLocation | null;
  private readonly uDistortGray: WebGLUniformLocation | null;
  private readonly uDistortOetf: WebGLUniformLocation | null;
  private readonly antsProgram: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly gradientProgram: WebGLProgram;
  private readonly blendProgram: WebGLProgram;
  private readonly uBlendRegion: WebGLUniformLocation | null;
  private readonly uBlendMatrix: WebGLUniformLocation | null;
  private readonly uBlendOpacity: WebGLUniformLocation | null;
  private readonly uBlendMode: WebGLUniformLocation | null;
  private readonly uBlendLinear: WebGLUniformLocation | null;
  private readonly uBlendAlphaLock: WebGLUniformLocation | null;
  private readonly uBlendDither: WebGLUniformLocation | null;
  private readonly uBlendDitherSeed: WebGLUniformLocation | null;
  private readonly uMatrix: WebGLUniformLocation | null;
  private readonly uOpacity: WebGLUniformLocation | null;
  private readonly uStageUV: WebGLUniformLocation | null;
  private readonly uDocUv: WebGLUniformLocation | null;
  private readonly uSelMask: WebGLUniformLocation | null;
  private readonly uMaskMode: WebGLUniformLocation | null;
  private readonly uGrayscale: WebGLUniformLocation | null;
  private readonly uGhost: WebGLUniformLocation | null;
  private readonly uOetf: WebGLUniformLocation | null;
  private readonly uRelief: WebGLUniformLocation | null;
  private readonly uHeightTexel: WebGLUniformLocation | null;
  /** Per-layer impasto height lookup (null = no relief anywhere). Relief is
   *  shaded into each owning layer's own premultiplied pixels while
   *  compositing, so it can never light content on the layers below — and
   *  undo/erase/hide of the paint hides the relief with it (alpha gates it). */
  heights: ((layerId: string) => { texture: WebGLTexture; width: number; height: number } | null) | null = null;
  /**
   * A panel group's clip mask, by group id — derived from its outline, never
   * stored. Set by `PaintEngine` exactly the way `heights` is; null when the
   * group is not a panel, which reads as "do not clip".
   */
  panels: ((groupId: string) => WebGLTexture | null) | null = null;
  /** Document print resolution, for DPI-relative adjustments (screentone LPI). */
  adjustDpi = ENGINE_DEFAULT_DPI;
  /**
   * Screen px per doc px, for screentone moiré relief in the PREVIEW. A dot
   * grid finer than the screen can resolve aliases into plaid, so on screen the
   * dots fade toward flat grey as you zoom out — what Clip Studio does. Each
   * tone decides for itself, since each carries its own LPI.
   *
   * **0 means "real output" and disables flattening entirely.** It defaults to
   * 0 and only the screen-render path raises it, so export, flatten-to-pixels
   * and thumbnails get true dots by construction rather than by remembering to
   * reset it. A test pins that this is assigned in exactly one place.
   */
  toneViewScale = 0;
  /** Lazy doc-sized scratch the relief-shaded layer resolves into. */
  private reliefTexture: WebGLTexture | null = null;
  private reliefFramebuffer: WebGLFramebuffer | null = null;
  private readonly uGamut: WebGLUniformLocation | null;
  /** When true, the final present re-encodes sRGB→Display-P3 (P3 document on a
   *  P3-tagged canvas). Set by the engine; sRGB docs leave it false (no-op). */
  displayP3 = false;
  /** Stage (pasteboard) clear colour; themed by the UI (dark default). */
  stageColor: [number, number, number] = STAGE_COLOR_DARK;
  /**
   * Present-only Animation Assist override (docs/animation-spec.md): applied
   * at the TOP level only — a node renders when it is the solo (current)
   * frame, an always-on background/foreground role, or an onion ghost.
   * Never mutates layer state; null = normal compositing.
   */
  animPreview: {
    solo: Set<string>;
    always: Set<string>;
    ghosts: Map<
      string,
      {
        opacity: number;
        tint: [number, number, number] | null;
        /** Out-of-pegs display offset (doc px / radians); null = in place. */
        peg: { dx: number; dy: number; rot: number; scale: number } | null;
        /** Tracks: the sheet this ghost shows (the key is then the TRACK id). */
        sheet?: string;
      }
    >;
    /** Ghosts over the current frame (Callipeg's onion "front") vs under it. */
    ghostsInFront: boolean;
    /** Exposure sheet: the one child each TRACK group shows at this column
     *  (docs/animation-tracks-spec.md). Absent group ⇒ composite it whole. */
    sheets: Map<string, string>;
    /** Keyframed motion (A1, engine/anim/motion.ts): how each node, at any
     *  depth, is moved within its parent at this moment. Absent ⇒ in place. */
    motion?: Map<string, MotionAt>;
  } | null = null;
  /** Document-sized scratches for moved nodes: one for a picture just moved,
   *  then one per moved node inside a moved node, for its picture as drawn.
   *  Allocated while something moves. */
  private motionScratch: Array<{ tex: WebGLTexture; fbo: WebGLFramebuffer }> = [];
  /** How many moved nodes are being drawn inside each other. */
  private motionDepth = 0;
  /** The node being drawn as it stands, before its move is applied. */
  private motionSource: string | null = null;
  /** Current animation pass (set by compositeDoc): which top-level nodes may
   *  draw, and the ghost styles for the onion pass. */
  private animPass: {
    allow: Set<string>;
    ghosts: NonNullable<Compositor['animPreview']>['ghosts'] | null;
    sheets?: Map<string, string>;
  } | null = null;
  /** When true, the final stage→screen blit is desaturated (value-check view).
   *  Non-destructive: only the present is affected, never the layer pixels. */
  grayscale = false;
  /** When true, the final blit runs the CMYK soft-proof (print preview) —
   *  separate into inks, print on the modelled coated press. Non-destructive. */
  softProof = false;

  /** Load / clear the press proof LUT (RGBA bytes, grid³×4, r fastest: rgb =
   *  printed colour, a = gamut ΔE×8). No LUT ⇒ no soft-proof (the present
   *  falls through unchanged rather than showing a black canvas). */
  setProofLut(data: Uint8Array | null, grid: number): void {
    const gl = this.gl;
    if (this.proofLutTex) {
      gl.deleteTexture(this.proofLutTex);
      this.proofLutTex = null;
    }
    if (!data) return;
    this.proofGrid = grid;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D, tex);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, grid, grid, grid, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_3D, null);
    this.proofLutTex = tex;
  }
  /**
   * Soft-proof display options. `lo`/`hi` are the linear-light black/white the
   * absolute print is normalised against — the press's own ink black and paper
   * white by default, 0/1 when the artist asks to *simulate* them. `gamutWarn`
   * is the LUT-encoded ΔE (ΔE × `DELTA_E_SCALE`) above which a colour is
   * flagged unprintable; 0 = no warning.
   */
  setProofOptions(lo: [number, number, number], hi: [number, number, number], gamutWarn: number): void {
    this.proofLo = lo;
    this.proofHi = hi;
    this.proofGamutWarn = gamutWarn;
  }
  private proofLo: [number, number, number] = [0, 0, 0];
  private proofHi: [number, number, number] = [1, 1, 1];
  private proofGamutWarn = 0;
  private proofGrid = 33;
  private readonly uProof: WebGLUniformLocation | null;
  private readonly uMetallic: WebGLUniformLocation | null;
  private readonly uLutGrid: WebGLUniformLocation | null;
  private readonly uProofLo: WebGLUniformLocation | null;
  private readonly uProofHi: WebGLUniformLocation | null;
  private readonly uGamutWarn: WebGLUniformLocation | null;
  private proofLutTex: WebGLTexture | null = null;
  /** Document paper for the *visible* tooth (v0.152.0) — null = smooth, no pass.
   *  Separate from the wet sim's copy: that one shapes how paint behaves, this
   *  one shapes how the canvas looks. Both come from the same grain tile. */
  private paperTex: WebGLTexture | null = null;
  private paperTexel = 1;
  private paperAmt = 0;
  private uPaperVis: WebGLUniformLocation | null = null;
  private uPaperTexel: WebGLUniformLocation | null = null;
  private uPaperAmt: WebGLUniformLocation | null = null;
  private uPaperDoc: WebGLUniformLocation | null = null;
  private uPaperLinear: WebGLUniformLocation | null = null;
  private uPaperLookOn: WebGLUniformLocation | null = null;
  private uPaperLook: WebGLUniformLocation | null = null;
  private uPaperMottle: WebGLUniformLocation | null = null;
  private uPaperFleck: WebGLUniformLocation | null = null;
  /** The paper's sheet look (v0.198.2): RG8 texture + how it applies. */
  private paperLook: { tex: WebGLTexture; mottle: number; fleck: [number, number, number] } | null = null;
  private paperLookTextures = new Map<string, WebGLTexture>();

  /**
   * Set the document paper's visible tooth. `texel` is 1/(tile px × scale) and
   * `strength` the paper's own 0..1, scaled down here — the wet sim wants the
   * full value for its physics, but at full strength the *visible* tooth reads
   * as noise over the artwork rather than paper under it.
   */
  /**
   * The paper's sheet look (mottle + flecks), or null for none. The tile is
   * uploaded once per id (RG8, REPEAT, mipmapped like the physical papers).
   */
  setPaperLook(
    look: { id: string; tile: { size: number; data: Uint8Array }; mottle: number; fleck: [number, number, number] } | null,
  ): void {
    if (!look) {
      this.paperLook = null;
      return;
    }
    const gl = this.gl;
    let tex = this.paperLookTextures.get(look.id);
    if (!tex) {
      const t = gl.createTexture();
      if (!t) return;
      tex = t;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, look.tile.size, look.tile.size, 0, gl.RG, gl.UNSIGNED_BYTE, look.tile.data);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      gl.bindTexture(gl.TEXTURE_2D, null);
      this.paperLookTextures.set(look.id, tex);
    }
    this.paperLook = { tex, mottle: look.mottle, fleck: look.fleck };
  }

  /** Bind the sheet look for a paper pass (unit 8), or switch it off. */
  private bindPaperLook(on: boolean): void {
    const gl = this.gl;
    const look = on ? this.paperLook : null;
    gl.uniform1f(this.uPaperLookOn, look ? 1 : 0);
    if (!look) return;
    gl.uniform1f(this.uPaperMottle, look.mottle);
    gl.uniform3f(this.uPaperFleck, look.fleck[0], look.fleck[1], look.fleck[2]);
    gl.activeTexture(gl.TEXTURE8);
    gl.bindTexture(gl.TEXTURE_2D, look.tex);
    gl.activeTexture(gl.TEXTURE0);
  }

  setPaper(tex: WebGLTexture | null, texel: number, strength: number): void {
    this.paperTex = tex;
    this.paperTexel = texel;
    this.paperAmt = tex ? Math.max(0, Math.min(1, strength)) * VISIBLE_PAPER_SCALE : 0;
  }
  private readonly uLightRot: WebGLUniformLocation | null;
  private readonly uMetalDoc: WebGLUniformLocation | null;
  /** Canvas rotation at the current render (metallic glints shimmer with it). */
  private viewRotation = 0;
  /** 1×1 zero height — lets flat metallic layers run the relief pass. */
  private blackHeight: WebGLTexture | null = null;
  /** Set by the engine so adjustment layers can run a filter pass at composite
   *  time over the stack below them. Null ⇒ adjustment layers no-op. */
  adjust: AdjustmentRenderer | null = null;
  private readonly uAntsMatrix: WebGLUniformLocation | null;
  private readonly uAntsTexel: WebGLUniformLocation | null;
  private readonly uAntsTime: WebGLUniformLocation | null;
  private readonly uGradMatrix: WebGLUniformLocation | null;
  private readonly uGradA: WebGLUniformLocation | null;
  private readonly uGradB: WebGLUniformLocation | null;
  private readonly uGradShape: WebGLUniformLocation | null;
  private readonly uGradLut: WebGLUniformLocation | null;
  /** The Gradient tool's ramp (LUT_SIZE×1 RGBA32F), created on first use. */
  private gradientLut: WebGLTexture | null = null;
  private readonly uGradDocSize: WebGLUniformLocation | null;
  private readonly uGradUseMask: WebGLUniformLocation | null;
  private readonly checkerProgram: WebGLProgram;
  private readonly uCheckerMatrix: WebGLUniformLocation | null;
  private readonly uCheckerSquare: WebGLUniformLocation | null;
  private readonly srgbDecodeProgram: WebGLProgram;
  private readonly uSrgbDecodeMatrix: WebGLUniformLocation | null;
  private readonly uSrgbDecodeOrigin: WebGLUniformLocation | null;
  /** Reused sRGB scratch for region uploads on float docs (grows only). */
  private regionScratch: { tex: WebGLTexture; w: number; h: number } | null = null;
  private readonly maskMulProgram: WebGLProgram;
  private readonly clipAdjustProgram: WebGLProgram;
  private readonly uMaskMulMatrix: WebGLUniformLocation | null;
  private readonly uMaskMulDensity: WebGLUniformLocation | null;
  private uBlendIf: WebGLUniformLocation | null = null;
  private uBifSrc: WebGLUniformLocation | null = null;
  private uBifDst: WebGLUniformLocation | null = null;
  private knockoutProgram: WebGLProgram | null = null;
  private uKnockoutMatrix: WebGLUniformLocation | null = null;
  private uKnockoutHasBg: WebGLUniformLocation | null = null;
  private uKnockoutOpacity: WebGLUniformLocation | null = null;

  /** Per nesting depth, what a knockout layer at that depth reveals: null =
   *  transparent (the hole shows what is under the group), else a texture. */
  private knockoutStack: (WebGLTexture | null)[] = [null];
  /** Each layer's rasterized vector mask (R8), keyed by paths + render size. */
  private vectorMaskCache = new Map<string, { texture: WebGLTexture; key: string }>();
  /** Vector masks rasterized for the current region stage, at screen
   *  resolution (v0.241.3): one stage-sized R8 texture per layer. */
  private vectorMaskStageCache = new Map<string, { texture: WebGLTexture; key: string; w: number; h: number }>();
  /**
   * Set by the engine each frame: the view has been still long enough to
   * rasterize view-sized things (REGION_SETTLE_MS). While it moves, a vector
   * mask on a region stage is read from its document-resolution raster.
   */
  regionSettled = true;
  /** A feathered copy of each mask that has a feather (PSD parity 3e). */
  private maskLookCache = new Map<string, { texture: WebGLTexture; framebuffer: WebGLFramebuffer; width: number; height: number; key: string; epoch: number }>();



  /**
   * Working targets beyond the stage, each allocated on first use and freed
   * after a quiet period (`releaseIdle`, renderer/lazy-target.ts). A plain
   * stack uses none of them; until v0.215.4 all six were allocated from the
   * first frame (6 × 63 MB at 3840×2160 16-bit float).
   *  family: clip families and groups · backdrop + content: shader blend
   *  modes, alpha lock, styles · maskScratch: masks · knockoutBg: knockout ·
   *  maskPreview: painting a mask.
   */
  private readonly scratch: Record<'family' | 'backdrop' | 'content' | 'maskScratch' | 'knockoutBg' | 'maskPreview' | 'work', LazyTarget>;
  /** Draws tiled layers (layer-surface.ts) without making them dense. */
  private readonly tiles: TileMaterializer;
  private get familyTexture(): WebGLTexture | null { return this.scratch.family.get()?.texture ?? null; }
  private get familyFramebuffer(): WebGLFramebuffer | null { return this.scratch.family.get()?.framebuffer ?? null; }
  private get backdropTexture(): WebGLTexture | null { return this.scratch.backdrop.get()?.texture ?? null; }
  private get backdropFramebuffer(): WebGLFramebuffer | null { return this.scratch.backdrop.get()?.framebuffer ?? null; }
  private get contentTexture(): WebGLTexture | null { return this.scratch.content.get()?.texture ?? null; }
  private get contentFramebuffer(): WebGLFramebuffer | null { return this.scratch.content.get()?.framebuffer ?? null; }
  private get maskScratchTexture(): WebGLTexture | null { return this.scratch.maskScratch.get()?.texture ?? null; }
  private get maskScratchFramebuffer(): WebGLFramebuffer | null { return this.scratch.maskScratch.get()?.framebuffer ?? null; }
  private get knockoutBgTexture(): WebGLTexture | null { return this.scratch.knockoutBg.get()?.texture ?? null; }
  private get knockoutBgFramebuffer(): WebGLFramebuffer | null { return this.scratch.knockoutBg.get()?.framebuffer ?? null; }
  private get maskPreviewTexture(): WebGLTexture | null { return this.scratch.maskPreview.get()?.texture ?? null; }
  private get maskPreviewFramebuffer(): WebGLFramebuffer | null { return this.scratch.maskPreview.get()?.framebuffer ?? null; }
  /**
   * The live stroke merged into its layer at DOCUMENT resolution, for a
   * zoomed-out stage (mergeLiveStroke). Document-sized, so it sits outside
   * `scratch` (those follow the stage size).
   */
  private readonly strokeMerge: LazyTarget;
  /** Which stroke and layer `strokeMerge` holds, and since when it is whole. */
  private mergeOf: { key: object; layerId: string; texture: WebGLTexture } | null = null;
  /** During one render: the layer whose pixels come from `strokeMerge`, with
   *  the live stroke already in them (so it is not drawn over them again). */
  private mergedLayerId: string | null = null;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    const at = () => this.scratchSize;
    this.scratch = {
      family: new LazyTarget(gl, at), backdrop: new LazyTarget(gl, at), content: new LazyTarget(gl, at),
      maskScratch: new LazyTarget(gl, at), knockoutBg: new LazyTarget(gl, at), maskPreview: new LazyTarget(gl, at),
      // A partial frame over neighbour-reading passes composites a grown box
      // here, then copies only the exact inner box to the stage (v0.215.9).
      work: new LazyTarget(gl, at),
    };
    this.tiles = new TileMaterializer(gl, () => this.docPx);
    this.strokeMerge = new LazyTarget(gl, () => this.docPx);
    this.program = createProgram(gl, VERTEX_SRC, FRAGMENT_SRC, { a_pos: 0 });
    this.distortProgram = createProgram(gl, DISTORT_VERTEX_SRC, FRAGMENT_SRC, { a_pos: 0 });
    this.uDistortMatrix = gl.getUniformLocation(this.distortProgram, 'u_matrix');
    this.uDistortUvRect = gl.getUniformLocation(this.distortProgram, 'u_uvRect');
    this.uDistortOpacity = gl.getUniformLocation(this.distortProgram, 'u_opacity');
    this.uDistortMaskMode = gl.getUniformLocation(this.distortProgram, 'u_maskMode');
    this.uDistortGray = gl.getUniformLocation(this.distortProgram, 'u_grayscale');
    // It shares the main fragment shader: its doc-uv map starts as identity.
    gl.useProgram(this.distortProgram);
    gl.uniform4f(gl.getUniformLocation(this.distortProgram, 'u_docUv'), 0, 0, 1, 1);
    this.uDistortOetf = gl.getUniformLocation(this.distortProgram, 'u_oetf');
    gl.useProgram(this.distortProgram);
    // EVERY sampler in FRAGMENT_SRC needs its unit here, not just the two this
    // program actually reads. Samplers left unassigned default to unit 0, and
    // `u_proofLut` is a sampler3D — a sampler3D and a sampler2D (`u_tex`) sharing
    // unit 0 is "two textures of different types use the same sampler location",
    // which WebGL rejects with INVALID_OPERATION and drops the draw. That was the
    // v0.164.1 bug: Distort and Warp previews rendered nothing, so the artwork
    // vanished the moment you entered either mode. Keep these units in step with
    // the main program's below.
    gl.uniform1i(gl.getUniformLocation(this.distortProgram, 'u_tex'), 0);
    gl.uniform1i(gl.getUniformLocation(this.distortProgram, 'u_selMask'), 1);
    gl.uniform1i(gl.getUniformLocation(this.distortProgram, 'u_paperTex'), 5);
    gl.uniform1i(gl.getUniformLocation(this.distortProgram, 'u_height'), 6);
    gl.uniform1i(gl.getUniformLocation(this.distortProgram, 'u_proofLut'), 7);
    this.uMatrix = gl.getUniformLocation(this.program, 'u_matrix');
    this.uOpacity = gl.getUniformLocation(this.program, 'u_opacity');
    this.uStageUV = gl.getUniformLocation(this.program, 'u_stageUV');
    this.uDocUv = gl.getUniformLocation(this.program, 'u_docUv');
    gl.useProgram(this.program);
    gl.uniform4f(this.uDocUv, 0, 0, 1, 1); // identity (GL starts uniforms at 0)
    this.uSelMask = gl.getUniformLocation(this.program, 'u_selMask');
    this.uMaskMode = gl.getUniformLocation(this.program, 'u_maskMode');
    this.uGrayscale = gl.getUniformLocation(this.program, 'u_grayscale');
    this.uGhost = gl.getUniformLocation(this.program, 'u_ghost');
    this.uProof = gl.getUniformLocation(this.program, 'u_proof');
    this.uOetf = gl.getUniformLocation(this.program, 'u_oetf');
    this.uRelief = gl.getUniformLocation(this.program, 'u_relief');
    this.uHeightTexel = gl.getUniformLocation(this.program, 'u_heightTexel');
    this.uGamut = gl.getUniformLocation(this.program, 'u_gamut');
    this.uMetallic = gl.getUniformLocation(this.program, 'u_metallic');
    this.uLutGrid = gl.getUniformLocation(this.program, 'u_lutGrid');
    this.uProofLo = gl.getUniformLocation(this.program, 'u_proofLo');
    this.uProofHi = gl.getUniformLocation(this.program, 'u_proofHi');
    this.uGamutWarn = gl.getUniformLocation(this.program, 'u_gamutWarn');
    this.uLightRot = gl.getUniformLocation(this.program, 'u_lightRot');
    this.uMetalDoc = gl.getUniformLocation(this.program, 'u_metalDoc');
    gl.useProgram(this.program);
    gl.uniform1f(this.uMaskMode, 0);
    gl.uniform1f(this.uGrayscale, 0);
    gl.uniform4f(this.uGhost, 0, 0, 0, 0);
    gl.uniform1f(this.uProof, 0);
    gl.uniform1f(this.uOetf, 0);
    gl.uniform1f(this.uGamut, 0);
    gl.uniform1f(this.uRelief, 0);
    gl.uniform1f(this.uMetallic, 0);
    gl.uniform2f(this.uLightRot, 1, 0);
    gl.uniform1f(this.uLutGrid, 33);
    gl.uniform3f(this.uProofLo, 0, 0, 0);
    gl.uniform3f(this.uProofHi, 1, 1, 1);
    gl.uniform1f(this.uGamutWarn, 0);
    gl.uniform1i(gl.getUniformLocation(this.program, 'u_proofLut'), 7); // 3D LUT on unit 7
    this.blackHeight = createTexture(gl, 1, 1);
    gl.uniform1i(gl.getUniformLocation(this.program, 'u_height'), 6); // height lives on unit 6
    gl.uniform1i(gl.getUniformLocation(this.program, 'u_paperTex'), 5); // paper grain on unit 5
    this.uPaperVis = gl.getUniformLocation(this.program, 'u_paperVis');
    this.uPaperTexel = gl.getUniformLocation(this.program, 'u_paperTexel');
    this.uPaperAmt = gl.getUniformLocation(this.program, 'u_paperAmt');
    this.uPaperDoc = gl.getUniformLocation(this.program, 'u_paperDoc');
    this.uPaperLinear = gl.getUniformLocation(this.program, 'u_paperLinear');
    this.uPaperLookOn = gl.getUniformLocation(this.program, 'u_paperLookOn');
    this.uPaperLook = gl.getUniformLocation(this.program, 'u_paperLook');
    this.uPaperMottle = gl.getUniformLocation(this.program, 'u_paperMottle');
    this.uPaperFleck = gl.getUniformLocation(this.program, 'u_paperFleck');
    gl.uniform1i(this.uPaperLook, 8);
    gl.uniform1f(this.uPaperLookOn, 0);
    gl.uniform1f(this.uPaperVis, 0);
    gl.uniform1f(this.uPaperLinear, 0);
    gl.uniform1i(this.uSelMask, 1); // mask always lives on unit 1
    this.antsProgram = createProgram(gl, VERTEX_SRC, ANTS_FRAGMENT_SRC, { a_pos: 0 });
    this.uAntsMatrix = gl.getUniformLocation(this.antsProgram, 'u_matrix');
    this.uAntsTexel = gl.getUniformLocation(this.antsProgram, 'u_texel');
    this.uAntsTime = gl.getUniformLocation(this.antsProgram, 'u_time');
    this.gradientProgram = createProgram(gl, VERTEX_SRC, GRADIENT_FRAGMENT_SRC, { a_pos: 0 });
    this.uGradMatrix = gl.getUniformLocation(this.gradientProgram, 'u_matrix');
    this.uGradA = gl.getUniformLocation(this.gradientProgram, 'u_a');
    this.uGradB = gl.getUniformLocation(this.gradientProgram, 'u_b');
    this.uGradShape = gl.getUniformLocation(this.gradientProgram, 'u_shape');
    this.uGradLut = gl.getUniformLocation(this.gradientProgram, 'u_lut');
    this.uGradDocSize = gl.getUniformLocation(this.gradientProgram, 'u_docSize');
    this.uGradUseMask = gl.getUniformLocation(this.gradientProgram, 'u_useMask');

    this.checkerProgram = createProgram(gl, VERTEX_SRC, CHECKER_FRAGMENT_SRC, { a_pos: 0 });
    this.uCheckerMatrix = gl.getUniformLocation(this.checkerProgram, 'u_matrix');
    this.uCheckerSquare = gl.getUniformLocation(this.checkerProgram, 'u_square');

    this.srgbDecodeProgram = createProgram(gl, VERTEX_SRC, SRGB_DECODE_FRAGMENT_SRC, { a_pos: 0 });
    this.uSrgbDecodeMatrix = gl.getUniformLocation(this.srgbDecodeProgram, 'u_matrix');
    this.uSrgbDecodeOrigin = gl.getUniformLocation(this.srgbDecodeProgram, 'u_origin');

    this.maskMulProgram = createProgram(gl, VERTEX_SRC, MASKMUL_FRAGMENT_SRC, { a_pos: 0 });
    this.clipAdjustProgram = createProgram(gl, VERTEX_SRC, CLIP_ADJUST_FRAGMENT_SRC, { a_pos: 0 });
    gl.useProgram(this.clipAdjustProgram);
    gl.uniform1i(gl.getUniformLocation(this.clipAdjustProgram, 'u_base'), 0);
    gl.uniform1i(gl.getUniformLocation(this.clipAdjustProgram, 'u_adj'), 6);
    gl.uniform1i(gl.getUniformLocation(this.clipAdjustProgram, 'u_mask'), 7);
    gl.uniform1i(gl.getUniformLocation(this.clipAdjustProgram, 'u_vmask'), 3);
    this.uMaskMulMatrix = gl.getUniformLocation(this.maskMulProgram, 'u_matrix');
    this.uMaskMulDensity = gl.getUniformLocation(this.maskMulProgram, 'u_density');
    gl.useProgram(this.maskMulProgram);
    gl.uniform1f(this.uMaskMulDensity, 1);
    gl.uniform1i(gl.getUniformLocation(this.maskMulProgram, 'u_src'), 0); // unit 0
    gl.uniform1i(gl.getUniformLocation(this.maskMulProgram, 'u_mask'), 5); // unit 5 (≠ selection unit 1)
    gl.uniform1i(gl.getUniformLocation(this.maskMulProgram, 'u_vmask'), 4); // unit 4: the vector mask

    this.knockoutProgram = createProgram(gl, VERTEX_SRC, KNOCKOUT_FRAGMENT_SRC, { a_pos: 0 });
    this.uKnockoutMatrix = gl.getUniformLocation(this.knockoutProgram, 'u_matrix');
    this.uKnockoutHasBg = gl.getUniformLocation(this.knockoutProgram, 'u_hasBg');
    this.uKnockoutOpacity = gl.getUniformLocation(this.knockoutProgram, 'u_opacity');
    gl.useProgram(this.knockoutProgram);
    gl.uniform1i(gl.getUniformLocation(this.knockoutProgram, 'u_cov'), 0);
    gl.uniform1i(gl.getUniformLocation(this.knockoutProgram, 'u_cur'), 1);
    gl.uniform1i(gl.getUniformLocation(this.knockoutProgram, 'u_bg'), 2);

    this.blendProgram = createProgram(gl, VERTEX_SRC, BLEND_FRAGMENT_SRC, { a_pos: 0 });
    this.uBlendMatrix = gl.getUniformLocation(this.blendProgram, 'u_matrix');
    this.uBlendRegion = gl.getUniformLocation(this.blendProgram, 'u_region');
    this.uBlendOpacity = gl.getUniformLocation(this.blendProgram, 'u_opacity');
    this.uBlendMode = gl.getUniformLocation(this.blendProgram, 'u_mode');
    this.uBlendLinear = gl.getUniformLocation(this.blendProgram, 'u_linear');
    this.uBlendAlphaLock = gl.getUniformLocation(this.blendProgram, 'u_alphaLock');
    this.uBlendDither = gl.getUniformLocation(this.blendProgram, 'u_dither');
    this.uBlendDitherSeed = gl.getUniformLocation(this.blendProgram, 'u_ditherSeed');
    this.uBlendIf = gl.getUniformLocation(this.blendProgram, 'u_blendIf');
    this.uBifSrc = gl.getUniformLocation(this.blendProgram, 'u_bifSrc');
    this.uBifDst = gl.getUniformLocation(this.blendProgram, 'u_bifDst');
    gl.useProgram(this.blendProgram);
    gl.uniform1f(this.uBlendLinear, 0);
    gl.uniform1f(this.uBlendAlphaLock, 0);
    gl.uniform1f(this.uBlendDither, 0);
    gl.uniform1i(gl.getUniformLocation(this.blendProgram, 'u_src'), 0);
    gl.uniform1i(gl.getUniformLocation(this.blendProgram, 'u_backdrop'), 1);

    const vao = gl.createVertexArray();
    if (!vao) throw new Error('gl.createVertexArray returned null');
    this.vao = vao;
    const buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    // Unit quad as a triangle strip.
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(this.program, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  /** Render the document to the default framebuffer. viewSize is in CSS px. */
  render(
    doc: PaintDocument,
    viewport: ViewportState,
    viewSize: Size,
    stroke?: ActiveStrokeState,
    selection?: SelectionOverlay,
    superSample = 1,
    /** Nothing changed since the last render but the ants: present the stage
     *  composited then instead of compositing every layer again. Ignored when
     *  that stage is gone (see stageReusable). */
    reuseStage = false,
    /** What changed this frame and what is on screen (partial-composite.ts):
     *  the stage is then composited only where it must be. Absent: all of it. */
    frame: StageFrame | null = null,
    /** A region stage (v0.229.0): composite only this doc rect, at `scale`
     *  stage px per doc px, instead of the whole document at `superSample`. */
    region: RegionStage | null = null,
  ): void {
    const gl = this.gl;
    const reuse = !region && reuseStage && this.stageReusable(doc, superSample);
    this.currentSS = region ? 1 : superSample;
    this.docPx = { width: doc.width, height: doc.height };
    this.tiles.releaseAll();
    partialComposite.factor = superSample;
    this.viewRotation = viewport.rotation;
    // Supersample: composite into a stage `ss`× the document so text layers
    // (which carry an `ss`× display texture) stay crisp when zoomed in. Paint
    // layers just upscale into it (same as before). Geometry is in doc/unit-quad
    // space, so only the stage/scratch *resolution* changes — matrices don't.
    // Below 1 the same machinery is a level of detail for a zoomed-out view
    // (partial-composite.ts lodFactor): layers minify into a smaller stage.
    const renderDoc = region
      ? { ...doc, ...regionStageSize(region) }
      : superSample !== 1 ? { ...doc, ...stageSize(doc, superSample) } : doc;
    this.ensureScratches(renderDoc);
    // The region's exact doc extent: whole stage pixels at `scale`.
    const regionDoc = region
      ? { x: region.x, y: region.y, width: renderDoc.width / region.scale, height: renderDoc.height / region.scale }
      : null;
    if (regionDoc) {
      this.docMatrix = new Float32Array([
        (2 * doc.width) / regionDoc.width, 0, 0,
        0, (2 * doc.height) / regionDoc.height, 0,
        (-2 * regionDoc.x) / regionDoc.width - 1, (-2 * regionDoc.y) / regionDoc.height - 1, 1,
      ]);
      this.regionStageSize = { width: renderDoc.width, height: renderDoc.height };
      this.regionKey = regionKeyOf(region!);
    }
    this.regionView = region ? { x: region.x, y: region.y, scale: region.scale } : null;
    this.regionDocSize = { width: doc.width, height: doc.height };
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);

    // Composite the whole document (incl. the live stroke) into the "stage" in
    // document space — advanced blend modes need the backdrop in a shader, which
    // only works when layer and backdrop are pixel-aligned. The stage is then
    // drawn to screen through the viewport transform.
    this.mergedLayerId = null;
    if (!reuse && !region && superSample < 1 && stroke) this.mergeLiveStroke(doc, stroke, frame);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);
    if (!reuse && regionDoc) {
      // Region stage: composite the visible rect whole, every frame (no
      // partial plan, no layer cache — both assume a whole-document stage).
      const stageTarget = { fbo: this.stageFramebuffer, matrix: this.docMatrix };
      this.regionComposite = true;
      this.regionStrokeLayer = stroke?.layerId ?? null;
      this.tileRegion = {
        x: Math.max(0, Math.floor(regionDoc.x) - 2),
        y: Math.max(0, Math.floor(regionDoc.y) - 2),
        width: Math.min(doc.width, Math.ceil(regionDoc.x + regionDoc.width) + 2) - Math.max(0, Math.floor(regionDoc.x) - 2),
        height: Math.min(doc.height, Math.ceil(regionDoc.y + regionDoc.height) + 2) - Math.max(0, Math.floor(regionDoc.y) - 2),
      };
      try {
        this.bindTarget(stageTarget, renderDoc);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        this.compositeDoc(stageTarget, renderDoc, stroke, false);
      } finally {
        this.regionComposite = false;
        this.regionStrokeLayer = null;
        this.tileRegion = null;
        this.docMatrix = DOC_SPACE_MATRIX;
        gl.useProgram(this.program);
        gl.uniform3f(this.uStageUV, 0, 1, 1);
      }
      partialComposite.full++;
      partialComposite.lastPlan = 'region';
      this.stageValid = null;
      this.stageKey = `region:${this.regionKey}`;
      this.stageSig = null;
    } else if (!reuse) {
      const stageTarget = { fbo: this.stageFramebuffer, matrix: this.docMatrix };
      const plan = this.planStageFor(doc, renderDoc, stroke, frame, superSample);
      const box = plan.kind === 'box' ? plan.box : null;
      // Neighbour-reading passes (a blur layer, styles): composite the box
      // grown by their reach into the work target; only the inner box, whose
      // every input was inside the grown one, is exact and reaches the stage.
      const work = plan.kind === 'box' && plan.work ? this.scratch.work.get() : null;
      const workBox = plan.kind === 'box' ? plan.work : undefined;
      const drawTarget = work && workBox ? { fbo: work.framebuffer, matrix: this.docMatrix } : stageTarget;
      const scissorBox = work && workBox ? workBox : box;
      if (plan.kind === 'reuse') {
        partialComposite.reused++;
      } else {
        if (box && scissorBox) {
          // Every pass below — draws, clears, blits — stays inside the box; the
          // stage outside it keeps the last frame's (still correct) picture.
          gl.enable(gl.SCISSOR_TEST);
          gl.scissor(scissorBox.x, scissorBox.y, scissorBox.width, scissorBox.height);
          this.partialBox = scissorBox;
          this.partialFrame = true;
          this.partialAborted = false;
          // Tiled layers then need only the tiles under the box.
          this.tileRegion = docRegionOf(scissorBox, superSample, doc);
        }
        try {
          this.bindTarget(drawTarget, renderDoc);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          this.compositeDoc(drawTarget, renderDoc, stroke, true);
        } finally {
          if (box) gl.disable(gl.SCISSOR_TEST);
          this.partialBox = null;
          this.partialFrame = false;
          this.tileRegion = null;
        }
        if (box && work && !this.partialAborted) {
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, work.framebuffer);
          gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.stageFramebuffer);
          gl.blitFramebuffer(box.x, box.y, box.x + box.width, box.y + box.height, box.x, box.y, box.x + box.width, box.y + box.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        }
        if (box && this.partialAborted) {
          // A layer cache needed rebuilding: that is a whole-document job.
          this.bindTarget(stageTarget, renderDoc);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          this.compositeDoc(stageTarget, renderDoc, stroke, true);
        }
        if (box && !this.partialAborted) {
          partialComposite.partial++;
          if (plan.kind === 'box' && plan.valid) this.stageValid = plan.valid;
        } else {
          partialComposite.full++;
          this.stageValid = { x: 0, y: 0, width: doc.width, height: doc.height };
        }
        this.stageKey = `${renderDoc.width}x${renderDoc.height}`;
        this.stageSig = this.stageSignature(doc, renderDoc, stroke);
      }
    }
    this.mergedLayerId = null;

    // Draw the stage onto the screen over the stage-colour background.
    gl.useProgram(this.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(this.stageColor[0], this.stageColor[1], this.stageColor[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const matrix = unitQuadToClipMatrix(viewport, viewSize, doc);
    // Transparency checkerboard inside the document quad, then the artwork over
    // it (premultiplied source-over) — transparent pixels reveal the checker.
    const dpr = gl.drawingBufferWidth / Math.max(1, viewSize.width);
    this.drawChecker(matrix, 10 * dpr);
    gl.useProgram(this.program);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // Desaturate only the final present of the artwork (not the checker/layers).
    if (this.grayscale) gl.uniform1f(this.uGrayscale, 1);
    // CMYK soft-proof and the gamut warning: both final-present-only (exports
    // and layer pixels stay RGB) and both read the press LUT, so they share one
    // setup. No LUT yet (it bakes on idle after mount) ⇒ present normally.
    const warn = this.proofGamutWarn > 0 && this.proofLutTex !== null;
    const proof = this.softProof && this.proofLutTex !== null;
    if (proof || warn) {
      if (proof) gl.uniform1f(this.uProof, 1);
      if (warn) gl.uniform1f(this.uGamutWarn, this.proofGamutWarn);
      gl.uniform1f(this.uLutGrid, this.proofGrid);
      gl.uniform3f(this.uProofLo, this.proofLo[0], this.proofLo[1], this.proofLo[2]);
      gl.uniform3f(this.uProofHi, this.proofHi[0], this.proofHi[1], this.proofHi[2]);
      gl.activeTexture(gl.TEXTURE7);
      gl.bindTexture(gl.TEXTURE_3D, this.proofLutTex);
      gl.activeTexture(gl.TEXTURE0);
    }
    // Visible paper tooth: final present only, like relief and the proof — the
    // eyedropper and export read unshaded pixels (see compositeDocument).
    const paper = this.paperTex !== null && this.paperAmt > 0.001;
    if (paper) {
      gl.uniform1f(this.uPaperVis, 1);
      gl.uniform1f(this.uPaperTexel, this.paperTexel);
      gl.uniform1f(this.uPaperAmt, this.paperAmt);
      gl.uniform2f(this.uPaperDoc, doc.width, doc.height);
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, this.paperTex);
      gl.activeTexture(gl.TEXTURE0);
      this.bindPaperLook(true);
    }
    // Scene-linear doc: encode linear→sRGB only on this final blit to the screen.
    // The stage was composited in linear (correct "over"); intermediate draws
    // kept u_oetf = 0. 8-bit docs stay sRGB throughout, so u_oetf never trips.
    const oetf = isFloatColor(gl);
    if (oetf) gl.uniform1f(this.uOetf, 1);
    // P3 document on a P3-tagged canvas: re-encode sRGB→Display-P3 on this blit.
    if (this.displayP3) gl.uniform1f(this.uGamut, 1);
    // A region stage covers only its rect: place it there, and tell the
    // document-anchored looks (paper tooth…) where its uv sits in the doc.
    if (regionDoc) gl.uniform4f(this.uDocUv, regionDoc.x / doc.width, regionDoc.y / doc.height, regionDoc.width / doc.width, regionDoc.height / doc.height);
    this.drawQuad(this.stageTexture!, regionDoc ? mulMat3(matrix, regionToUnitMatrix(regionDoc, doc)) : matrix, 1);
    if (regionDoc) gl.uniform4f(this.uDocUv, 0, 0, 1, 1);
    if (paper) {
      gl.uniform1f(this.uPaperVis, 0);
      this.bindPaperLook(false);
    }
    if (this.displayP3) gl.uniform1f(this.uGamut, 0);
    if (oetf) gl.uniform1f(this.uOetf, 0);
    if (proof) gl.uniform1f(this.uProof, 0);
    if (warn) gl.uniform1f(this.uGamutWarn, 0);
    if (this.grayscale) gl.uniform1f(this.uGrayscale, 0);

    // Selection marching ants on top.
    if (selection) {
      gl.useProgram(this.antsProgram);
      gl.uniformMatrix3fv(this.uAntsMatrix, false, matrix);
      // Boundary band in doc px sized so the outline stays ~2 device px at
      // any zoom (1 doc px would go sub-pixel and faint when zoomed out).
      const dpr = gl.drawingBufferWidth / Math.max(1, viewSize.width);
      const band = Math.max(1, 2 / (viewport.scale * dpr));
      gl.uniform2f(this.uAntsTexel, band / doc.width, band / doc.height);
      gl.uniform1f(this.uAntsTime, selection.time);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, selection.texture);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  /**
   * Composite all visible layers into a document-sized framebuffer (no
   * viewport transform). Used by the eyedropper, adjustment sources and export.
   *
   * `surface` includes the *surface* lighting the artist sees on canvas —
   * impasto relief and the document paper's tooth. Image exports want it (an
   * artist reported v0.152's visible paper vanishing from PNG/JPEG, which also
   * made the unpainted paper pits the wet sim leaves read as white speckle,
   * since the tooth is a darken-only pass). Colour *sampling* — eyedropper,
   * adjustment sources, brush capture — must stay unshaded, so it defaults off.
   */
  compositeDocument(doc: PaintDocument, framebuffer: WebGLFramebuffer, surface = false): void {
    const gl = this.gl;
    this.currentSS = 1; // doc-res: never use supersampled display textures here
    this.docPx = { width: doc.width, height: doc.height };
    this.tiles.releaseAll();
    const heights = this.heights;
    if (!surface) this.heights = null;
    this.ensureScratches(doc);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);
    // The tooth multiplies the finished image once, so with paper the document
    // composites into the stage first and the tooth rides the stage→target blit
    // (per-layer shading would multiply it once per layer).
    const paper = surface && this.paperTex !== null && this.paperAmt > 0.001;
    if (paper) this.stageKey = null; // the stage becomes scratch here
    const target = { fbo: paper ? this.stageFramebuffer : framebuffer, matrix: DOC_SPACE_MATRIX };
    this.bindTarget(target, doc);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.compositeDoc(target, doc);
    if (paper) {
      gl.useProgram(this.program);
      this.bindTarget({ fbo: framebuffer, matrix: DOC_SPACE_MATRIX }, doc);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1f(this.uPaperVis, 1);
      gl.uniform1f(this.uPaperTexel, this.paperTexel);
      gl.uniform1f(this.uPaperAmt, this.paperAmt);
      gl.uniform2f(this.uPaperDoc, doc.width, doc.height);
      gl.uniform1f(this.uPaperLinear, isFloatColor(gl) ? 1 : 0);
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, this.paperTex);
      gl.activeTexture(gl.TEXTURE0);
      this.bindPaperLook(true);
      this.drawQuad(this.stageTexture!, DOC_SPACE_MATRIX, 1);
      gl.uniform1f(this.uPaperVis, 0);
      gl.uniform1f(this.uPaperLinear, 0);
      this.bindPaperLook(false);
    }
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.heights = heights;
  }

  // ── Tree compositing (groups + clipping masks) ──


  /**
   * Group scratch, ONE PER NESTING DEPTH. Groups nest (v0.179.0), so
   * `buildGroup` re-enters itself: with a single shared target the inner group
   * would clear the outer group's half-built composite, and the outer group
   * would then return the INNER group's pixels. Allocated lazily — a document
   * with no groups pays for none, a two-deep tree pays for two.
   */
  private groupScratch: Array<{ tex: WebGLTexture; fbo: WebGLFramebuffer }> = [];
  /** Nesting depth of the `buildGroup` currently running (0 = outermost). */
  private groupDepth = 0;
  /** Full-document composite ("stage") drawn to screen each frame. */
  private stageTexture: WebGLTexture | null = null;
  private stageFramebuffer: WebGLFramebuffer | null = null;
  /** Size of the picture render() last composited into the stage; null once
   *  the stage is reallocated or borrowed as scratch. */
  private stageKey: string | null = null;
  /** Everything but the live stroke's pixels that the stage was composited
   *  from (stageSignature); a partial frame needs it unchanged. */
  private stageSig: string | null = null;
  /** Doc-space area where the stage holds the current picture: the whole
   *  document after a full composite, the visible area after a box. */
  private stageValid: Rect | null = null;
  /** A partial (scissored) stage composite is running. */
  private partialFrame = false;
  /** ...and gave up because a layer cache needed rebuilding (compositeCached). */
  private partialAborted = false;
  /** The scissor box this partial frame set, so `unscissored` can put it
   *  back without asking the GPU process for it (a round trip that waits
   *  behind queued work: up to 52 ms while painting, 2026-12-12). */
  private partialBox: { x: number; y: number; width: number; height: number } | null = null;
  /** While a partial frame draws: the document pixels its passes read
   *  (the scissor box, in document pixels, plus a sampling margin). Tiled
   *  layers are materialized only there. Null: whole layers. */
  private tileRegion: TileRegion | null = null;

  /** Can render() present the last stage as-is (reuseStage)? Only the
   *  on-screen render writes a key; anything else that writes the stage
   *  clears it. Whether the picture is still CURRENT is the caller's call. */
  stageReusable(doc: Size, superSample = 1): boolean {
    const r = stageSize(doc, superSample);
    return this.stageKey === `${r.width}x${r.height}`;
  }


  private scratchSize: Size | null = null;
  /** Backdrop for a shader blend whose target is NOT at the current render
   *  resolution — i.e. stroke flatten, which is always doc-res. See
   *  `backdropFor`. Allocated on first use and only while it is needed. */
  private flatBackdropTexture: WebGLTexture | null = null;
  private flatBackdropFramebuffer: WebGLFramebuffer | null = null;
  private flatBackdropSize: Size | null = null;

  /** The doc-sized scratch for nesting `depth`, allocating it on first use. */
  private groupSlot(depth: number, doc: Size): { tex: WebGLTexture; fbo: WebGLFramebuffer } {
    while (this.groupScratch.length <= depth) {
      const tex = createTexture(this.gl, doc.width, doc.height);
      this.groupScratch.push({ tex, fbo: createFramebuffer(this.gl, tex) });
    }
    return this.groupScratch[depth];
  }

  private freeGroupScratch(): void {
    for (const s of this.groupScratch) {
      this.gl.deleteFramebuffer(s.fbo);
      this.gl.deleteTexture(s.tex);
    }
    this.groupScratch = [];
    this.groupDepth = 0;
  }

  private ensureScratches(doc: Size): void {
    if (this.scratchSize?.width === doc.width && this.scratchSize.height === doc.height) return;
    const gl = this.gl;
    const free = (t: WebGLTexture | null, f: WebGLFramebuffer | null) => {
      if (f) gl.deleteFramebuffer(f);
      if (t) gl.deleteTexture(t);
    };
    for (const t of Object.values(this.scratch)) t.release(); // reallocated on next use, at the new size
    this.freeGroupScratch();
    this.freeMotionScratch();
    free(this.stageTexture, this.stageFramebuffer);
    this.stageKey = null;
    free(this.reliefTexture, this.reliefFramebuffer);
    this.reliefTexture = null;
    this.reliefFramebuffer = null; // lazy — reallocated on first relief resolve
    const make = (): [WebGLTexture, WebGLFramebuffer] => {
      const t = createTexture(gl, doc.width, doc.height);
      return [t, createFramebuffer(gl, t)];
    };
    [this.stageTexture, this.stageFramebuffer] = make();
    this.scratchSize = { width: doc.width, height: doc.height };
  }

  /**
   * The backdrop pair a shader blend at `size` must read.
   *
   * The shared `backdrop` scratch follows the **render** resolution, which is
   * supersampled ss× at zoom > 1.25 (see `render`). Stroke flatten, though, is
   * always at **doc** resolution: blitting a doc-sized layer into an ss×
   * backdrop lands the copy in one 1/ss² corner, so sampling it across the
   * whole quad read empty texels over the rest — and since the blend shader
   * runs with GL blending off and writes the entire quad, that empty backdrop
   * was written straight into the layer. Painting one stroke through an
   * advanced brush blend mode (Color Dodge, Overlay, …) while zoomed in wiped
   * everything outside that corner to transparent (found 2026-09-03, chasing an
   * artist's Alpha-Lock + blend-mode report; the same trap swallowed the new
   * alpha-locked path). So: use the shared scratch only when it is genuinely at
   * `size`, else a dedicated doc-res buffer.
   */
  private backdropFor(size: Size): { tex: WebGLTexture | null; fbo: WebGLFramebuffer | null } {
    if (this.scratchSize?.width === size.width && this.scratchSize.height === size.height) {
      return { tex: this.backdropTexture, fbo: this.backdropFramebuffer };
    }
    const gl = this.gl;
    if (this.flatBackdropSize?.width !== size.width || this.flatBackdropSize.height !== size.height) {
      if (this.flatBackdropFramebuffer) gl.deleteFramebuffer(this.flatBackdropFramebuffer);
      if (this.flatBackdropTexture) gl.deleteTexture(this.flatBackdropTexture);
      this.flatBackdropTexture = createTexture(gl, size.width, size.height);
      this.flatBackdropFramebuffer = createFramebuffer(gl, this.flatBackdropTexture);
      this.flatBackdropSize = { width: size.width, height: size.height };
    }
    return { tex: this.flatBackdropTexture, fbo: this.flatBackdropFramebuffer };
  }

  /** Bind a composite target; null fbo = default framebuffer (screen). */
  private bindTarget(target: { fbo: WebGLFramebuffer | null; matrix: Float32Array }, doc: Size): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    if (target.fbo) gl.viewport(0, 0, doc.width, doc.height);
    else gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
  }

  /**
   * Composite a node list (bottom→top) onto a target. Groups composite their
   * children into the group scratch for their depth (recursing for a nested
   * group); a clip family (base + clipped layers above it) composites into the
   * family scratch so clipped layers only show where the base has alpha.
   */
  /** The supersample factor of the render in progress (1 = none / doc-res). */
  private currentSS = 1;

  // ── Region stage (v0.229.0) ──
  // When zoomed in on a document whose tree qualifies (regionEligible), the
  // stage holds only the visible doc rect, at screen resolution, instead of
  // the whole document at ss×: object layers then draw from textures
  // rasterized for that rect at that scale, so they are sharp at any zoom on
  // any document size. Document-sized sources (layer pixels, the stroke) need
  // no change — every doc-space draw goes through `docMatrix`, which maps
  // the document quad so that the region fills the stage. Stage-sized
  // sources (scratches, region display textures) are read at the fragment's
  // own stage pixel (`u_stageUV`).
  /** The doc-space draw matrix: DOC_SPACE_MATRIX, or the region map. */
  private docMatrix: Float32Array = DOC_SPACE_MATRIX;
  /** True while compositing into a region stage. */
  private regionComposite = false;
  /** The region stage's size (stage px). */
  private regionStageSize: Size = { width: 1, height: 1 };
  /** The layer a live stroke is on, during a region composite (styledTex). */
  private regionStrokeLayer: string | null = null;
  /** The region stage's place in the document (doc px of stage px 0,0; scale). */
  private regionView: { x: number; y: number; scale: number } | null = null;
  private regionDocSize: Size = { width: 1, height: 1 };

  /** Context for the adjustment renderer: the screentone's DPI and zoom, and
   *  on a region stage where it sits in the document. */
  private adjustCtx(): AdjustCtx {
    const ctx: AdjustCtx = { dpi: this.adjustDpi, viewScale: this.toneViewScale };
    if (this.regionComposite && this.regionView) {
      ctx.view = this.regionView;
      ctx.docSize = this.regionDocSize;
    }
    return ctx;
  }

  /**
   * How far past the view (doc px) the region stage must reach so that the
   * positional adjustment kinds read real pixels at the screen's edge: a
   * mosaic tile, a halftone cell's centre, a crystal's site (v0.240.3).
   */
  regionReach(doc: PaintDocument): number {
    let reach = 0;
    const walk = (nodes: LayerNode[]): void => {
      for (const n of nodes) {
        if (!n.visible) continue;
        // A layer's or group's styles reach past its art: a shadow or glow
        // from art just off screen still shows (v0.241.4; groups v0.241.5).
        // A stage field needs it too: the stage's edge must lie past the
        // reach of every pixel on screen.
        if (hasActiveStyles(n.styles)) reach = Math.max(reach, effectReach(n.styles));
        if (isGroup(n)) { walk(n.children); continue; }
        if (!isAdjustmentLayer(n)) continue;
        const cell = Math.max(2, n.adjustmentParams?.cellSize ?? (n.adjustmentKind === 'halftone' ? 6 : 16));
        const p = n.adjustmentParams ?? {};
        if (n.adjustmentKind === 'gaussian-blur') reach = Math.max(reach, p.radius ?? 0);
        else if (n.adjustmentKind === 'motion-blur') reach = Math.max(reach, p.distance ?? 0);
        else if (n.adjustmentKind === 'sharpen') reach = Math.max(reach, 2);
        else if (n.adjustmentKind === 'bloom') reach = Math.max(reach, p.radius ?? 15);
        else if (n.adjustmentKind === 'mosaic') reach = Math.max(reach, cell);
        else if (n.adjustmentKind === 'halftone') reach = Math.max(reach, cell);
        else if (n.adjustmentKind === 'crystallize') reach = Math.max(reach, cell * 2.5);
        // v0.241.7. Chromatic aberration shifts by 2 % × amount of the
        // distance from the centre: at most that share of the long side.
        else if (n.adjustmentKind === 'chromatic-aberration') reach = Math.max(reach, 0.02 * (p.amount ?? 0) * Math.max(doc.width, doc.height));
        else if (n.adjustmentKind === 'emboss') reach = Math.max(reach, p.distance ?? 3);
        else if (n.adjustmentKind === 'oil-paint') reach = Math.max(reach, p.radius ?? 8);
        else if (n.adjustmentKind === 'wind') reach = Math.max(reach, p.distance ?? 40);
        // Line art: the Sobel offset, or XDoG's wider blur (1.6 σ).
        else if (n.adjustmentKind === 'line-art') reach = Math.max(reach, (p.lineMode === 'xdog' ? 1.6 : 1) * Math.max(0.8, p.radius ?? 3));
        // Lens blurs: the deepest level, plus Light Bokeh's pre-blur (R / 8).
        else if (n.adjustmentKind === 'tilt-shift' || n.adjustmentKind === 'iris-blur') reach = Math.max(reach, 1.125 * (p.radius ?? 0));
        else if (n.adjustmentKind === 'field-blur') reach = Math.max(reach, 1.125 * fieldBlurMax(p));
      }
    };
    walk(doc.layers);
    return reach > 0 ? Math.ceil(reach) + 2 : 0;
  }
  /** Identifies the current region and scale (matches Layer.regionDisplay.key). */
  private regionKey = '';
  /** Region display textures (stage-sized), registered by the engine. */
  private readonly regionTextures = new WeakSet<WebGLTexture>();
  registerRegionTexture(tex: WebGLTexture): void {
    this.regionTextures.add(tex);
  }

  /**
   * Can this document composite into a region stage? Only trees whose every
   * pass is region-aware: the main program and the blend shader (plain
   * layers, every blend mode and Blend If, opacity, groups, live strokes
   * with any brush mode). Anything else keeps the whole-document stage,
   * exactly as before. Widen this as more passes learn the region.
   */
  regionEligible(doc: PaintDocument, _stroke?: ActiveStrokeState): boolean {
    // Keyframed motion moves a node's whole picture in document space; the
    // region stage holds only part of the document, so it stays off then.
    if (this.animPreview?.motion?.size) return false;
    // Animation preview (pegs in document px via docPxFor), impasto heights
    // and metallic (the relief pass), manga panels (a document-sized mask),
    // smart filters and feathered / vector masks (built at document size)
    // are region-aware since v0.240.0.
    const ok = (nodes: LayerNode[]): boolean =>
      nodes.every((n) => {
        if (!n.visible) return true;
        // A styled group (v0.241.5): its stage composite gets a stage field.
        if (isGroup(n)) return ok(n.children);
        // Adjustment layers: the per-pixel kinds (v0.240.1) — what they do to
        // a pixel depends on that pixel alone. Kinds that use positions or
        // distances (blurs, noise, generators, distortions…) not yet.
        if (isAdjustmentLayer(n) && !REGION_POINTWISE_KINDS.has(n.adjustmentKind!) && !REGION_POSITIONAL_KINDS.has(n.adjustmentKind!)) return false;
        // Sobel line art thresholds a gradient that is steepest at document
        // pixel steps: at screen resolution its lines come out ~1 doc px
        // thicker than export draws them (measured v0.241.7). XDoG, the
        // default, blurs first and matches.
        if (isAdjustmentLayer(n) && n.adjustmentKind === 'line-art' && n.adjustmentParams?.lineMode !== 'xdog') return false;
        // Layer styles (v0.241.4; masked layers v0.241.5): drawn at screen
        // resolution — see styledTex for which field they read.
        // Smart filters run at document size; any other filter kind: not yet.
        if (activeFilters(n).some((f) => !isSmartFilterKind(f.kind))) return false;
        return true;
      });
    return ok(doc.layers);
  }

  /** A stage-sized texture: one of ours (the stage, scratches, group slots) or a region display. */
  private isStageTexture(t: WebGLTexture): boolean {
    if (t === this.stageTexture || this.regionTextures.has(t)) return true;
    if (t === this.reliefTexture) return true; // the relief / metallic pass renders at the stage's size
    if (this.stylerInst && t === this.stylerInst.outTexture()) return true; // styles draw the stage (v0.241.4)
    if (this.groupScratch.some((g) => g.tex === t)) return true;
    return Object.values(this.scratch).some((l) => l.peek()?.texture === t);
  }
  /** The document's own size while `currentSS` ≠ 1, when the `doc` passed
   *  around the composite is the stage's render size instead. */
  private docPx: Size = { width: 1, height: 1 };
  /** Size to divide document-pixel positions by: the render size passed
   *  around a composite is the stage's, not the document's, at ss ≠ 1. */
  private docPxFor(doc: Size): Size {
    // A region stage renders part of the document: its size is not the
    // document's either (v0.240.0).
    return this.currentSS === 1 && !this.regionComposite ? doc : this.docPx;
  }

  /** A layer's texture to sample — the supersampled display texture only when
   *  this render is supersampled and the texture is current for that factor
   *  (crisp text at zoom); otherwise the authoritative doc-res texture (so
   *  export/eyedropper/thumbnails never use a stale or supersampled copy). */
  // ── Smart filters (round 21) ──
  //
  // A filtered layer composites from a cached texture holding its filter
  // stack run over its own pixels. Running the stack every frame would make a
  // big blur cost a frame per filtered layer while you paint elsewhere, so the
  // result is kept until something changes. "Something" is deliberately
  // coarse: the engine calls `invalidateFilters()` on every content change,
  // because pixels are written through too many paths to track per layer, and
  // a stale cache would show old art — which reads as lost work. A stroke in
  // progress lives in the stroke buffer, not the layer, so the cache holds for
  // the whole stroke and the stack re-runs once when it lands.
  private filterCache = new Map<string, {
    texture: WebGLTexture;
    framebuffer: WebGLFramebuffer;
    width: number;
    height: number;
    key: string;
    epoch: number;
  }>();
  private filterScratch: { texture: WebGLTexture; framebuffer: WebGLFramebuffer; width: number; height: number } | null = null;
  private filterEpoch = 0;
  /** Layer styles (round 26): distance fields cached per layer, invalidated
   *  with the smart-filter caches (same "any content change" signal). */
  private stylerInst: StyleRenderer | null = null;

  /**
   * Built on first use, not with the compositor. Its style shader is by far the
   * slowest to compile: 7 s on Intel Iris Xe (Mesa), against ~0.3 s for the
   * other 84 programs together, and every document open makes a new context.
   * Most drawings have no layer styles, so they now never compile it. Every
   * caller checks hasActiveStyles first. The constructor binds its own program,
   * VAO and buffer, and this can now run mid-frame, so put those back.
   */
  private get styler(): StyleRenderer {
    if (!this.stylerInst) {
      const gl = this.gl;
      const program = gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram | null;
      const vao = gl.getParameter(gl.VERTEX_ARRAY_BINDING) as WebGLVertexArrayObject | null;
      const buffer = gl.getParameter(gl.ARRAY_BUFFER_BINDING) as WebGLBuffer | null;
      this.stylerInst = new StyleRenderer(gl);
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    }
    return this.stylerInst;
  }

  /** Mark every smart-filter result stale, and free the caches of layers that
   *  weren't drawn since the last invalidation (deleted, or filters removed). */
  invalidateFilters(): void {
    for (const [id, c] of this.filterCache) {
      if (c.epoch < this.filterEpoch) {
        this.gl.deleteFramebuffer(c.framebuffer);
        this.gl.deleteTexture(c.texture);
        this.filterCache.delete(id);
      }
    }
    for (const [id, c] of this.maskLookCache) {
      if (c.epoch < this.filterEpoch) {
        this.gl.deleteFramebuffer(c.framebuffer);
        this.gl.deleteTexture(c.texture);
        this.maskLookCache.delete(id);
      }
    }
    this.filterEpoch++;
    this.stylerInst?.invalidate();
  }

  // ── Layer styles (round 26) ──

  /** Does this layer composite through the styles pass? */
  private styledLayer(layer: Layer): boolean {
    return hasActiveStyles(layer.styles) && this.styler.available;
  }

  /** Make sure the layer's distance field reflects its pixels as they stand
   *  (filters + mask, no live stroke — a stroke reaches the field on lift). */
  private ensureStyleField(layer: Layer, doc: Size): void {
    const s = layer.styles!;
    // A region stage: styledTex picks and builds the field, once it has the
    // content (v0.241.5).
    if (this.regionComposite) return;
    if (this.styler.fieldFresh(layer.id, s, doc.width, doc.height)) return;
    this.unscissored(() => {
      const src = this.applyMask(this.shadedLayerTex(layer, doc), layer, doc);
      this.styler.updateField(layer.id, s, src, doc.width, doc.height);
    });
    this.restoreQuadState();
  }

  /**
   * Run a cache build with the scissor test off. A partial composite
   * (partial-composite.ts) runs under a scissor box, and a cache built inside
   * one (a feathered mask's blur, smart-filter results, a style's field) would
   * be stored drawn only inside the box, then reused everywhere: panning onto
   * new ground showed a mask feathered only where the screen had been, and an
   * export could carry it (fixed v0.215.8). The box is restored exactly.
   */
  private unscissored<T>(fn: () => T): T {
    const gl = this.gl;
    if (!gl.isEnabled(gl.SCISSOR_TEST)) return fn();
    // Our own partial frame's box when it is the one in force. Otherwise ask
    // (a round trip): only reachable if a wet, settle or liquify pass threw
    // between its enable and disable of the scissor test, since those spans
    // make GL calls only and never reach the compositor (checked 2026-12-12).
    const own = this.partialBox;
    const box = own ? [own.x, own.y, own.width, own.height] : (gl.getParameter(gl.SCISSOR_BOX) as Int32Array);
    const region = this.tileRegion;
    gl.disable(gl.SCISSOR_TEST);
    this.tileRegion = null; // a whole-layer cache needs whole layers
    try {
      return fn();
    } finally {
      this.tileRegion = region;
      gl.scissor(box[0], box[1], box[2], box[3]);
      gl.enable(gl.SCISSOR_TEST);
    }
  }

  /** `content` (masked) with the layer's styles drawn in, or `content` itself
   *  for an unstyled layer. The field must be current (ensureStyleField). */
  private styledTex(layer: Layer, content: WebGLTexture, doc: Size, backdrop: WebGLTexture | null = null): WebGLTexture {
    if (!this.styledLayer(layer)) return content;
    // On a region stage: the stage, drawn in document px (v0.241.4).
    const r = this.regionComposite ? this.regionView : null;
    if (!r) {
      const out = this.styler.render(layer.id, layer.styles!, content, doc.width, doc.height, backdrop);
      this.restoreQuadState();
      return out;
    }
    const view: StageView = { x: r.x, y: r.y, scale: r.scale, stage: this.regionStageSize };
    const s = layer.styles!;
    // Which field (v0.241.5): a stage field — screen-resolution edges, built
    // from the content as drawn (mask applied) — when it is current for this
    // view, or the view has settled (no live stroke on the layer: the field
    // follows a stroke when it lands, as on the document stage), or always
    // on a masked layer, whose document field would ignore the mask. Else
    // (panning, zooming) the cached document field, which a pan can reuse.
    let fieldStage = this.styler.stageFieldFresh(layer.id, s, view);
    if (!fieldStage && (this.hasAnyMask(layer) || (this.regionSettled && this.regionStrokeLayer !== layer.id))) {
      this.buildStageField(layer.id, s, content, view);
      fieldStage = true;
    }
    if (!fieldStage) {
      const d = this.docPx;
      if (!this.styler.fieldFresh(layer.id, s, d.width, d.height)) {
        this.unscissored(() => {
          const src = activeFilters(layer).length ? this.filteredTex(layer, d) : this.layerSource(layer);
          this.styler.updateField(layer.id, s, src, d.width, d.height);
        });
        this.restoreQuadState();
      }
    }
    const out = this.styler.render(layer.id, s, content, this.docPx.width, this.docPx.height, backdrop, {
      ...view, contentStage: this.isStageTexture(content), fieldStage,
    });
    this.restoreQuadState();
    return out;
  }

  /** Build a layer's or group's stage field from `content` (v0.241.5). The
   *  JFA reads its source texel for texel, so a document-sized content is
   *  first drawn onto the stage (the mask pass with no mask). */
  private buildStageField(id: string, styles: LayerStyles, content: WebGLTexture, view: StageView): void {
    const src = this.isStageTexture(content) ? content : this.applyMaskTex(content, null, view.stage);
    this.styler.updateStageField(id, styles, src, view, true);
    this.restoreQuadState();
  }

  /** A group's composite with its styles drawn in (or as is, unstyled). The
   *  field is built from the composite itself, live stroke included only when
   *  the cache happens to rebuild mid-stroke. */
  private styledGroupTex(
    group: LayerGroup,
    tex: WebGLTexture,
    target: { fbo: WebGLFramebuffer | null; matrix: Float32Array },
    doc: Size,
  ): WebGLTexture {
    const s = group.styles;
    if (!hasActiveStyles(s) || !this.styler.available) return tex;
    // On a region stage the group's composite is the stage: its field is a
    // stage field (v0.241.5).
    const r = this.regionComposite ? this.regionView : null;
    if (r) {
      const view: StageView = { x: r.x, y: r.y, scale: r.scale, stage: this.regionStageSize };
      if (!this.styler.stageFieldFresh(group.id, s!, view)) this.buildStageField(group.id, s!, tex, view);
      const out = this.styler.render(group.id, s!, tex, this.docPx.width, this.docPx.height, this.copyBackdrop(s, target, doc), {
        ...view, contentStage: this.isStageTexture(tex), fieldStage: true,
      });
      this.restoreQuadState();
      return out;
    }
    this.styler.updateField(group.id, s!, tex, doc.width, doc.height);
    this.restoreQuadState();
    const out = this.styler.render(group.id, s!, tex, doc.width, doc.height, this.copyBackdrop(s, target, doc));
    this.restoreQuadState();
    return out;
  }

  /** A doc-space copy of `target` for effects with a blend mode, or null when
   *  none needs one (or the target isn't a framebuffer we can read). */
  private copyBackdrop(
    styles: LayerStyles | undefined,
    target: { fbo: WebGLFramebuffer | null; matrix: Float32Array },
    doc: Size,
  ): WebGLTexture | null {
    if (!target.fbo || !needsBackdrop(styles) || !this.backdropFramebuffer) return null;
    const gl = this.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.backdropFramebuffer);
    gl.blitFramebuffer(0, 0, doc.width, doc.height, 0, 0, doc.width, doc.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return this.backdropTexture;
  }

  /** The layer as it composites when idle: filters, relief, mask, styles. */
  private maskedContent(layer: Layer, doc: Size): WebGLTexture {
    if (this.styledLayer(layer)) this.ensureStyleField(layer, doc);
    return this.styledTex(layer, this.applyMask(this.shadedLayerTex(layer, doc), layer, doc), doc);
  }

  private restoreQuadState(): void {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.BLEND);
  }

  /**
   * Bake: draw the layer's styled pixels into `fbo` (a doc-sized layer target).
   * Styles are derived from the layer's own pixels WITHOUT its mask, so the
   * mask still applies once to the result (not twice). Smart filters must be
   * baked first (the engine does). Returns false when there's nothing to bake.
   */
  bakeStylesInto(layer: Layer, doc: Size, fbo: WebGLFramebuffer): boolean {
    if (!hasActiveStyles(layer.styles) || !this.styler.available) return false;
    const gl = this.gl;
    const src = activeFilters(layer).length ? this.filteredTex(layer, doc) : this.layerSource(layer);
    this.styler.updateField(layer.id, layer.styles!, src, doc.width, doc.height, true);
    const out = this.styler.render(layer.id, layer.styles!, src, doc.width, doc.height);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.styler.outFramebuffer()!);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fbo);
    gl.blitFramebuffer(0, 0, doc.width, doc.height, 0, 0, doc.width, doc.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    void out;
    // The field now describes the unmasked pixels; let the next frame rebuild.
    this.styler.forget(layer.id);
    this.restoreQuadState();
    return true;
  }

  /** Draw a layer's filtered pixels into `fbo` (a doc-sized layer target) —
   *  the bake. Returns false when the layer has no filter to run. */
  bakeFilteredInto(layer: Layer, doc: Size, fbo: WebGLFramebuffer): boolean {
    if (!activeFilters(layer).some((f) => isSmartFilterKind(f.kind)) || !this.adjust) return false;
    const tex = this.filteredTex(layer, doc);
    const c = this.filterCache.get(layer.id);
    if (!c || c.texture !== tex) return false;
    const gl = this.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, c.framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fbo);
    gl.blitFramebuffer(0, 0, doc.width, doc.height, 0, 0, doc.width, doc.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return true;
  }

  /** The layer's pixels with its enabled smart filters applied, cached. */
  private filteredTex(layer: Layer, renderSize: Size): WebGLTexture {
    const gl = this.gl;
    // The filters run over the whole layer: at the document's size on a
    // region stage, read at document positions (v0.240.0).
    const doc = this.regionComposite ? this.docPx : renderSize;
    const filters = activeFilters(layer).filter((f) => isSmartFilterKind(f.kind));
    if (!filters.length || !this.adjust) return this.layerTex(layer);
    const key = `${doc.width}x${doc.height}|${JSON.stringify(filters)}`;
    let c = this.filterCache.get(layer.id);
    if (c && c.key === key && c.epoch === this.filterEpoch) return c.texture;
    const make = () => {
      const texture = createTexture(gl, doc.width, doc.height);
      return { texture, framebuffer: createFramebuffer(gl, texture), width: doc.width, height: doc.height };
    };
    if (!c || c.width !== doc.width || c.height !== doc.height) {
      if (c) {
        gl.deleteFramebuffer(c.framebuffer);
        gl.deleteTexture(c.texture);
      }
      c = { ...make(), key: '', epoch: -1 };
      this.filterCache.set(layer.id, c);
    }
    const sc = this.filterScratch;
    if (!sc || sc.width !== doc.width || sc.height !== doc.height) {
      if (sc) {
        gl.deleteFramebuffer(sc.framebuffer);
        gl.deleteTexture(sc.texture);
      }
      this.filterScratch = make();
    }
    const scratch = this.filterScratch!;
    // Ping-pong so the LAST filter always writes into the cache: count back
    // from the end, alternating cache / scratch.
    let src: WebGLTexture = this.layerSource(layer);
    const cache = c;
    this.unscissored(() => filters.forEach((f, i) => {
      const toCache = (filters.length - 1 - i) % 2 === 0;
      this.adjust!.apply(
        f.kind, f.params,
        src, toCache ? cache.framebuffer : scratch.framebuffer, doc, null,
        this.adjustCtx(),
      );
      src = toCache ? cache.texture : scratch.texture;
    }));
    gl.bindVertexArray(this.vao);
    gl.useProgram(this.program);
    gl.enable(gl.BLEND);
    c.key = key;
    c.epoch = this.filterEpoch;
    return c.texture;
  }

  private layerTex(layer: Layer): WebGLTexture {
    if (this.mergedLayerId === layer.id) {
      const merged = this.strokeMerge.peek();
      if (merged) return merged.texture;
    }
    if (this.regionComposite && layer.regionDisplay && layer.regionDisplay.key === this.regionKey) return layer.regionDisplay.tex;
    return this.currentSS > 1 && layer.displayTexture && layer.displayScale === this.currentSS
      ? layer.displayTexture
      : this.layerSource(layer);
  }

  /**
   * A layer's colour (or mask) pixels as a texture, without making a tiled
   * layer dense: tiled surfaces are materialized (tile-materializer.ts). The
   * compositor reads layer pixels only through this.
   */
  layerSource(layer: Layer, mask = false): WebGLTexture {
    const s = mask ? maskSurface(layer) : colorSurface(layer);
    if (s?.isTiled) {
      const t = this.tiles.textureFor(s, this.tileRegion);
      if (t) return t;
    }
    return mask ? layer.maskTexture! : layer.texture;
  }

  /** Does the layer have a mask? (Never reads the mask texture.) */
  private hasMaskPixels(layer: Layer): boolean {
    const s = maskSurface(layer);
    return s ? s.present : !!layer.maskTexture;
  }

  /** Cache-key identity of a layer's colour or mask pixels (no texture read). */
  private surfaceId(layer: Layer, mask: boolean): string | number {
    const s = mask ? maskSurface(layer) : colorSurface(layer);
    if (!s) return this.cacheId(mask ? layer.maskTexture : layer.texture);
    return s.present ? `${this.cacheId(s)}.${s.generation}` : 0;
  }

  /** A materializer scope around work outside compositeNodes (thumbnails):
   *  buffers taken inside are recycled at the end. */
  withLayerSources<T>(fn: () => T): T {
    this.tiles.begin();
    try {
      return fn();
    } finally {
      this.tiles.end();
    }
  }

  /**
   * The layer's texture with its impasto relief lighting baked in (into the
   * relief scratch), or the plain texture when the layer has no height field.
   * Shading premultiplied pixels means relief shows only where the layer has
   * alpha — it can never spill onto content below. Rebinds the FBO/program,
   * so callers re-bind their target before drawing (same contract as
   * `applyMask`).
   */
  private shadedLayerTex(layer: Layer, doc: Size): WebGLTexture {
    const base = activeFilters(layer).length ? this.filteredTex(layer, doc) : this.layerTex(layer);
    const h = this.heights?.(layer.id);
    const metallic = layer.metallic ?? 0;
    // No impasto heights and not metallic → nothing to shade.
    if (!h && metallic <= 0) return base;
    const gl = this.gl;
    if (!this.reliefFramebuffer) {
      const size = this.scratchSize ?? doc;
      this.reliefTexture = createTexture(gl, size.width, size.height);
      this.reliefFramebuffer = createFramebuffer(gl, this.reliefTexture);
    }
    gl.useProgram(this.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.reliefFramebuffer);
    gl.viewport(0, 0, doc.width, doc.height);
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE6);
    // Flat metallic layers still glint: a 1×1 zero height keeps the relief
    // pass valid (n = (0,0,1)) while the flake normals do the sparkling.
    gl.bindTexture(gl.TEXTURE_2D, h?.texture ?? this.blackHeight);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1f(this.uRelief, 1);
    gl.uniform2f(this.uHeightTexel, h ? 1 / h.width : 1, h ? 1 / h.height : 1);
    gl.uniform1f(this.uMetallic, metallic);
    gl.uniform2f(this.uLightRot, Math.cos(this.viewRotation), Math.sin(this.viewRotation));
    const metalDoc = this.regionComposite ? this.docPx : doc; // flakes are fixed to the document
    gl.uniform2f(this.uMetalDoc, metalDoc.width, metalDoc.height);
    this.drawQuad(base, this.docMatrix, 1);
    gl.uniform1f(this.uRelief, 0);
    gl.uniform1f(this.uMetallic, 0);
    gl.enable(gl.BLEND);
    return this.reliefTexture!;
  }

  /**
   * Multiply a layer's resolved content by its non-destructive mask (red channel)
   * into the mask scratch, returning that texture. No-op (returns `tex`) when the
   * layer has no mask. Leaves the mask-scratch FBO bound and `this.program`
   * active — callers re-bind their target before drawing (as they already do).
   */
  private applyMask(tex: WebGLTexture, layer: Layer, doc: Size): WebGLTexture {
    const mask = this.hasMaskPixels(layer) && layer.maskEnabled !== false ? this.lookMask(layer, doc) : null;
    const vmask = this.vectorMaskTex(layer, doc);
    if (!mask && !vmask) return tex;
    return this.applyMaskTex(tex, mask, doc, layer.maskDensity ?? 1, vmask);
  }

  /** True when either mask hides something on this layer. */
  private hasAnyMask(layer: Layer): boolean {
    return (this.hasMaskPixels(layer) && layer.maskEnabled !== false) || vectorMaskActive(layer.vectorMask);
  }

  /**
   * The layer's vector mask as coverage (R8), rasterized at the render size —
   * the document × the display's supersample — so its edge stays crisp when
   * zoomed in. Cached per layer; re-drawn only when the paths or the size
   * change. Null when the layer has none (or it is switched off).
   */
  private vectorMaskTex(layer: Layer, renderSize: Size): WebGLTexture | null {
    const spec = layer.vectorMask;
    if (!vectorMaskActive(spec)) return null;
    const gl = this.gl;
    // On a region stage, once the view has settled: just the view, at screen
    // resolution (v0.241.3), so the mask's edge stays as sharp as the object
    // layers around it. Read at the fragment's own stage pixel.
    if (this.regionComposite && this.regionView) {
      const stage = this.vectorMaskStageTex(layer.id, spec!);
      if (stage) return stage;
    }
    // Otherwise (and while the view moves): the document's size, read at
    // document positions.
    const doc = this.regionComposite ? this.docPx : renderSize;
    const key = `${doc.width}x${doc.height}|${this.currentSS}|${JSON.stringify(spec)}`;
    let c = this.vectorMaskCache.get(layer.id);
    if (c && c.key === key) return c.texture;
    let pixels: Uint8Array;
    try {
      pixels = rasterizeVectorMask(spec, doc.width, doc.height, makeCanvas2d, this.currentSS);
    } catch {
      return null; // no 2D canvas (never in a browser): show the layer unmasked rather than crash
    }
    if (!c) {
      const texture = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      c = { texture, key: '' };
      this.vectorMaskCache.set(layer.id, c);
    }
    gl.bindTexture(gl.TEXTURE_2D, c.texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, doc.width, doc.height, 0, gl.RED, gl.UNSIGNED_BYTE, pixels);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.bindTexture(gl.TEXTURE_2D, null);
    c.key = key;
    return c.texture;
  }

  /**
   * The vector mask over the region stage: the paths moved into stage px
   * (`stage = (doc − region.xy) · scale`) and rasterized at the stage's size.
   * Cached per layer by region and paths; re-rasterized only once the view
   * has settled (`regionSettled`) — null meanwhile, for the caller's
   * document-resolution fallback.
   */
  private vectorMaskStageTex(layerId: string, spec: VectorMaskSpec): WebGLTexture | null {
    const r = this.regionView!;
    const { width: w, height: h } = this.regionStageSize;
    const key = `${this.regionKey}|${w}x${h}|${JSON.stringify(spec)}`;
    let c = this.vectorMaskStageCache.get(layerId);
    if (c && c.key === key) return c.texture;
    if (!this.regionSettled) return null;
    const gl = this.gl;
    let pixels: Uint8Array;
    try {
      const s = r.scale;
      pixels = rasterizeVectorMask(transformVectorMask(spec, [s, 0, 0, s, -r.x * s, -r.y * s]), w, h, makeCanvas2d, 1);
    } catch {
      return null;
    }
    if (!c) {
      const texture = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.registerRegionTexture(texture);
      c = { texture, key: '', w: 0, h: 0 };
      this.vectorMaskStageCache.set(layerId, c);
    }
    gl.bindTexture(gl.TEXTURE_2D, c.texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, pixels);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.bindTexture(gl.TEXTURE_2D, null);
    c.key = key;
    c.w = w;
    c.h = h;
    return c.texture;
  }

  /**
   * The mask as it shows: the layer's own, or — with a feather — a blurred
   * copy, cached per layer and rebuilt only when the mask's content (the
   * content epoch), the feather or the document size changes. Photoshop's
   * feather radius is a Gaussian's sigma; our blur's radius r has sigma r/2.
   */
  private lookMask(layer: Layer, renderSize: Size): WebGLTexture {
    const feather = layer.maskFeather ?? 0;
    if (feather <= 0 || !this.adjust) return this.layerSource(layer, true);
    const gl = this.gl;
    // A region stage renders part of the document at screen resolution; the
    // mask is the document's, so blur it at the document's size (the cache is
    // then read at document positions, like a plain mask — v0.239.9).
    const doc = this.regionComposite ? this.docPx : renderSize;
    // `doc` is the render size — the document × the display's supersample —
    // and the blur runs at that resolution, so its radius scales with it.
    const radius = feather * 2 * this.currentSS;
    const key = `${doc.width}x${doc.height}|${radius}`;
    let c = this.maskLookCache.get(layer.id);
    if (c && c.key === key && c.epoch === this.filterEpoch) return c.texture;
    if (!c || c.width !== doc.width || c.height !== doc.height) {
      if (c) {
        gl.deleteFramebuffer(c.framebuffer);
        gl.deleteTexture(c.texture);
      }
      const texture = createTexture(gl, doc.width, doc.height);
      c = { texture, framebuffer: createFramebuffer(gl, texture), width: doc.width, height: doc.height, key: '', epoch: -1 };
      this.maskLookCache.set(layer.id, c);
    }
    const cache = c;
    this.unscissored(() => this.adjust!.apply('gaussian-blur', { radius }, this.layerSource(layer, true), cache.framebuffer, doc, null));
    gl.bindVertexArray(this.vao);
    gl.useProgram(this.program);
    gl.enable(gl.BLEND);
    c.key = key;
    c.epoch = this.filterEpoch;
    return c.texture;
  }

  /** Multiply `tex`'s coverage by `maskTex.r` (at `density`) and the vector
   *  mask's coverage, either optional, into the mask scratch. */
  private applyMaskTex(tex: WebGLTexture, maskTex: WebGLTexture | null, doc: Size, density = 1, vmask: WebGLTexture | null = null): WebGLTexture {
    if (!this.maskScratchFramebuffer) return tex;
    const gl = this.gl;
    gl.useProgram(this.maskMulProgram);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.maskScratchFramebuffer);
    gl.viewport(0, 0, doc.width, doc.height);
    gl.disable(gl.BLEND);
    gl.uniformMatrix3fv(this.uMaskMulMatrix, false, this.docMatrix);
    gl.uniform1f(this.uMaskMulDensity, density);
    gl.uniform1f(gl.getUniformLocation(this.maskMulProgram, 'u_hasMask'), maskTex ? 1 : 0);
    gl.uniform1f(gl.getUniformLocation(this.maskMulProgram, 'u_hasVmask'), vmask ? 1 : 0);
    const on = this.regionComposite;
    gl.uniform4f(gl.getUniformLocation(this.maskMulProgram, 'u_region'), on ? 1 : 0, on && this.isStageTexture(tex) ? 1 : 0, on && maskTex && this.isStageTexture(maskTex) ? 1 : 0, on && vmask && this.isStageTexture(vmask) ? 1 : 0);
    gl.uniform2f(gl.getUniformLocation(this.maskMulProgram, 'u_regionSize'), this.regionStageSize.width, this.regionStageSize.height);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, vmask);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, maskTex);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND);
    gl.useProgram(this.program);
    return this.maskScratchTexture!;
  }

  /**
   * A manga panel's border under its clipped art (v0.256.4): "destination
   * over", out = art + border · (1 − art.a), in premultiplied alpha. Drawn
   * into the mask scratch the clip just wrote, so it needs no buffer of its
   * own. The result is what the page showed when every frame was on one
   * layer directly below the panels: the art covers the frame's inner half.
   */
  private drawBorderUnder(framed: WebGLTexture, border: Layer, doc: Size): WebGLTexture {
    if (framed !== this.maskScratchTexture || !this.maskScratchFramebuffer) return framed;
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.maskScratchFramebuffer);
    gl.viewport(0, 0, doc.width, doc.height);
    gl.useProgram(this.program);
    gl.uniform1f(this.uMaskMode, 0);
    gl.uniform1f(this.uGrayscale, 0);
    gl.uniform1f(this.uOetf, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE_MINUS_DST_ALPHA, gl.ONE);
    this.drawQuad(this.layerSource(border), this.docMatrix, Math.min(1, border.opacity));
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return framed;
  }

  /** Live mask preview: the layer's mask with the in-progress stroke folded in
   *  (`over`), so painting a mask updates the composite as you drag. */
  private previewMask(layer: Layer, stroke: ActiveStrokeState, doc: Size): WebGLTexture {
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.maskPreviewFramebuffer);
    gl.viewport(0, 0, doc.width, doc.height);
    gl.uniform1f(this.uMaskMode, 0);
    gl.uniform1f(this.uGrayscale, 0);
    gl.uniform1f(this.uOetf, 0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.drawQuad(this.layerSource(layer, true), this.docMatrix, 1);
    this.drawQuad(stroke.texture, this.strokeMatrix(stroke, doc, this.docMatrix), stroke.opacity);
    return this.maskPreviewTexture!;
  }

  /**
   * Composite the document's top-level nodes. Without an animation preview
   * this is one normal walk; with one it becomes four ordered passes —
   * background roles → onion ghosts → the solo frame → foreground roles —
   * each running the same walk restricted to its own node set, so clip
   * families and masks behave exactly as usual within a frame.
   */
  private compositeDoc(
    target: { fbo: WebGLFramebuffer | null; matrix: Float32Array },
    doc: PaintDocument,
    stroke?: ActiveStrokeState,
    /** On-screen render only: export and flatten paths always draw it all. */
    allowCache = false,
  ): void {
    const ap = this.animPreview;
    if (!ap) {
      if (allowCache && this.compositeCached(target, doc, stroke)) return;
      this.compositeNodes(doc.layers, target, doc, true, stroke);
      return;
    }
    const bg = new Set<string>();
    const fg = new Set<string>();
    for (const n of doc.layers) {
      if (!ap.always.has(n.id)) continue;
      if (n.animRole === 'foreground') fg.add(n.id);
      else bg.add(n.id);
    }
    // One pass PER ghost: keeps the draw order explicit (as listed by the
    // preview — farthest first) and sidesteps a multi-draw-per-pass GL
    // interaction where only the first ghost landed.
    // A ghost in tracks mode is a TRACK showing one of its other sheets, so
    // each ghost pass overrides that track's sheet for the duration of the pass.
    const ghostPasses = [...ap.ghosts.entries()].map(([id, g]) => ({
      allow: new Set([id]),
      ghosts: ap.ghosts,
      sheets: g.sheet ? new Map(ap.sheets).set(id, g.sheet) : ap.sheets,
    }));
    const solo = { allow: ap.solo, ghosts: null };
    const passes: { allow: Set<string>; ghosts: typeof ap.ghosts | null; sheets?: Map<string, string> }[] = [
      { allow: bg, ghosts: null },
      // Ghosts under the drawing (default) or over it, which is what you want
      // when the current frame is dark and the neighbours would disappear.
      ...(ap.ghostsInFront ? [solo, ...ghostPasses] : [...ghostPasses, solo]),
      { allow: fg, ghosts: null },
    ];
    for (const pass of passes) {
      if (pass.allow.size === 0) continue;
      this.animPass = { ...pass, sheets: pass.sheets ?? ap.sheets };
      this.compositeNodes(doc.layers, target, doc, true, stroke);
    }
    this.animPass = null;
  }

  // ── Layer cache (layer-cache.ts) ──

  /**
   * The layer being painted, set by the engine before each render while a
   * stroke or Live wet session is on it; null switches the cache off (and
   * frees it). Only that layer may change while it is set.
   */
  layerCacheFor: string | null = null;
  /** Skip the pre-flattened "above" texture (equal only up to rounding) and
   *  draw those layers: set for the frame that ends an interaction, whose
   *  picture stays on screen while idle. */
  layerCacheExact = false;
  private cacheEpoch = 0;
  /** Layers changed by a commit known to touch only them: a cached range
   *  holding one of them is rebuilt, the others stay valid. */
  private cacheDirty = new Set<string>();
  private belowCache: { texture: WebGLTexture; framebuffer: WebGLFramebuffer; w: number; h: number; key: string } | null = null;
  private aboveCache: { texture: WebGLTexture; framebuffer: WebGLFramebuffer; w: number; h: number; key: string } | null = null;
  private cacheIds = new WeakMap<object, number>();
  /** When a layer cache was last drawn from (releaseIdle frees it after). */
  private cacheLastUsed = 0;
  private nextCacheId = 1;

  /** Any committed change: the cached stage parts are stale. With `layerId`,
   *  only that layer changed, so only a cached range holding it is. */
  invalidateLayerCache(layerId?: string): void {
    if (layerId) this.cacheDirty.add(layerId);
    else this.cacheEpoch++;
  }

  private releaseLayerCache(): void {
    for (const c of [this.belowCache, this.aboveCache]) {
      if (!c) continue;
      this.gl.deleteFramebuffer(c.framebuffer);
      this.gl.deleteTexture(c.texture);
    }
    this.belowCache = null;
    this.aboveCache = null;
    this.cacheDirty.clear();
  }

  private cacheId(o: object | null | undefined): number {
    if (!o) return 0;
    let id = this.cacheIds.get(o);
    if (!id) {
      id = this.nextCacheId++;
      this.cacheIds.set(o, id);
    }
    return id;
  }

  /** What a cached range depends on beyond the epoch: the nodes themselves and
   *  the properties the compositor reads off them at the top level. */
  private rangeKey(nodes: LayerNode[], from: number, to: number, doc: Size, view = true): string {
    const parts: (string | number)[] = [this.cacheEpoch, doc.width, doc.height, from, to, this.displayP3 ? 1 : 0];
    // The view inputs a cached range's pixels depend on (v0.253.5): caches
    // now outlive a stroke (the engine keeps them between strokes on one
    // layer), and the view can change between strokes. Zoom reaches only
    // adjustment layers and smart filters (screentones); rotation only
    // layers that shade with it. Left out of the stage signature (`view`
    // false), which covers dpi and rotation itself and leaves zoom out on
    // purpose: a zoom must not cost the stage its reuse.
    if (view) {
      const range = nodes.slice(from, to);
      parts.push(this.adjustDpi, treeUsesViewRotation(range) ? this.viewRotation : 0, rangeReadsZoom(range) ? this.toneViewScale : 0);
    }
    for (let i = from; i < to; i++) {
      const n = nodes[i];
      parts.push(this.cacheId(n), n.visible ? 1 : 0, n.opacity, n.blendMode);
      if (!isGroup(n)) {
        parts.push(this.surfaceId(n, false), this.surfaceId(n, true), n.maskEnabled === false ? 0 : 1, n.clipped ? 1 : 0);
        parts.push(n.maskDensity ?? 1, n.maskFeather ?? 0, n.blendIf ? JSON.stringify(n.blendIf) : 0);
        parts.push(n.vectorMask ? JSON.stringify(n.vectorMask) : 0, n.knockout ?? 0);
      }
    }
    return parts.join('|');
  }

  private cacheTarget(which: 'below' | 'above', doc: Size) {
    const cur = which === 'below' ? this.belowCache : this.aboveCache;
    if (cur && cur.w === doc.width && cur.h === doc.height) return cur;
    if (cur) {
      this.gl.deleteFramebuffer(cur.framebuffer);
      this.gl.deleteTexture(cur.texture);
    }
    const texture = createTexture(this.gl, doc.width, doc.height);
    const made = { texture, framebuffer: createFramebuffer(this.gl, texture), w: doc.width, h: doc.height, key: '' };
    if (which === 'below') this.belowCache = made;
    else this.aboveCache = made;
    return made;
  }

  private blit(from: WebGLFramebuffer | null, to: WebGLFramebuffer | null, doc: Size): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
    gl.blitFramebuffer(0, 0, doc.width, doc.height, 0, 0, doc.width, doc.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Which cache cachesCurrent() found stale (diagnostics). */
  private cacheMissWhy(nodes: LayerNode[], split: { start: number; end: number }, doc: Size): string {
    const c = this.belowCache;
    if (split.start > 0) {
      if (!c || c.w !== doc.width || c.h !== doc.height) return 'below cache missing';
      if (rangeHolds(nodes, 0, split.start, this.cacheDirty)) return 'below cache dirty';
      if (c.key !== this.rangeKey(nodes, 0, split.start, doc)) return 'below cache key';
    }
    const a = this.aboveCache;
    if (!a || a.w !== doc.width || a.h !== doc.height) return 'above cache missing';
    if (rangeHolds(nodes, split.end, nodes.length, this.cacheDirty)) return 'above cache dirty';
    return 'above cache key';
  }

  /** Would compositeCached() draw both cached ranges from their caches as
   *  they stand, rebuilding neither? */
  private cachesCurrent(nodes: LayerNode[], split: { start: number; end: number }, doc: Size): boolean {
    if (split.start > 0) {
      const c = this.belowCache;
      if (!c || c.w !== doc.width || c.h !== doc.height) return false;
      if (rangeHolds(nodes, 0, split.start, this.cacheDirty)) return false;
      if (c.key !== this.rangeKey(nodes, 0, split.start, doc)) return false;
    }
    if (split.end < nodes.length && !this.layerCacheExact && aboveFlattenable(nodes, split.end, needsBackdrop)) {
      const c = this.aboveCache;
      if (!c || c.w !== doc.width || c.h !== doc.height) return false;
      if (rangeHolds(nodes, split.end, nodes.length, this.cacheDirty)) return false;
      if (c.key !== this.rangeKey(nodes, split.end, nodes.length, doc)) return false;
    }
    return true;
  }

  /**
   * What the stage depends on besides the live stroke's pixels: the layer
   * tree as the caches key it, every epoch that invalidates a derived
   * texture, the view-dependent shading inputs, and the stroke's own
   * compositing settings. Two frames with the same signature differ only
   * where the stroke texture changed.
   */
  private stageSignature(doc: PaintDocument, renderDoc: Size, stroke?: ActiveStrokeState): string {
    const s = stroke;
    return [
      `${renderDoc.width}x${renderDoc.height}`, this.filterEpoch, this.cacheEpoch, this.cacheDirty.size,
      // The zoom (`toneViewScale`) only reaches screentones, which are never
      // pixel-local, so it would only force composites that happen anyway.
      this.layerCacheFor ?? '-', this.layerCacheExact ? 1 : 0, this.adjustDpi,
      treeUsesViewRotation(doc.layers) ? this.viewRotation : 0,
      s ? [s.layerId, this.cacheId(s.texture), s.opacity, s.erase ? 1 : 0, s.blendMode, s.maskTarget ? 1 : 0, s.rect ? JSON.stringify(s.rect) : 0].join(',') : '-',
      this.rangeKey(doc.layers, 0, doc.layers.length, doc, false),
    ].join('#');
  }

  /** This frame's stage plan (partial-composite.ts `planStage`). */
  private planStageFor(doc: PaintDocument, renderDoc: Size, stroke: ActiveStrokeState | undefined, frame: StageFrame | null, ss: number) {
    const sigNow = this.stageSignature(doc, renderDoc, stroke);
    const same =
      !!frame?.unchanged && !this.animPreview && this.stageReusable(doc, ss) &&
      this.stageSig === sigNow;
    if (!same) {
      const a = this.stageSig ?? '', b = sigNow;
      let i = 0;
      while (i < a.length && a[i] === b[i]) i++;
      partialComposite.lastSame = !frame?.unchanged ? 'engine: changed' : !this.stageReusable(doc, ss) ? 'stage not reusable' : `sig differs at ${i}: ${a.slice(Math.max(0, i - 20), i + 40)} → ${b.slice(Math.max(0, i - 20), i + 40)}`;
    }
    return planStage({
      enabled: partialComposite.enabled && !!frame && !this.animPreview,
      same,
      valid: same ? this.stageValid : null,
      visible: frame?.visible ?? null,
      damage: frame?.damage ?? null,
      reach: treeReach(doc.layers, stroke?.layerId ?? '', !!stroke?.maskTarget),
      doc,
      ss,
      pad: PARTIAL_PAD,
    });
  }

  /**
   * Composite with the layers below the painted one taken from a cached copy
   * of the stage (exact: a blit), and those above from a pre-flattened texture
   * when aboveFlattenable() allows (the same "over", regrouped — equal up to
   * rounding, and only while painting). False when there is nothing to cache:
   * the caller then draws it all.
   */
  private compositeCached(
    target: { fbo: WebGLFramebuffer | null; matrix: Float32Array },
    doc: PaintDocument,
    stroke?: ActiveStrokeState,
  ): boolean {
    const id = this.layerCacheFor;
    if (!id || !target.fbo) {
      if (this.belowCache || this.aboveCache) this.releaseLayerCache();
      return false;
    }
    const nodes = doc.layers;
    const split = cacheSplit(nodes, id);
    if (!split) return false;
    const gl = this.gl;
    this.cacheLastUsed = performance.now();
    if (this.partialFrame && !this.cachesCurrent(nodes, split, doc)) {
      // Rebuilding a cache under the scissor would store half a picture.
      this.partialAborted = true;
      partialComposite.lastPlan = `aborted: ${this.cacheMissWhy(nodes, split, doc)}`;
      return true;
    }
    let aboveSeen = false;
    if (split.start > 0) {
      const c = this.cacheTarget('below', doc);
      const key = this.rangeKey(nodes, 0, split.start, doc);
      if (rangeHolds(nodes, 0, split.start, this.cacheDirty)) c.key = '';
      if (c.key !== key) {
        this.compositeNodes(nodes, target, doc, true, stroke, 0, split.start);
        this.blit(target.fbo, c.framebuffer, doc);
        c.key = key;
      } else {
        this.blit(c.framebuffer, target.fbo, doc);
      }
    }
    this.compositeNodes(nodes, target, doc, true, stroke, split.start, split.end);
    if (split.end < nodes.length) {
      if (!this.layerCacheExact && aboveFlattenable(nodes, split.end, needsBackdrop)) {
        const c = this.cacheTarget('above', doc);
        const key = this.rangeKey(nodes, split.end, nodes.length, doc);
        if (rangeHolds(nodes, split.end, nodes.length, this.cacheDirty)) c.key = '';
        aboveSeen = true;
        if (c.key !== key) {
          const above = { fbo: c.framebuffer, matrix: target.matrix };
          this.bindTarget(above, doc);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          this.compositeNodes(nodes, above, doc, true, stroke, split.end, nodes.length);
          c.key = key;
        }
        this.bindTarget(target, doc);
        gl.useProgram(this.program);
        gl.bindVertexArray(this.vao);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        this.drawQuad(c.texture, target.matrix, 1);
      } else {
        this.compositeNodes(nodes, target, doc, true, stroke, split.end, nodes.length);
      }
    }
    // Dirty layers have been checked against every range drawn from a cache;
    // an above cache not drawn this frame can't be checked, so drop it.
    if (this.cacheDirty.size) {
      if (!aboveSeen && this.aboveCache) this.aboveCache.key = '';
      this.cacheDirty.clear();
    }
    return true;
  }

  private compositeNodes(
    nodes: LayerNode[],
    target: { fbo: WebGLFramebuffer | null; matrix: Float32Array },
    doc: PaintDocument,
    /** True only for the outermost walk — it gates the Animation-Assist pass
     *  filter (which selects whole FRAMES, i.e. top-level nodes) and onion
     *  ghosts. Group composition itself happens at every depth. */
    topLevel: boolean,
    stroke?: ActiveStrokeState,
    /** Draw only nodes[from, to) — the layer cache splits the stack at unit
     *  boundaries (layer-cache.ts), so a range never cuts a family in two. */
    from = 0,
    to = nodes.length,
  ): void {
    // Knockout at the top level reveals the Background: the bottom layer when
    // it is a locked paint layer (Photoshop's Background; a PSD's comes in
    // locked), else transparency. Snapshotted right after it is drawn — only
    // when a top-level layer needs it (a full-document blit).
    const first = nodes[0];
    const bgLayer =
      topLevel && from === 0 && target.fbo && first && !isGroup(first) && first.locked && !first.clipped
      && first.visible && first.opacity > 0 && !isAdjustmentLayer(first) && nodes.some((n) => !isGroup(n) && n.knockout)
        ? first
        : null;
    if (topLevel && from === 0) this.knockoutStack = [null];
    let i = from;
    // Tiled layers materialized for a unit are recycled once it is drawn.
    this.tiles.begin();
    while (i < to) {
      this.tiles.end();
      this.tiles.begin();
      const node = nodes[i];
      if (bgLayer && i === 1) this.snapshotKnockoutBg(target, doc);
      // Animation Assist: each pass draws only its own top-level nodes.
      const ap = topLevel ? this.animPass : null;
      if (ap && !ap.allow.has(node.id)) {
        i++;
        if (!isGroup(node) && !node.clipped) {
          // Skip the hidden frame's clip family along with it.
          while (i < nodes.length && !isGroup(nodes[i]) && (nodes[i] as Layer).clipped) i++;
        }
        continue;
      }
      // Onion ghost: render the frame to a texture (group/family machinery as
      // usual), then present it tinted + faded via the normal program. Blend
      // modes are ignored for ghosts (they are a reference overlay).
      const ghost = ap?.ghosts?.get(node.id);
      if (ghost) {
        let tex: WebGLTexture;
        let ghOpacity = node.opacity * ghost.opacity;
        if (isGroup(node)) {
          i++;
          if (!node.visible || node.opacity <= 0 || node.children.length === 0) continue;
          tex = this.buildGroup(node, doc);
        } else {
          const family: Layer[] = [node];
          let j = i + 1;
          if (!node.clipped) {
            while (j < nodes.length) {
              const next = nodes[j];
              if (isGroup(next) || !next.clipped) break;
              family.push(next);
              j++;
            }
          }
          i = j;
          if (!node.visible || node.opacity <= 0) continue;
          const clippedVis = family.slice(1).filter((l) => l.visible && l.opacity > 0);
          // Simple unmasked layer: present its texture directly (no shared
          // family scratch — see the ghost-scratch note below).
          tex =
            clippedVis.length === 0 && !(this.hasMaskPixels(node) && node.maskEnabled !== false)
              ? this.layerSource(node)
              : this.buildFamily(node, clippedVis, doc);
        }
        const gl = this.gl;
        this.bindTarget(target, doc);
        gl.useProgram(this.program);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        if (ghost.tint) gl.uniform4f(this.uGhost, ghost.tint[0], ghost.tint[1], ghost.tint[2], 0.65);
        const gm = ghost.peg ? this.pegMatrix(target.matrix, ghost.peg, doc) : target.matrix;
        this.drawQuad(tex, gm, Math.min(1, ghOpacity));
        gl.uniform4f(this.uGhost, 0, 0, 0, 0);
        continue;
      }
      // Keyframed motion (A1): draw the node and its clip family as usual
      // into a scratch, then move that picture and blend it in place.
      const mo = this.motionOf(node);
      if (mo && target.fbo) {
        const j = this.unitEnd(nodes, i);
        this.drawMovedUnit(nodes, i, j, mo, target, doc, stroke);
        i = j;
        continue;
      }
      if (isGroup(node)) {
        i++;
        // Layers clipped to the group ride ON it — the group's composite is
        // their base (v0.179.0). Collected before the visibility test so a
        // hidden group hides its riders too, exactly as a hidden layer base
        // hides the family above it.
        const riders: Layer[] = [];
        while (i < nodes.length && !isGroup(nodes[i]) && (nodes[i] as Layer).clipped) {
          riders.push(nodes[i] as Layer);
          i++;
        }
        if (!node.visible || node.opacity <= 0 || node.children.length === 0) continue;
        // Pass Through: the children composite onto what is below rather than
        // into an isolated group image. Anything that needs the group as one
        // picture (a panel frame, layer styles, layers clipped to it) still
        // gets the isolated composite.
        if (
          node.blendMode === 'pass-through' &&
          target.fbo &&
          !this.panels?.(node.id) &&
          !hasActiveStyles(node.styles) &&
          !riders.some((l) => l.visible && l.opacity > 0)
        ) {
          this.passThroughGroup(node, target, doc, stroke);
          continue;
        }
        // A panel group is clipped to its frame. `applyMaskTex` is the same
        // coverage multiply a layer mask uses, so a panel needs no shader of
        // its own — only a mask to hand it.
        const panelTex = this.panels?.(node.id) ?? null;
        // Its border (v0.256.4) is drawn UNDER the clipped art and is not
        // clipped itself: the frame's outer half lies outside the clip. So it
        // stays out of the group image and goes in after the clip.
        const border = panelTex ? panelBorderChild(node) : null;
        const tex = this.buildGroup(node, doc, stroke, border);
        let framed = panelTex ? this.applyMaskTex(tex, panelTex, doc) : tex;
        if (border && border.visible && border.opacity > 0) framed = this.drawBorderUnder(framed, border, doc);
        // A styled group is styled as one composite (Photoshop), and layers
        // clipped to it clip to the styled shape, as on a layer.
        const styled = this.styledGroupTex(node, framed, target, doc);
        const visibleRiders = riders.filter((l) => l.visible && l.opacity > 0);
        const result = visibleRiders.length
          ? this.buildFamilyOver(styled, visibleRiders, doc, stroke)
          : styled;
        this.compositeResult(result, node.blendMode, node.opacity, target, doc);
        continue;
      }
      // Non-destructive adjustment layer: filter the composite-so-far below it.
      // (A clipped adjustment above a real base is consumed in its clip family
      //  instead — see buildFamily; reaching here means it applies whole-stack.)
      if (isAdjustmentLayer(node)) {
        i++;
        this.applyAdjustmentLayer(node, target, doc);
        continue;
      }
      // Collect the clip family above a non-clipped base.
      const family: Layer[] = [node];
      let j = i + 1;
      if (!node.clipped) {
        while (j < nodes.length) {
          const next = nodes[j];
          if (isGroup(next) || !next.clipped) break;
          family.push(next);
          j++;
        }
      }
      i = j;
      const base = family[0];
      if (!base.visible || base.opacity <= 0) continue;
      const clippedAbove = family.slice(1).filter((l) => l.visible && l.opacity > 0);
      // Knockout: punch the base's shape through the target first; the family
      // (or the layer) then draws into the hole as usual.
      if (base.knockout && target.fbo) {
        const colourStroke = stroke && stroke.layerId === base.id && this.mergedLayerId !== base.id && !stroke.maskTarget && !(base.alphaLock && stroke.erase);
        const cov = this.applyMask(this.layerContentTexture(base, stroke, doc, !!colourStroke), base, doc);
        this.knockoutPunch(cov, base.opacity, target, doc);
      }
      if (clippedAbove.length === 0) {
        // Plain layer (a clipped orphan with no base also renders plainly).
        this.drawLayerOntoTarget(base, target, doc, stroke);
      } else {
        const tex = this.buildFamily(base, clippedAbove, doc, stroke);
        if (base.inheritAlpha) {
          // Mask the whole clip-family by the composite below (blend as normal).
          const gl = this.gl;
          this.bindTarget(target, doc);
          gl.useProgram(this.program);
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.DST_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
          this.drawQuad(tex, target.matrix, base.opacity);
          gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        } else {
          this.compositeResult(tex, base.blendMode, base.opacity, target, doc, base.blendIf);
        }
      }
    }
    this.tiles.end();
  }

  /** Copy the target (the Background, just drawn) for top-level knockouts. */
  private snapshotKnockoutBg(target: { fbo: WebGLFramebuffer | null }, doc: Size): void {
    const gl = this.gl;
    if (!this.knockoutBgFramebuffer) return;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.knockoutBgFramebuffer);
    gl.blitFramebuffer(0, 0, doc.width, doc.height, 0, 0, doc.width, doc.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    this.knockoutStack[0] = this.knockoutBgTexture;
  }

  /**
   * Knockout: where `cov` (the layer's masked shape) is, replace the target
   * with what the hole reveals at this depth — the Background snapshot at the
   * top level, the pass-through group's backdrop, or transparency inside an
   * isolated group (the hole shows what is under the group once it lands).
   * Shallow and Deep are the same here: Deep inside a nested group stops at
   * that group rather than reaching the Background.
   */
  private knockoutPunch(cov: WebGLTexture, opacity: number, target: { fbo: WebGLFramebuffer | null; matrix: Float32Array }, doc: Size): void {
    const gl = this.gl;
    if (!this.knockoutProgram || !this.backdropFramebuffer) return;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.backdropFramebuffer);
    gl.blitFramebuffer(0, 0, doc.width, doc.height, 0, 0, doc.width, doc.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    const bg = this.knockoutStack[this.knockoutStack.length - 1] ?? null;
    this.bindTarget(target, doc);
    gl.useProgram(this.knockoutProgram);
    gl.disable(gl.BLEND);
    gl.uniformMatrix3fv(this.uKnockoutMatrix, false, target.matrix);
    gl.uniform1f(this.uKnockoutHasBg, bg ? 1 : 0);
    gl.uniform1f(this.uKnockoutOpacity, opacity);
    const on = this.regionComposite;
    gl.uniform3f(
      gl.getUniformLocation(this.knockoutProgram, 'u_stageIn'),
      on && this.isStageTexture(cov) ? 1 : 0,
      on && this.backdropTexture && this.isStageTexture(this.backdropTexture) ? 1 : 0,
      on && bg && this.isStageTexture(bg) ? 1 : 0,
    );
    gl.uniform2f(gl.getUniformLocation(this.knockoutProgram, 'u_stageSize'), this.regionStageSize.width, this.regionStageSize.height);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, bg);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.backdropTexture);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, cov);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND);
    gl.useProgram(this.program);
  }

  /**
   * Apply a non-destructive adjustment layer: snapshot the composite-so-far on
   * `target` (the stack below), run the adjustment shader over it, then blend the
   * adjusted result back over the original at the layer's opacity/blend mode
   * (opacity = strength: a lerp toward the filtered look). No-op without an
   * AdjustmentRenderer, an off/empty layer, or a default (screen) target.
   */
  private applyAdjustmentLayer(
    layer: Layer,
    target: { fbo: WebGLFramebuffer | null; matrix: Float32Array },
    doc: PaintDocument,
  ): void {
    if (!this.adjust || !layer.adjustmentKind || !layer.visible || layer.opacity <= 0) return;
    if (!target.fbo) return; // can't read back the default framebuffer here
    const gl = this.gl;
    const params = layer.adjustmentParams ?? {};
    // Snapshot the lower composite into the backdrop scratch — but only for a
    // filter that actually reads it. This blit is a FULL-DOCUMENT copy per
    // adjustment layer per frame, and a manga page carries 5-15 tone layers; a
    // flat tone and the six procedural generators never sample their source.
    // (Safe because both call sites pass `mask: null`, so the shaders' `keepAt()`
    // is 1 everywhere and the `mix(s, …)` base is unused.)
    if (readsBackdrop(layer.adjustmentKind, params)) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.backdropFramebuffer);
      gl.blitFramebuffer(
        0, 0, doc.width, doc.height, 0, 0, doc.width, doc.height,
        gl.COLOR_BUFFER_BIT, gl.NEAREST,
      );
    }
    // Filter backdrop → content (the adjustment renderer uses its own scratch/VAO).
    this.adjust.apply(
      layer.adjustmentKind, params,
      this.backdropTexture!, this.contentFramebuffer!, doc, null,
      this.adjustCtx(),
    );
    // Restore our quad VAO, mask the adjusted result (if the layer has a mask),
    // then composite it over the original.
    gl.bindVertexArray(this.vao);
    const masked = this.applyMask(this.contentTexture!, layer, doc);
    this.compositeResult(masked, layer.blendMode, layer.opacity, target, doc, layer.blendIf);
  }

  /** Draw one paint layer (with live-stroke overlay handling) onto a target. */
  private drawLayerOntoTarget(
    layer: Layer,
    target: { fbo: WebGLFramebuffer | null; matrix: Float32Array },
    doc: PaintDocument,
    stroke?: ActiveStrokeState,
  ): void {
    const gl = this.gl;
    // An eraser on an alpha-locked layer can't change alpha → no-op (and no
    // preview), so it isn't an "active" stroke for this layer.
    const activeAny =
      stroke && stroke.layerId === layer.id && this.mergedLayerId !== layer.id && !(layer.alphaLock && stroke.erase);
    // Styled layer: resolve the content exactly as the plain paths below would
    // (live stroke, erase, alpha lock, mask edit), then draw the styles around
    // it and composite the result once with the layer's own mode and opacity —
    // so a Multiply layer multiplies its stroke and shadow too (spec rule 4).
    if (this.styledLayer(layer) && !layer.inheritAlpha) {
      this.ensureStyleField(layer, doc);
      const live = activeAny && !stroke!.maskTarget;
      let content: WebGLTexture;
      if (activeAny && stroke!.maskTarget && this.hasMaskPixels(layer) && layer.maskEnabled !== false) {
        const pmask = this.previewMask(layer, stroke!, doc);
        content = this.applyMaskTex(this.shadedLayerTex(layer, doc), pmask, doc, layer.maskDensity ?? 1, this.vectorMaskTex(layer, doc));
      } else if (live && layer.alphaLock) {
        content = this.applyMask(this.buildAlphaLockContent(layer, stroke!, doc), layer, doc);
      } else if (live && stroke!.erase) {
        content = this.applyMask(this.combineErasePreview(layer, stroke!, doc), layer, doc);
      } else if (live) {
        content = this.applyMask(this.buildLayerContent(layer, stroke!, doc), layer, doc);
      } else {
        content = this.applyMask(this.shadedLayerTex(layer, doc), layer, doc);
      }
      // An effect with a blend mode needs what's under the layer: copy the
      // target as compositeResult does for an advanced layer mode.
      const backdrop = this.copyBackdrop(layer.styles, target, doc);
      this.compositeResult(this.styledTex(layer, content, doc, backdrop), layer.blendMode, layer.opacity, target, doc, layer.blendIf);
      return;
    }
    // Mask edit in progress on this layer: the live stroke modifies the MASK, not
    // the colour. Composite the layer's own pixels through (mask ⊕ stroke). Only
    // the plain (non-inherit) case is preview-folded; inheritAlpha + mask edit is
    // a rare combo that just shows on lift.
    if (
      activeAny &&
      stroke!.maskTarget &&
      this.hasMaskPixels(layer) &&
      layer.maskEnabled !== false &&
      !layer.inheritAlpha
    ) {
      const pmask = this.previewMask(layer, stroke!, doc);
      const masked = this.applyMaskTex(this.shadedLayerTex(layer, doc), pmask, doc, layer.maskDensity ?? 1, this.vectorMaskTex(layer, doc));
      this.compositeResult(masked, layer.blendMode, layer.opacity, target, doc, layer.blendIf);
      return;
    }
    // For the colour path, a mask-target stroke is NOT an active colour stroke.
    const active = activeAny && !stroke!.maskTarget;
    // Inherit alpha: composite the layer (with its live stroke folded in) masked
    // by the alpha of everything below it in this container.
    if (layer.inheritAlpha) {
      // A styled layer is styled first and the result clipped to the stack,
      // as Photoshop styles a layer inside a clipping mask. The field must be
      // built before the content: both use the mask scratch.
      const styled = this.styledLayer(layer);
      if (styled) this.ensureStyleField(layer, doc);
      let content = this.applyMask(
        this.layerContentTexture(layer, stroke, doc, !!active),
        layer,
        doc,
      );
      if (styled) content = this.styledTex(layer, content, doc, this.copyBackdrop(layer.styles, target, doc));
      this.compositeInheritAlpha(content, layer.blendMode, layer.opacity, target, doc);
      return;
    }
    // Alpha-locked active layer: recolour within the layer's OWN alpha during the
    // live preview too (not only at flatten), else the stroke shows outside the
    // shape until you lift. Build layer+stroke in a scratch where dst = the layer
    // (so dst-alpha is the layer's), then composite that with the layer's mode.
    if (active && layer.alphaLock) {
      const tex = this.applyMask(this.buildAlphaLockContent(layer, stroke, doc), layer, doc);
      this.compositeResult(tex, layer.blendMode, layer.opacity, target, doc, layer.blendIf);
      return;
    }
    // A brush blend mode (e.g. Color Dodge) means the stroke must blend with the
    // layer's own pixels — not the backdrop — so the layer+stroke are resolved
    // into one content texture first, then composited with the layer's own mode.
    const brushMode = active && !stroke.erase && stroke.blendMode !== 'normal';

    // Advanced layer mode (or a brush blend mode) → resolve content, then
    // composite against the backdrop in a shader.
    if (!this.fixedMode(layer.blendMode) || brushMode || !blendIfIsOff(layer.blendIf)) {
      let tex: WebGLTexture;
      if (active && stroke.erase) {
        tex = this.combineErasePreview(layer, stroke, doc);
      } else if (active) {
        tex = this.buildLayerContent(layer, stroke, doc);
      } else {
        tex = this.shadedLayerTex(layer, doc);
      }
      this.compositeResult(this.applyMask(tex, layer, doc), layer.blendMode, layer.opacity, target, doc, layer.blendIf);
      return;
    }

    // Masked layer (normal mode): fold any live stroke into content, multiply by
    // the mask, then composite — skips the two-quad fast path so the mask applies
    // to the live preview too. (Disabled mask → falls through to the fast path.)
    if (this.hasAnyMask(layer)) {
      const content = active
        ? stroke!.erase
          ? this.combineErasePreview(layer, stroke!, doc)
          : this.buildLayerContent(layer, stroke!, doc)
        : this.shadedLayerTex(layer, doc);
      this.compositeResult(this.applyMask(content, layer, doc), layer.blendMode, layer.opacity, target, doc, layer.blendIf);
      return;
    }

    // Fixed-function fast path (normal layer mode, normal/no brush stroke).
    if (active && stroke.erase) {
      const tex = this.combineErasePreview(layer, stroke, doc);
      this.bindTarget(target, doc);
      gl.useProgram(this.program);
      drawBlended(gl, layer.blendMode, () => this.drawQuad(tex, target.matrix, layer.opacity));
      return;
    }
    const layerContent = this.shadedLayerTex(layer, doc); // may rebind FBO
    this.bindTarget(target, doc);
    gl.useProgram(this.program);
    drawBlended(gl, layer.blendMode, () => this.drawQuad(layerContent, target.matrix, layer.opacity));
    if (active) {
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      this.drawQuad(stroke.texture, this.strokeMatrix(stroke, doc, target.matrix), stroke.opacity * layer.opacity);
    }
  }

  /** Composite a finished layer/group/family texture onto `target` with `mode`.
   * Fixed modes blend directly; advanced modes read a backdrop copy in a shader. */
  private compositeResult(
    tex: WebGLTexture,
    mode: BlendMode,
    opacity: number,
    target: { fbo: WebGLFramebuffer | null; matrix: Float32Array },
    doc: PaintDocument,
    blendIf?: BlendIf,
  ): void {
    const gl = this.gl;
    const bif = blendIfIsOff(blendIf) ? undefined : blendIf;
    if (this.fixedMode(mode) && !bif) {
      this.bindTarget(target, doc);
      gl.useProgram(this.program);
      gl.enable(gl.BLEND);
      drawBlended(gl, mode, () => this.drawQuad(tex, target.matrix, opacity));
      return;
    }
    // Copy the current target (backdrop) so the shader can read it, then
    // overwrite the target with the shader-composited result.
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.backdropFramebuffer);
    gl.blitFramebuffer(
      0, 0, doc.width, doc.height, 0, 0, doc.width, doc.height,
      gl.COLOR_BUFFER_BIT, gl.NEAREST,
    );
    this.bindTarget(target, doc);
    gl.useProgram(this.blendProgram);
    usePigmentModel(gl, this.blendProgram, this.pigmentModel);
    gl.disable(gl.BLEND);
    gl.uniformMatrix3fv(this.uBlendMatrix, false, target.matrix);
    gl.uniform1f(this.uBlendOpacity, opacity);
    gl.uniform1f(this.uBlendLinear, isFloatColor(gl) ? this.addModel : 0);
    gl.uniform1f(this.uBlendAlphaLock, 0);
    gl.uniform1i(this.uBlendMode, BLEND_MODE_INDEX[mode === 'pass-through' ? 'normal' : mode] ?? 0);
    this.setBlendIf(bif);
    this.setBlendRegion(tex);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.backdropTexture);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.BLEND);
    gl.useProgram(this.program); // restore for subsequent fixed-path draws
  }

  /** Region uniforms for the blend program (in use): off outside a region
   *  composite. Every blendProgram draw sets this — uniforms persist. */
  private setBlendRegion(src: WebGLTexture | null): void {
    const on = this.regionComposite;
    this.gl.uniform4f(this.uBlendRegion, on ? 1 : 0, on && src && this.isStageTexture(src) ? 1 : 0, this.regionStageSize.width, this.regionStageSize.height);
  }

  /** Blend If uniforms for the blend program (in use); none = off. Every
   *  blendProgram draw sets this — uniforms persist per program. */
  private setBlendIf(b: BlendIf | undefined): void {
    const gl = this.gl;
    gl.uniform1i(this.uBlendIf, b ? 1 : 0);
    if (!b) return;
    const src = new Float32Array(16);
    const dst = new Float32Array(16);
    for (let i = 0; i < 4; i++) {
      const r = b[i] ?? { src: FULL_RANGE, dst: FULL_RANGE };
      src.set(r.src, i * 4);
      dst.set(r.dst, i * 4);
    }
    gl.uniform4fv(this.uBifSrc, src);
    gl.uniform4fv(this.uBifDst, dst);
  }

  /** Layer + live paint stroke composited into the content scratch, the stroke
   * blended with its brush blend mode (the live-preview twin of stroke flatten). */
  private buildLayerContent(
    layer: Layer,
    stroke: ActiveStrokeState,
    doc: PaintDocument,
  ): WebGLTexture {
    const gl = this.gl;
    const layerContent = this.shadedLayerTex(layer, doc); // may rebind FBO
    gl.useProgram(this.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.contentFramebuffer);
    gl.viewport(0, 0, doc.width, doc.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.drawQuad(layerContent, this.docMatrix, 1);
    if (this.fixedMode(stroke.blendMode)) {
      drawBlended(gl, stroke.blendMode, () =>
        this.drawQuad(stroke.texture, this.strokeMatrix(stroke, doc, this.docMatrix), stroke.opacity),
      );
    } else {
      // Advanced brush mode: blend the stroke over the layer-so-far in a shader.
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.contentFramebuffer);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.backdropFramebuffer);
      gl.blitFramebuffer(
        0, 0, doc.width, doc.height, 0, 0, doc.width, doc.height,
        gl.COLOR_BUFFER_BIT, gl.NEAREST,
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.contentFramebuffer);
      gl.viewport(0, 0, doc.width, doc.height);
      gl.useProgram(this.blendProgram);
      usePigmentModel(gl, this.blendProgram, this.pigmentModel);
      gl.disable(gl.BLEND);
      gl.uniformMatrix3fv(this.uBlendMatrix, false, this.docMatrix);
      gl.uniform1f(this.uBlendOpacity, stroke.opacity);
      gl.uniform1f(this.uBlendLinear, isFloatColor(gl) ? this.addModel : 0);
      gl.uniform1f(this.uBlendAlphaLock, 0);
      gl.uniform1i(this.uBlendMode, BLEND_MODE_INDEX[stroke.blendMode] ?? 0);
      this.setBlendIf(undefined);
      this.setBlendRegion(stroke.texture);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, stroke.texture);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.backdropTexture);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.activeTexture(gl.TEXTURE0);
      gl.enable(gl.BLEND);
      gl.useProgram(this.program);
    }
    return this.contentTexture!;
  }

  /** Layer + live stroke, with the stroke masked by the layer's own alpha
   * (preview twin of the alpha-locked flatten). dst here is the layer, so
   * DST_ALPHA = the layer's alpha. A brush blend mode goes through the blend
   * shader (u_alphaLock) so the preview shows the mode the flatten will keep;
   * plain Normal stays on the cheap fixed-function recolour. */
  private buildAlphaLockContent(
    layer: Layer,
    stroke: ActiveStrokeState,
    doc: PaintDocument,
  ): WebGLTexture {
    const gl = this.gl;
    const layerContent = this.shadedLayerTex(layer, doc); // may rebind FBO
    gl.useProgram(this.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.contentFramebuffer);
    gl.viewport(0, 0, doc.width, doc.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.drawQuad(layerContent, this.docMatrix, 1);
    // A sub-rect stroke quad (the wet-sim preview) can't take the shader path —
    // it samples the backdrop at the quad's own uv. Those strokes are always
    // 'normal', so the fixed path below is the only one they need.
    if (stroke.blendMode !== 'normal' && !stroke.rect) {
      this.blendOnto(this.contentFramebuffer!, stroke.texture, doc, stroke.opacity, stroke.blendMode, true);
      gl.useProgram(this.program); // restore for subsequent fixed-path draws
      return this.contentTexture!;
    }
    gl.blendFuncSeparate(gl.DST_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    this.drawQuad(stroke.texture, this.strokeMatrix(stroke, doc, this.docMatrix), stroke.opacity);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return this.contentTexture!;
  }

  /** The active layer's content as a doc-space texture, with the live stroke
   * folded in (respecting alpha-lock / erase / brush blend mode). */
  private layerContentTexture(
    layer: Layer,
    stroke: ActiveStrokeState | undefined,
    doc: PaintDocument,
    active: boolean,
  ): WebGLTexture {
    if (active && layer.alphaLock) return this.buildAlphaLockContent(layer, stroke!, doc);
    if (active && stroke!.erase) return this.combineErasePreview(layer, stroke!, doc);
    if (active) return this.buildLayerContent(layer, stroke!, doc);
    return this.shadedLayerTex(layer, doc);
  }

  /** Inherit alpha: composite `content` onto the target masked by the target's
   * current alpha — the composite of everything below it in this container
   * (the target was cleared transparent, so its alpha is exactly that). The
   * layer's blend mode/opacity still apply over the backdrop. */
  private compositeInheritAlpha(
    content: WebGLTexture,
    mode: BlendMode,
    opacity: number,
    target: { fbo: WebGLFramebuffer | null; matrix: Float32Array },
    doc: PaintDocument,
  ): void {
    const gl = this.gl;
    // backdrop = the below composite (copy the target).
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.backdropFramebuffer);
    gl.blitFramebuffer(
      0, 0, doc.width, doc.height, 0, 0, doc.width, doc.height,
      gl.COLOR_BUFFER_BIT, gl.NEAREST,
    );
    // masked = content × backdrop.alpha, into the family scratch.
    this.bindTarget({ fbo: this.familyFramebuffer, matrix: this.docMatrix }, doc);
    gl.useProgram(this.program);
    gl.enable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.drawQuad(content, this.docMatrix, 1);
    gl.blendFunc(gl.ZERO, gl.SRC_ALPHA); // dst ×= src.alpha (backdrop's coverage)
    this.drawQuad(this.backdropTexture!, this.docMatrix, 1);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // composite the masked layer over the target with its own blend/opacity.
    this.compositeResult(this.familyTexture!, mode, opacity, target, doc);
  }

  /** Draw the active stroke over its layer, picking the blend: alpha-locked
   * layers recolour within existing alpha; `clip` keeps the base's alpha (for a
   * clipped layer); otherwise plain source-over. */
  /**
   * Zoomed out, the stage is composited at ½ or ¼ resolution (lodFactor), and
   * each texture is minified into it on its own. A live stroke drawn over its
   * minified layer is then "average, then merge", while the stroke that lands
   * is "merge, then average" — and the two differ wherever the stroke and the
   * paint under it share fine detail. A grain brush shares it by design (its
   * tooth is fixed to the canvas, so every pass hits the same pores): the
   * preview averaged the pores apart and showed the stroke darker than it
   * landed (artist report 2026-12-22, Pencil at 120 px, a 2-level jump on lift).
   *
   * So merge first, at document resolution, exactly as endStroke flattens
   * (drawTextureOnto, same opacity, mode and alpha lock), and composite the
   * layer from the result: what the stroke shows is what it leaves. Only the
   * area the stroke has touched is redone each frame (`frame.damage`); the
   * rest is the layer copied once when the stroke begins.
   *
   * Left to the old path (stroke over layer): a wet preview (sub-rect), mask
   * painting, a shader-blend brush mode, and a layer with filters or styles —
   * those re-derive from the layer's pixels, which here change every frame.
   */
  private mergeLiveStroke(doc: PaintDocument, stroke: ActiveStrokeState, frame: StageFrame | null): void {
    if (stroke.rect || stroke.maskTarget) return;
    if (!stroke.erase && !this.fixedMode(stroke.blendMode)) return;
    const layer = flattenPaintLayers(doc.layers).find((l) => l.id === stroke.layerId);
    if (!layer || (layer.alphaLock && stroke.erase)) return;
    if (activeFilters(layer).length || this.styledLayer(layer)) return;
    const pair = this.strokeMerge.get();
    if (!pair) return;
    const gl = this.gl;
    const size = { width: doc.width, height: doc.height };
    const whole = { x: 0, y: 0, width: doc.width, height: doc.height };
    // Same stroke, same layer, same texture (an idle release or a resize
    // reallocates it empty): only the stroke's area needs redoing.
    const same =
      !!stroke.key && this.mergeOf?.key === stroke.key && this.mergeOf.layerId === layer.id && this.mergeOf.texture === pair.texture;
    const area = same && frame?.damage ? frame.damage : whole;
    if (area.width <= 0 || area.height <= 0) {
      this.mergedLayerId = layer.id;
      return;
    }
    // The layer's own pixels into the area (replace, not blend)...
    const src = this.layerSource(layer);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, pair.framebuffer);
    gl.viewport(0, 0, doc.width, doc.height);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(area.x, area.y, area.width, area.height);
    gl.disable(gl.BLEND);
    this.drawQuad(src, DOC_SPACE_MATRIX, 1);
    gl.enable(gl.BLEND);
    // ...then the stroke over them, the way endStroke lands it.
    const mode = stroke.erase ? 'erase' : stroke.blendMode;
    this.drawTextureOnto(pair.framebuffer, stroke.texture, size, stroke.opacity, mode, 0, 0, layer.alphaLock);
    gl.disable(gl.SCISSOR_TEST);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.mergeOf = stroke.key ? { key: stroke.key, layerId: layer.id, texture: pair.texture } : null;
    this.mergedLayerId = layer.id;
  }

  private drawStrokeOver(
    layer: Layer,
    stroke: ActiveStrokeState,
    opacity: number,
    clip: boolean,
    doc: PaintDocument,
  ): void {
    const gl = this.gl;
    if (layer.alphaLock && !stroke.erase) {
      gl.blendFuncSeparate(gl.DST_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    } else if (clip) {
      gl.blendFunc(gl.DST_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    } else {
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    this.drawQuad(stroke.texture, this.strokeMatrix(stroke, doc, this.docMatrix), opacity);
  }

  /** base + clipped layers → family scratch (alpha stays the base's). */
  private buildFamily(
    base: Layer,
    clipped: Layer[],
    doc: PaintDocument,
    stroke?: ActiveStrokeState,
  ): WebGLTexture {
    const gl = this.gl;
    const familyTarget = { fbo: this.familyFramebuffer, matrix: this.docMatrix };
    this.bindTarget(familyTarget, doc);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    // Base at full opacity — the family is drawn at base.opacity by the caller.
    // (Locked-erase is a no-op, so it's not "active".)
    const baseActive =
      stroke && stroke.layerId === base.id && this.mergedLayerId !== base.id && !(base.alphaLock && stroke.erase) && !stroke.maskTarget;
    if (baseActive && stroke.erase) {
      const tex = this.applyMask(this.combineErasePreview(base, stroke, doc), base, doc);
      this.bindTarget(familyTarget, doc);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      this.drawQuad(tex, this.docMatrix, 1);
    } else {
      // Mask the base first (applyMask may rebind the FBO/program), then draw.
      const baseTex = this.maskedContent(base, doc);
      this.bindTarget(familyTarget, doc);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      this.drawQuad(baseTex, this.docMatrix, 1);
      // dst here is the freshly-drawn base, so an alpha-locked stroke clips to
      // the base's own alpha.
      if (baseActive) this.drawStrokeOver(base, stroke, stroke.opacity, false, doc);
    }

    this.drawClipped(clipped, familyTarget, doc, stroke);
    return this.familyTexture!;
  }

  /**
   * A finished base texture + the layers clipped to it → family scratch.
   *
   * The base a clip family hangs off is usually a paint layer, but since
   * v0.179.0 it can also be a GROUP's whole composite (the first of the
   * artist's round-14 asks — Krita and Clip Studio both allow it; Photoshop
   * does not, which is why the workaround was always to duplicate the group's
   * silhouette). Nothing about the clipping rule changes — `src·dstA` keeps the
   * base's alpha either way — only where the base pixels come from, so this is
   * the same loop `buildFamily` runs, fed a texture instead of a layer.
   */
  private buildFamilyOver(
    baseTex: WebGLTexture,
    clipped: Layer[],
    doc: PaintDocument,
    stroke?: ActiveStrokeState,
  ): WebGLTexture {
    const gl = this.gl;
    const familyTarget = { fbo: this.familyFramebuffer, matrix: this.docMatrix };
    this.bindTarget(familyTarget, doc);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.enable(gl.BLEND);
    // Base at full opacity — the caller composites the family at the group's.
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.drawQuad(baseTex, this.docMatrix, 1);
    this.drawClipped(clipped, familyTarget, doc, stroke);
    return this.familyTexture!;
  }

  /** Draw `clipped` over whatever is already in the family scratch, confined
   *  to its alpha. Shared by both family builders. */
  private drawClipped(
    clipped: Layer[],
    familyTarget: { fbo: WebGLFramebuffer | null; matrix: Float32Array },
    doc: PaintDocument,
    stroke?: ActiveStrokeState,
  ): void {
    const gl = this.gl;
    // Clipped layers: src·dstA keeps the base's alpha (true clipping).
    const clipBlend = () => gl.blendFunc(gl.DST_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    for (const layer of clipped) {
      // A clipped adjustment layer filters the family-so-far, staying within the
      // base's alpha (clip-to-layer-below scope) instead of drawing pixels.
      // A clipped FILL layer covers rather than filters, so it composites like a
      // clipped paint layer: render it, mask it, src·dstA over the family.
      if (isAdjustmentLayer(layer) && isFillKind(layer.adjustmentKind)) {
        if (this.adjust && layer.adjustmentKind && layer.visible && layer.opacity > 0 && this.contentFramebuffer) {
          this.adjust.apply(
            layer.adjustmentKind, layer.adjustmentParams ?? {},
            this.familyTexture!, this.contentFramebuffer, doc, null,
            this.adjustCtx(),
          );
          gl.bindVertexArray(this.vao);
          gl.useProgram(this.program);
          const ftex = this.applyMask(this.contentTexture!, layer, doc);
          this.bindTarget(familyTarget, doc);
          gl.enable(gl.BLEND);
          clipBlend();
          this.drawQuad(ftex, this.docMatrix, layer.opacity);
        }
        continue;
      }
      if (isAdjustmentLayer(layer)) {
        if (this.adjust && layer.adjustmentKind && layer.visible && layer.opacity > 0) {
          const clipParams = layer.adjustmentParams ?? {};
          // Always snapshot the family, even for a generator that doesn't read
          // it: the family-before is also what the result mixes back toward.
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.familyFramebuffer);
          gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.backdropFramebuffer);
          gl.blitFramebuffer(
            0, 0, doc.width, doc.height, 0, 0, doc.width, doc.height,
            gl.COLOR_BUFFER_BIT, gl.NEAREST,
          );
          this.adjust.apply(
            layer.adjustmentKind, clipParams,
            this.backdropTexture!, this.contentFramebuffer!, doc, null,
            this.adjustCtx(),
          );
          gl.bindVertexArray(this.vao);
          const mask = this.hasMaskPixels(layer) && layer.maskEnabled !== false ? this.lookMask(layer, doc) : null;
          const vmask = this.vectorMaskTex(layer, doc);
          gl.useProgram(this.clipAdjustProgram);
          const onStage = this.regionComposite;
          gl.uniform4f(
            gl.getUniformLocation(this.clipAdjustProgram, 'u_stage'),
            onStage && this.isStageTexture(this.backdropTexture!) ? 1 : 0,
            onStage && this.isStageTexture(this.contentTexture!) ? 1 : 0,
            this.regionStageSize.width,
            this.regionStageSize.height,
          );
          gl.uniform1f(gl.getUniformLocation(this.clipAdjustProgram, 'u_hasVmask'), vmask ? 1 : 0);
          gl.uniform1f(gl.getUniformLocation(this.clipAdjustProgram, 'u_vmaskStage'), onStage && vmask && this.isStageTexture(vmask) ? 1 : 0);
          gl.activeTexture(gl.TEXTURE3);
          gl.bindTexture(gl.TEXTURE_2D, vmask);
          gl.uniform1f(gl.getUniformLocation(this.clipAdjustProgram, 'u_density'), layer.maskDensity ?? 1);
          gl.uniformMatrix3fv(gl.getUniformLocation(this.clipAdjustProgram, 'u_matrix'), false, this.docMatrix);
          gl.uniform1f(gl.getUniformLocation(this.clipAdjustProgram, 'u_opacity'), layer.opacity);
          gl.uniform1f(gl.getUniformLocation(this.clipAdjustProgram, 'u_hasMask'), mask ? 1 : 0);
          gl.activeTexture(gl.TEXTURE7);
          gl.bindTexture(gl.TEXTURE_2D, mask);
          gl.activeTexture(gl.TEXTURE6);
          gl.bindTexture(gl.TEXTURE_2D, this.contentTexture!);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, this.backdropTexture!);
          gl.bindFramebuffer(gl.FRAMEBUFFER, familyTarget.fbo);
          gl.viewport(0, 0, doc.width, doc.height);
          gl.disable(gl.BLEND);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          gl.enable(gl.BLEND);
          gl.useProgram(this.program);
        }
        continue;
      }
      // Keyframed motion: the layer moves inside the shape it is clipped to.
      const mo = this.motionOf(layer);
      if (mo) {
        if (mo.opacity <= 0) continue;
        const tex = this.movedPicture([layer], 0, 1, mo, this.docMatrix, doc, stroke);
        this.bindTarget(familyTarget, doc);
        gl.useProgram(this.program);
        gl.enable(gl.BLEND);
        clipBlend();
        this.drawQuad(tex, this.docMatrix, mo.opacity);
        continue;
      }
      const active =
        stroke && stroke.layerId === layer.id && this.mergedLayerId !== layer.id && !(layer.alphaLock && stroke.erase) && !stroke.maskTarget;
      if (active && stroke.erase) {
        const tex = this.applyMask(this.combineErasePreview(layer, stroke, doc), layer, doc);
        this.bindTarget(familyTarget, doc);
        clipBlend();
        this.drawQuad(tex, this.docMatrix, layer.opacity);
        continue;
      }
      const ctex = this.maskedContent(layer, doc);
      this.bindTarget(familyTarget, doc);
      clipBlend();
      this.drawQuad(ctex, this.docMatrix, layer.opacity);
      if (active) this.drawStrokeOver(layer, stroke, stroke.opacity * layer.opacity, true, doc);
    }
  }

  /**
   * Group children → this depth's group scratch (may use the family scratch
   * inside). Re-entrant: a child group recurses here at depth+1 and gets its
   * own scratch, so the two composites never share a framebuffer.
   */
  private buildGroup(
    group: LayerGroup,
    doc: PaintDocument,
    stroke?: ActiveStrokeState,
    /** A child to leave out: a panel's border, drawn after the clip. */
    skip: LayerNode | null = null,
  ): WebGLTexture {
    const gl = this.gl;
    const slot = this.groupSlot(this.groupDepth, doc);
    this.groupDepth++;
    try {
      const groupTarget = { fbo: slot.fbo, matrix: this.docMatrix };
      this.bindTarget(groupTarget, doc);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      // A TRACK group draws only the sheet covering the current column; its
      // other sheets are other moments in time, not layers stacked underneath.
      const sheetId = this.animPass?.sheets?.get(group.id);
      const all = sheetId ? sheetFamily(group.children, sheetId) : group.children;
      const children = skip ? all.filter((c) => c !== skip) : all;
      this.knockoutStack.push(null); // a hole in an isolated group shows what is under the group
      this.compositeNodes(children, groupTarget, doc, false, stroke);
      return slot.tex;
    } finally {
      this.knockoutStack.pop();
      this.groupDepth--;
    }
  }

  /**
   * A Pass Through group: its children composite straight onto `target`. At
   * 100% that is the whole job. Below it, Photoshop fades between the backdrop
   * and the result, so the backdrop is copied into this depth's group scratch
   * first (nested groups take deeper slots, and the children's own blends use
   * the shared backdrop copy, not this one) and drawn back over the result at
   * 1 − opacity: out = backdrop·(1 − o) + result·o.
   */
  private passThroughGroup(
    group: LayerGroup,
    target: { fbo: WebGLFramebuffer | null; matrix: Float32Array },
    doc: PaintDocument,
    stroke?: ActiveStrokeState,
  ): void {
    const gl = this.gl;
    const sheetId = this.animPass?.sheets?.get(group.id);
    const children = sheetId ? sheetFamily(group.children, sheetId) : group.children;
    // A knockout child reveals what is under the group: that is the target
    // as it stands now, so it is copied even at full opacity.
    const knocks = children.some((c) => !isGroup(c) && c.knockout);
    if (group.opacity >= 1 && !knocks) {
      this.compositeNodes(children, target, doc, false, stroke);
      return;
    }
    const slot = this.groupSlot(this.groupDepth, doc);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, slot.fbo);
    gl.blitFramebuffer(0, 0, doc.width, doc.height, 0, 0, doc.width, doc.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    this.groupDepth++;
    this.knockoutStack.push(slot.tex);
    try {
      this.compositeNodes(children, target, doc, false, stroke);
    } finally {
      this.knockoutStack.pop();
      this.groupDepth--;
    }
    if (group.opacity >= 1) return;
    this.bindTarget(target, doc);
    gl.useProgram(this.program);
    gl.enable(gl.BLEND);
    gl.blendColor(0, 0, 0, 1 - group.opacity);
    gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
    this.drawQuad(slot.tex, target.matrix, 1);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /**
   * Erase preview: (layer − stroke) into the content scratch.
   *
   * It must be a scratch at the *render* resolution: zoomed past 125% the
   * display composites ss× the document (see `render`), and `doc` here is that
   * supersampled size. This used to draw into the engine's doc-sized stroke
   * scratch with an ss× viewport, so only a 1/ss corner of the layer landed and
   * got stretched over the whole layer: the drawing vanished for as long as the
   * eraser was down (artist feedback round 30).
   */
  private combineErasePreview(
    layer: Layer,
    stroke: ActiveStrokeState,
    doc: PaintDocument,
  ): WebGLTexture {
    const gl = this.gl;
    const layerContent = this.shadedLayerTex(layer, doc); // may rebind FBO
    gl.useProgram(this.program);
    gl.enable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.contentFramebuffer);
    gl.viewport(0, 0, doc.width, doc.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.drawQuad(layerContent, this.docMatrix, 1);
    gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
    this.drawQuad(stroke.texture, this.strokeMatrix(stroke, doc, this.docMatrix), stroke.opacity);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return this.contentTexture!;
  }

  /**
   * Composite a doc-space `texture` over a framebuffer's own pixels through the
   * blend shader: the framebuffer is copied to the backdrop, then overwritten
   * with the shader's result. `alphaLock` keeps the framebuffer's alpha and
   * confines the paint to it. Doc-aligned, full-quad only — the shader samples
   * the backdrop at the quad's uv, so an offset or sub-rect quad would misalign.
   * Leaves the quad VAO bound and `blendProgram` current, like the other
   * shader-blend helpers; a caller that hands control back to the browser
   * unbinds, one that keeps drawing (applyMask, compositeResult) does not.
   */
  private blendOnto(
    framebuffer: WebGLFramebuffer,
    texture: WebGLTexture,
    target: Size,
    opacity: number,
    mode: BlendMode,
    alphaLock: boolean,
    blendIf?: BlendIf,
    dither?: StrokeDither,
  ): void {
    const gl = this.gl;
    const backdrop = this.backdropFor(target);
    // A dithered flatten touches only the stroke's box: the scissor limits
    // the backdrop copy and the pass to it (a whole 18 MP layer per stroke
    // otherwise).
    if (dither) {
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(dither.rect.x, dither.rect.y, dither.rect.width, dither.rect.height);
    }
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, backdrop.fbo);
    gl.blitFramebuffer(
      0, 0, target.width, target.height, 0, 0, target.width, target.height,
      gl.COLOR_BUFFER_BIT, gl.NEAREST,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, target.width, target.height);
    gl.useProgram(this.blendProgram);
    usePigmentModel(gl, this.blendProgram, this.pigmentModel);
    gl.disable(gl.BLEND);
    gl.uniformMatrix3fv(this.uBlendMatrix, false, this.docMatrix);
    gl.uniform1f(this.uBlendOpacity, opacity);
    gl.uniform1f(this.uBlendLinear, isFloatColor(gl) ? this.addModel : 0);
    gl.uniform1f(this.uBlendAlphaLock, alphaLock ? 1 : 0);
    gl.uniform1i(this.uBlendMode, BLEND_MODE_INDEX[mode === 'pass-through' ? 'normal' : mode] ?? 0);
    this.setBlendIf(blendIfIsOff(blendIf) ? undefined : blendIf);
    this.setBlendRegion(texture);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, backdrop.tex);
    if (dither) {
      gl.uniform1f(this.uBlendDither, 1);
      gl.uniform1ui(this.uBlendDitherSeed, dither.seed >>> 0);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (dither) {
      gl.uniform1f(this.uBlendDither, 0);
      gl.disable(gl.SCISSOR_TEST);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.BLEND);
  }

  /**
   * Draw a document-oriented texture onto a framebuffer (stroke flatten,
   * merge-down, thumbnails, move preview). `target` is the framebuffer's
   * pixel size; 'erase' is dest-out; offset translates in target pixels.
   */
  /**
   * Bake `content` onto `framebuffer` the way `layer` shows it: its mask (with
   * density and feather), opacity, blend mode and Blend If — what Merge Down
   * needs to keep the merged result looking like the two layers did. The
   * target is the backdrop (Blend If's Underlying reads the layer below).
   */
  drawWithLayerLook(framebuffer: WebGLFramebuffer, content: WebGLTexture, layer: Layer, doc: Size): void {
    const gl = this.gl;
    // Document resolution: the scratches may be sized for a supersampled
    // display (doc × ss), and a doc-res pass would read a corner of them.
    this.currentSS = 1;
    this.ensureScratches(doc);
    gl.bindVertexArray(this.vao);
    const masked = this.applyMask(content, layer, doc);
    this.blendOnto(framebuffer, masked, doc, layer.opacity, layer.blendMode, false, layer.blendIf);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  drawTextureOnto(
    framebuffer: WebGLFramebuffer,
    texture: WebGLTexture,
    target: Size,
    opacity: number,
    mode: BlendMode | 'erase',
    offsetX = 0,
    offsetY = 0,
    alphaLock = false,
    dither?: StrokeDither,
  ): void {
    const gl = this.gl;
    // A float stroke flattened onto an 8-bit layer in Normal (v0.255.3): the
    // shader path, so the result can be dithered before it is rounded. Same
    // math as the fixed-function source-over below (W3C over with B = Cs).
    if (dither && mode === 'normal' && offsetX === 0 && offsetY === 0) {
      this.blendOnto(framebuffer, texture, target, opacity, mode, alphaLock, undefined, dither);
      gl.bindVertexArray(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return;
    }
    // Alpha (transparency) lock + a brush blend mode (Multiply, Color Dodge, …):
    // the fixed-function recolour below can only lerp, so it used to flatten
    // every locked stroke as Normal — the mode was silently dropped, which is
    // exactly what an artist glazing inside a shape notices first. Take the
    // shader path instead and let it do both (u_alphaLock).
    if (alphaLock && mode !== 'erase' && mode !== 'normal' && offsetX === 0 && offsetY === 0) {
      this.blendOnto(framebuffer, texture, target, opacity, mode, true);
      gl.bindVertexArray(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return;
    }
    // Alpha (transparency) lock: recolour only where the layer already has
    // alpha and never change that alpha. Premultiplied:
    //   rgb = src·dstA + dst·(1−srcA),  a = dstA
    if (alphaLock && mode !== 'erase') {
      gl.useProgram(this.program);
      gl.bindVertexArray(this.vao);
      gl.enable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.viewport(0, 0, target.width, target.height);
      gl.blendFuncSeparate(gl.DST_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      const m =
        offsetX === 0 && offsetY === 0
          ? DOC_SPACE_MATRIX
          : new Float32Array([
              2, 0, 0,
              0, 2, 0,
              (2 * offsetX) / target.width - 1, (2 * offsetY) / target.height - 1, 1,
            ]);
      this.drawQuad(texture, m, opacity);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // restore default
      gl.bindVertexArray(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return;
    }
    // Advanced blend mode (no offset): composite `texture` over the framebuffer's
    // current pixels in a shader, reading a backdrop copy. Used by stroke flatten
    // when the brush paints through a mode like Color Dodge.
    if (mode !== 'erase' && !this.fixedMode(mode) && offsetX === 0 && offsetY === 0) {
      this.blendOnto(framebuffer, texture, target, opacity, mode, false);
      gl.bindVertexArray(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return;
    }
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, target.width, target.height);
    const matrix =
      offsetX === 0 && offsetY === 0
        ? DOC_SPACE_MATRIX
        : new Float32Array([
            2, 0, 0,
            0, 2, 0,
            (2 * offsetX) / target.width - 1, (2 * offsetY) / target.height - 1, 1,
          ]);
    if (mode === 'erase') {
      gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
      this.drawQuad(texture, matrix, opacity);
    } else drawBlended(gl, mode, () => this.drawQuad(texture, matrix, opacity));
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Draw a texture through a full affine DocTransform (transform preview). */
  drawTextureTransformed(
    framebuffer: WebGLFramebuffer,
    texture: WebGLTexture,
    target: Size,
    t: DocTransform,
  ): void {
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, target.width, target.height);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.drawQuad(texture, docTransformMatrix(target, t), 1);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /**
   * Draw the content texture's bbox region through a 4-corner projective
   * transform (free distort). `uvRect` is the content bbox in texture UV;
   * `clipCorners` are the destination corners in clip space, in unit-square
   * order (0,0),(1,0),(1,1),(0,1). Perspective-correct via the homography +
   * gl_Position.w in DISTORT_VERTEX_SRC.
   */
  drawTextureDistorted(
    framebuffer: WebGLFramebuffer,
    texture: WebGLTexture,
    target: Size,
    uvRect: [number, number, number, number],
    clipCorners: { x: number; y: number }[],
  ): void {
    const gl = this.gl;
    gl.useProgram(this.distortProgram);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, target.width, target.height);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniformMatrix3fv(this.uDistortMatrix, false, quadHomography(clipCorners));
    gl.uniform4f(this.uDistortUvRect, uvRect[0], uvRect[1], uvRect[2], uvRect[3]);
    gl.uniform1f(this.uDistortOpacity, 1);
    gl.uniform1f(this.uDistortMaskMode, 0);
    gl.uniform1f(this.uDistortGray, 0);
    gl.uniform1f(this.uDistortOetf, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /**
   * Draw a texture multiplied by the selection mask (keepSelected=true) or
   * its inverse — used to split a layer into selected/unselected halves.
   */
  /**
   * Clip a buffer by a coverage texture: dst *= mask alpha, colour and alpha
   * alike (premultiplied, so the result stays valid). A clipping mask applied
   * to a Brush stroke before it is composited (v0.240.0).
   */
  multiplyByMask(framebuffer: WebGLFramebuffer, mask: WebGLTexture, target: Size): void {
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, target.width, target.height);
    gl.blendFuncSeparate(gl.ZERO, gl.SRC_ALPHA, gl.ZERO, gl.SRC_ALPHA);
    this.drawQuad(mask, DOC_SPACE_MATRIX, 1);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  drawTextureMasked(
    framebuffer: WebGLFramebuffer,
    texture: WebGLTexture,
    target: Size,
    mask: WebGLTexture,
    keepSelected: boolean,
  ): void {
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, target.width, target.height);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, mask);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1f(this.uMaskMode, keepSelected ? 1 : -1);
    this.drawQuad(texture, DOC_SPACE_MATRIX, 1);
    gl.uniform1f(this.uMaskMode, 0);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /**
   * Render the Gradient tool's ramp into a doc-sized target: `shape` maps each
   * pixel to t, the stops map t to colour (see utils/gradient.ts).
   */
  renderGradientInto(
    framebuffer: WebGLFramebuffer,
    doc: Size,
    a: { x: number; y: number },
    b: { x: number; y: number },
    shape: GradientShape,
    stops: readonly ResolvedStop[],
    mask: WebGLTexture | null,
  ): void {
    const gl = this.gl;
    // Scene-linear docs store linear-light; stop colours arrive sRGB.
    gl.activeTexture(gl.TEXTURE2);
    this.gradientLut = uploadGradientLut(gl, this.gradientLut, stops, isFloatColor(gl));

    gl.useProgram(this.gradientProgram);
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, doc.width, doc.height);
    gl.disable(gl.BLEND);
    gl.uniformMatrix3fv(this.uGradMatrix, false, DOC_SPACE_MATRIX);
    gl.uniform2f(this.uGradA, a.x, a.y);
    gl.uniform2f(this.uGradB, b.x, b.y);
    gl.uniform1i(this.uGradShape, shapeUniform(shape));
    gl.uniform1i(this.uGradLut, 2);
    gl.uniform2f(this.uGradDocSize, doc.width, doc.height);
    gl.uniform1f(this.uGradUseMask, mask ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, mask);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  dispose(): void {
    const gl = this.gl;
    this.freeMotionScratch();
    if (this.regionScratch) {
      gl.deleteTexture(this.regionScratch.tex);
      this.regionScratch = null;
    }
    for (const c of this.maskLookCache.values()) {
      gl.deleteFramebuffer(c.framebuffer);
      gl.deleteTexture(c.texture);
    }
    this.maskLookCache.clear();
    for (const c of this.vectorMaskCache.values()) gl.deleteTexture(c.texture);
    this.vectorMaskCache.clear();
    for (const c of this.vectorMaskStageCache.values()) gl.deleteTexture(c.texture);
    this.vectorMaskStageCache.clear();
    this.stylerInst?.dispose();
    this.releaseLayerCache();
    for (const t of this.paperLookTextures.values()) gl.deleteTexture(t);
    this.paperLookTextures.clear();
    this.paperLook = null;
    for (const c of this.filterCache.values()) {
      gl.deleteFramebuffer(c.framebuffer);
      gl.deleteTexture(c.texture);
    }
    this.filterCache.clear();
    if (this.filterScratch) {
      gl.deleteFramebuffer(this.filterScratch.framebuffer);
      gl.deleteTexture(this.filterScratch.texture);
      this.filterScratch = null;
    }
    gl.deleteProgram(this.program);
    gl.deleteProgram(this.antsProgram);
    gl.deleteProgram(this.gradientProgram);
    if (this.gradientLut) gl.deleteTexture(this.gradientLut);
    gl.deleteProgram(this.blendProgram);
    if (this.knockoutProgram) gl.deleteProgram(this.knockoutProgram);
    gl.deleteProgram(this.checkerProgram);
    gl.deleteProgram(this.srgbDecodeProgram);
    gl.deleteVertexArray(this.vao);
    const free = (t: WebGLTexture | null, f: WebGLFramebuffer | null) => {
      if (f) gl.deleteFramebuffer(f);
      if (t) gl.deleteTexture(t);
    };
    for (const t of Object.values(this.scratch)) t.release();
    this.strokeMerge.release();
    this.mergeOf = null;
    this.freeGroupScratch();
    free(this.stageTexture, this.stageFramebuffer);
    free(this.flatBackdropTexture, this.flatBackdropFramebuffer);
    this.tiles.dispose();
  }

  /**
   * Free working memory unused for `idleMs`: the optional targets and the
   * layer caches. True while anything optional is still allocated (the
   * engine keeps its idle timer running until then).
   */
  releaseIdle(now: number, idleMs: number): boolean {
    for (const t of Object.values(this.scratch)) t.releaseIfIdle(now, idleMs);
    this.strokeMerge.releaseIfIdle(now, idleMs);
    if (!this.strokeMerge.allocated) this.mergeOf = null;
    if ((this.belowCache || this.aboveCache) && now - this.cacheLastUsed > idleMs) this.releaseLayerCache();
    const tiles = this.tiles.releaseIdle(now, idleMs);
    return tiles || Object.values(this.scratch).some((t) => t.allocated) || this.strokeMerge.allocated || !!this.belowCache || !!this.aboveCache;
  }

  /** Bytes the compositor's canvas-sized textures hold right now. */
  residentBytes(): number {
    let bytes = Object.values(this.scratch).reduce((n, t) => n + t.bytes, 0) + this.tiles.bytes + this.strokeMerge.bytes;
    const per = this.scratchSize ? this.scratchSize.width * this.scratchSize.height * this.bytesPerPixel() : 0;
    if (this.stageTexture) bytes += per;
    for (const c of [this.belowCache, this.aboveCache]) if (c) bytes += c.w * c.h * this.bytesPerPixel();
    bytes += this.groupScratch.length * per;
    if (this.reliefTexture) bytes += per;
    return bytes;
  }

  private bytesPerPixel(): number {
    const f = colorFormatOf(this.gl).internalFormat;
    return f === this.gl.RGBA32F ? 16 : f === this.gl.RGBA16F ? 8 : 4;
  }

  /**
   * Whether `mode` can take the fixed-function GL-blend fast path. In a
   * scene-linear (float) doc, multiply/screen must blend in sRGB (the shader
   * path, sRGB-wrapped) to keep their look, and so does add from model 2 on
   * (color/add-model.ts). Normal is correct composited in linear. 8-bit docs keep all four.
   */
  private fixedMode(mode: BlendMode): boolean {
    if (mode === 'pass-through') return true; // on a layer it is Normal
    if (isFloatColor(this.gl)) return mode === 'normal' || (mode === 'add' && this.addModel === 1);
    return FIXED_MODES.has(mode);
  }

  /** Program + VAO must already be bound. */
  /** Matrix for a stroke overlay: doc-aligned strokes use `base` as-is; a
   *  sub-rect texture (wet-rect sim preview) composes a translate/scale in
   *  unit-doc space so the quad covers exactly its rect. Only valid for
   *  fixed-blend draws — the advanced-blend shader samples the backdrop at
   *  the quad's own uv, which a sub-rect quad would misalign (the wet
   *  preview is always 'normal', so it never takes that path). */
  private strokeMatrix(stroke: ActiveStrokeState, renderDoc: Size, base: Float32Array): Float32Array {
    const r = stroke.rect;
    if (!r) return base;
    const doc = this.docPxFor(renderDoc);
    const sx = r.width / doc.width;
    const sy = r.height / doc.height;
    const tx = r.x / doc.width;
    const ty = r.y / doc.height;
    const m = base; // column-major mat3; compose base ∘ (translate·scale)
    const out = new Float32Array(9);
    out[0] = m[0] * sx; out[1] = m[1] * sx; out[2] = m[2] * sx;
    out[3] = m[3] * sy; out[4] = m[4] * sy; out[5] = m[5] * sy;
    out[6] = m[0] * tx + m[3] * ty + m[6];
    out[7] = m[1] * tx + m[4] * ty + m[7];
    out[8] = m[2] * tx + m[5] * ty + m[8];
    return out;
  }

  /**
   * Compose a ghost's out-of-pegs offset onto its draw matrix. The quad is in
   * unit space, so the transform runs: unit → doc px (rotation stays circular
   * on a non-square canvas) → scale/rotate about the centre → back to unit,
   * then the doc-px translation. Display only: the layer's pixels never move.
   */
  private pegMatrix(
    base: Float32Array,
    peg: { dx: number; dy: number; rot: number; scale: number },
    renderDoc: Size,
  ): Float32Array {
    const doc = this.docPxFor(renderDoc);
    const c = Math.cos(peg.rot) * peg.scale;
    const s = Math.sin(peg.rot) * peg.scale;
    const w = doc.width;
    const h = doc.height;
    // Rotate+scale about (0.5, 0.5) with the aspect corrected, in unit space.
    const a = c;
    const b = (s * h) / w;
    const cc = (-s * w) / h;
    const d = c;
    // Column-major mat3: [a, b, 0, cc, d, 0, tx, ty, 1]
    const tx = 0.5 - (a * 0.5 + cc * 0.5) + peg.dx / w;
    const ty = 0.5 - (b * 0.5 + d * 0.5) + peg.dy / h;
    const m = base;
    const out = new Float32Array(9);
    // out = base ∘ M
    out[0] = m[0] * a + m[3] * b;
    out[1] = m[1] * a + m[4] * b;
    out[2] = m[2] * a + m[5] * b;
    out[3] = m[0] * cc + m[3] * d;
    out[4] = m[1] * cc + m[4] * d;
    out[5] = m[2] * cc + m[5] * d;
    out[6] = m[0] * tx + m[3] * ty + m[6];
    out[7] = m[1] * tx + m[4] * ty + m[7];
    out[8] = m[2] * tx + m[5] * ty + m[8];
    return out;
  }

  /** One past the last node of the unit starting at i: a group with the
   *  layers clipped to it, or a base layer with its clip family. */
  private unitEnd(nodes: LayerNode[], i: number): number {
    const node = nodes[i];
    let j = i + 1;
    if (isGroup(node) || !node.clipped) {
      while (j < nodes.length && !isGroup(nodes[j]) && (nodes[j] as Layer).clipped) j++;
    }
    return j;
  }

  private motionSlot(k: number, doc: Size): { tex: WebGLTexture; fbo: WebGLFramebuffer } {
    while (this.motionScratch.length <= k) {
      const tex = createTexture(this.gl, doc.width, doc.height);
      this.motionScratch.push({ tex, fbo: createFramebuffer(this.gl, tex) });
    }
    return this.motionScratch[k];
  }

  /** Free the motion scratches (nothing moves, or the size changed). */
  freeMotionScratch(): void {
    for (const s of this.motionScratch) {
      this.gl.deleteFramebuffer(s.fbo);
      this.gl.deleteTexture(s.tex);
    }
    this.motionScratch = [];
  }

  /** The move to draw a node with now. None on an onion ghost, which shows
   *  the drawing as drawn, nor on an adjustment layer, which has no picture. */
  private motionOf(node: LayerNode): MotionAt | undefined {
    if (!this.animPass || this.animPass.ghosts || node.id === this.motionSource) return undefined;
    const mo = this.animPreview?.motion?.get(node.id);
    return mo && (isGroup(node) || !isAdjustmentLayer(node)) ? mo : undefined;
  }

  /**
   * Draw nodes[i, j) — one unit, at any depth — moved by keyframed motion. The
   * unit composites exactly as it would in place (strokes, masks, styles,
   * clip family, its own opacity), but into a clear scratch; that picture is
   * then moved and blended onto the target with the unit's blend mode and
   * the motion's opacity. Blending into a clear scratch first is what keeps
   * the blend modes right: their shader reads the backdrop at the quad's own
   * coordinates, which a moved quad would not match.
   */
  private drawMovedUnit(
    nodes: LayerNode[],
    i: number,
    j: number,
    mo: MotionAt,
    target: { fbo: WebGLFramebuffer | null; matrix: Float32Array },
    doc: PaintDocument,
    stroke?: ActiveStrokeState,
  ): void {
    const node = nodes[i];
    if (!node.visible || node.opacity <= 0 || mo.opacity <= 0) return;
    if (isGroup(node) && node.children.length === 0) return;
    const tex = this.movedPicture(nodes, i, j, mo, target.matrix, doc, stroke);
    if (!isGroup(node) && node.inheritAlpha) {
      this.compositeInheritAlpha(tex, node.blendMode, mo.opacity, target, doc);
      return;
    }
    const mode = node.blendMode === 'pass-through' ? 'normal' : node.blendMode;
    this.compositeResult(tex, mode, mo.opacity, target, doc);
  }

  /** nodes[i, j) drawn alone and then moved. Valid until the next call. */
  private movedPicture(
    nodes: LayerNode[],
    i: number,
    j: number,
    mo: MotionAt,
    matrix: Float32Array,
    doc: PaintDocument,
    stroke?: ActiveStrokeState,
  ): WebGLTexture {
    const node = nodes[i];
    if (this.motionScratch.length && this.motionScratchSize !== `${doc.width}x${doc.height}`) this.freeMotionScratch();
    this.motionScratchSize = `${doc.width}x${doc.height}`;
    const gl = this.gl;
    const moved = this.motionSlot(0, doc);
    const iso = this.motionSlot(1 + this.motionDepth, doc);
    const clear = (fbo: WebGLFramebuffer) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, doc.width, doc.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    };
    clear(iso.fbo);
    // Alone there is nothing below to take alpha from: that is applied where
    // the moved picture lands.
    const inherits = !isGroup(node) && node.inheritAlpha;
    if (inherits) node.inheritAlpha = false;
    const outer = this.motionSource;
    this.motionSource = node.id;
    this.motionDepth++;
    try {
      this.compositeNodes(nodes, { fbo: iso.fbo, matrix }, doc, false, stroke, i, j);
    } finally {
      this.motionDepth--;
      this.motionSource = outer;
      if (inherits) (node as Layer).inheritAlpha = true;
    }
    // Cleared only now: nodes moved inside this one used it too.
    clear(moved.fbo);
    gl.useProgram(this.program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.drawQuad(iso.tex, this.motionMatrix(matrix, mo, doc), 1);
    return moved.tex;
  }
  private motionScratchSize = '';

  /**
   * base ∘ M, where M moves the unit quad by keyframed motion: rotate and
   * scale about the pivot, then translate, all in document px (so rotation
   * stays circular on a non-square canvas). Display only.
   */
  private motionMatrix(base: Float32Array, mo: MotionAt, renderDoc: Size): Float32Array {
    const { width: w, height: h } = this.docPxFor(renderDoc);
    const c = Math.cos(mo.rot) * mo.scale;
    const s = Math.sin(mo.rot) * mo.scale;
    // In doc px: p' = R·S·(p − pivot) + pivot + d. In unit space u = p / size:
    // u' = D⁻¹ · (that) · D with D = diag(w, h).
    const a = c;
    const b = (s * w) / h;
    const cc = (-s * h) / w;
    const d = c;
    const tx = (mo.px + mo.dx - (c * mo.px - s * mo.py)) / w;
    const ty = (mo.py + mo.dy - (s * mo.px + c * mo.py)) / h;
    const m = base;
    const out = new Float32Array(9);
    out[0] = m[0] * a + m[3] * b;
    out[1] = m[1] * a + m[4] * b;
    out[2] = m[2] * a + m[5] * b;
    out[3] = m[0] * cc + m[3] * d;
    out[4] = m[1] * cc + m[4] * d;
    out[5] = m[2] * cc + m[5] * d;
    out[6] = m[0] * tx + m[3] * ty + m[6];
    out[7] = m[1] * tx + m[4] * ty + m[7];
    out[8] = m[2] * tx + m[5] * ty + m[8];
    return out;
  }

  private drawQuad(texture: WebGLTexture, matrix: Float32Array, opacity: number): void {
    const gl = this.gl;
    if (this.regionComposite) {
      const stage = this.isStageTexture(texture);
      gl.uniform3f(this.uStageUV, stage ? 1 : 0, this.regionStageSize.width, this.regionStageSize.height);
    }
    gl.uniformMatrix3fv(this.uMatrix, false, matrix);
    gl.uniform1f(this.uOpacity, opacity);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /**
   * Convert a freshly-uploaded sRGB texture (an imported image / text raster) to
   * linear-light in place, for scene-linear (float) docs. No-op for 8-bit docs.
   * `framebuffer` must be bound to `texture` (its render target). Uses a transient
   * same-size scratch so it works for any texture size (incl. supersampled text).
   */
  linearizeUpload(framebuffer: WebGLFramebuffer, width: number, height: number): void {
    const gl = this.gl;
    if (!isFloatColor(gl)) return;
    const tmp = createTexture(gl, width, height);
    const tmpFbo = createFramebuffer(gl, tmp);
    // Copy the sRGB upload aside, then decode it back into the target.
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, tmpFbo);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, width, height);
    gl.useProgram(this.srgbDecodeProgram);
    gl.bindVertexArray(this.vao);
    gl.disable(gl.BLEND);
    gl.uniformMatrix3fv(this.uSrgbDecodeMatrix, false, DOC_SPACE_MATRIX);
    gl.uniform2i(this.uSrgbDecodeOrigin, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tmp);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.deleteFramebuffer(tmpFbo);
    gl.deleteTexture(tmp);
  }

  /**
   * Upload `canvas` (an sRGB, non-premultiplied 2D raster) into `rect` of a
   * layer-format texture, leaving the rest of the texture untouched — the
   * damage-rect path for object layers (v0.228.9). 8-bit: one texSubImage2D.
   * Float: the canvas goes into a rect-sized temporary texture and the sRGB
   * decode pass draws it into `framebuffer` with the viewport set to `rect`,
   * instead of a doc-sized copy-and-decode.
   */
  uploadCanvasRegion(
    texture: WebGLTexture,
    framebuffer: WebGLFramebuffer,
    canvas: HTMLCanvasElement | OffscreenCanvas,
    rect: { x: number; y: number; width: number; height: number },
    skip: { x: number; y: number } = { x: 0, y: 0 },
  ): void {
    // `canvas` may be larger than `rect`: the rect.width × rect.height block
    // at `skip` in it is what goes up (WebGL 2 sub-rect upload, UNPACK_SKIP_*).
    const gl = this.gl;
    const fmt = colorFormatOf(gl);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, skip.x);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, skip.y);
    const unskip = () => {
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    };
    if (!isFloatColor(gl)) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, rect.x, rect.y, rect.width, rect.height, gl.RGBA, fmt.type, canvas as TexImageSource);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      unskip();
      gl.bindTexture(gl.TEXTURE_2D, null);
      return;
    }
    let sc = this.regionScratch;
    if (!sc || sc.w < rect.width || sc.h < rect.height) {
      if (sc) gl.deleteTexture(sc.tex);
      const w = Math.max(rect.width, sc?.w ?? 0);
      const h = Math.max(rect.height, sc?.h ?? 0);
      sc = this.regionScratch = { tex: createTexture(gl, w, h), w, h };
    }
    gl.bindTexture(gl.TEXTURE_2D, sc.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, rect.width, rect.height, gl.RGBA, fmt.type, canvas as TexImageSource);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    unskip();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(rect.x, rect.y, rect.width, rect.height);
    gl.useProgram(this.srgbDecodeProgram);
    gl.bindVertexArray(this.vao);
    gl.disable(gl.BLEND);
    gl.uniformMatrix3fv(this.uSrgbDecodeMatrix, false, DOC_SPACE_MATRIX);
    gl.uniform2i(this.uSrgbDecodeOrigin, rect.x, rect.y);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sc.tex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  /** Fill the document quad with an opaque screen-fixed transparency checker. */
  private drawChecker(matrix: Float32Array, square: number): void {
    const gl = this.gl;
    gl.useProgram(this.checkerProgram);
    gl.disable(gl.BLEND); // opaque fill; the stage draws over it next
    gl.uniformMatrix3fv(this.uCheckerMatrix, false, matrix);
    gl.uniform1f(this.uCheckerSquare, Math.max(2, square));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND);
  }
}

/**
 * Fixed-function-expressible blend modes (premultiplied alpha): only
 * normal/add/multiply/screen. Every other mode is composited in a shader (see
 * `compositeResult`), which reads the backdrop. `drawTextureOnto` (merge-down)
 * still only fixed-blends, so an advanced mode falls back to normal there.
 */
/** Does any visible node read the view zoom (an adjustment layer or a smart
 *  filter: screentones follow it)? Part of a cached range's key. */
function rangeReadsZoom(nodes: LayerNode[]): boolean {
  for (const n of nodes) {
    if (!n.visible) continue;
    if (isGroup(n)) {
      if (rangeReadsZoom(n.children)) return true;
    } else if (isAdjustmentLayer(n) || activeFilters(n).length > 0) return true;
  }
  return false;
}

function drawBlended(gl: WebGL2RenderingContext, mode: BlendMode, draw: () => void): void {
  switch (mode) {
    case 'add':
      // Additive (Linear Dodge): add COLOUR, but keep normal over-coverage for
      // ALPHA. Adding alpha too (ONE,ONE) is fine on 8-bit (clamped to 1) but on
      // float buffers it pushes alpha past 1.0 — and the premultiplied composite
      // then divides by that inflated alpha, collapsing glow/fire to dark. So
      // blend RGB additively while compositing alpha normally (stays ≤ 1).
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      break;
    case 'multiply':
      // Two draws, since one blend function cannot say s·d + s·(1−d.a) + d·(1−s.a).
      // First where there is paint below, alpha untouched; then what falls on
      // empty (or part-empty) canvas, which shows the layer's own colour. With
      // the first draw alone the layer vanished there (v0.272.4). Over opaque
      // pixels the second adds zero, so those come out as they always did.
      gl.blendFuncSeparate(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      draw();
      gl.blendFuncSeparate(gl.ONE_MINUS_DST_ALPHA, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      break;
    case 'screen':
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
      break;
    default:
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      break;
  }
  draw();
}

/**
 * Build the column-major mat3 mapping the unit quad to clip space:
 * unit quad → document px → screen CSS px (viewport transform) → clip.
 * Must stay consistent with utils/coords.ts.
 */
function unitQuadToClipMatrix(
  vp: ViewportState,
  view: Size,
  doc: Size,
): Float32Array {
  const cos = Math.cos(vp.rotation);
  const sin = Math.sin(vp.rotation);
  const s = vp.scale;
  // Mirror canvas: F = diag(fx, fy) on the document side (utils/coords.ts).
  const fx = vp.flipX ? -1 : 1;
  const fy = vp.flipY ? -1 : 1;
  const dw = doc.width * fx;
  const dh = doc.height * fy;

  // screen = center + offset + R·s·F·(docPoint − docCenter), docPoint = (u·W, v·H);
  // with dw = fx·W, dh = fy·H that is R·s·(u·dw − dw/2, v·dh − dh/2).
  const a = s * cos * dw;
  const b = -s * sin * dh;
  const tx = view.width / 2 + vp.offsetX - s * (cos * (dw / 2) - sin * (dh / 2));
  const d = s * sin * dw;
  const e = s * cos * dh;
  const ty = view.height / 2 + vp.offsetY - s * (sin * (dw / 2) + cos * (dh / 2));

  // clip.x = 2·screen.x/viewW − 1 ; clip.y = 1 − 2·screen.y/viewH
  const kx = 2 / view.width;
  const ky = 2 / view.height;

  // Column-major.
  return new Float32Array([
    kx * a, -ky * d, 0,
    kx * b, -ky * e, 0,
    kx * tx - 1, 1 - ky * ty, 1,
  ]);
}

/** A 2D canvas for rasterizing vector masks (OffscreenCanvas where there is one). */
function makeCanvas2d(w: number, h: number): { getContext(type: '2d'): unknown } {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/**
 * The document pixels a partial frame's passes read: its scissor box (stage
 * pixels) mapped to document pixels, grown by a sampling margin. At a stage
 * scale other than 1 (level of detail, supersampled text) a stage pixel's
 * LINEAR sample reaches up to one document pixel past its footprint; the
 * margin covers that with room to spare. Passes that read further (blur
 * layers, styles) are inside the box already: it is the reach-grown work box.
 */
export function docRegionOf(box: Rect, ss: number, doc: Size): TileRegion {
  const m = 2 + Math.ceil(1 / ss);
  const x0 = Math.max(0, Math.floor(box.x / ss) - m);
  const y0 = Math.max(0, Math.floor(box.y / ss) - m);
  const x1 = Math.min(doc.width, Math.ceil((box.x + box.width) / ss) + m);
  const y1 = Math.min(doc.height, Math.ceil((box.y + box.height) / ss) + m);
  return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
}

/** A region stage: a doc rect and the stage px per doc px to composite it at. */
export interface RegionStage {
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
  /** Bumped when every region display goes stale (a document resize). */
  epoch?: number;
}

/** The region stage's size in stage px. */
export function regionStageSize(r: RegionStage): { width: number; height: number } {
  return { width: Math.max(1, Math.ceil(r.width * r.scale)), height: Math.max(1, Math.ceil(r.height * r.scale)) };
}

/** Names a region and scale (a region display texture is valid for one). */
export function regionKeyOf(r: RegionStage): string {
  return `${r.x.toFixed(3)},${r.y.toFixed(3)},${r.width.toFixed(3)},${r.height.toFixed(3)}@${r.scale.toFixed(5)}#${r.epoch ?? 0}`;
}

/** Unit quad → the region's place in the document's unit square. */
export function regionToUnitMatrix(r: { x: number; y: number; width: number; height: number }, doc: Size): Float32Array {
  return new Float32Array([r.width / doc.width, 0, 0, 0, r.height / doc.height, 0, r.x / doc.width, r.y / doc.height, 1]);
}

/** a · b for column-major 3×3 matrices. */
export function mulMat3(a: Float32Array, b: Float32Array): Float32Array {
  const o = new Float32Array(9);
  for (let c = 0; c < 3; c++) {
    for (let r = 0; r < 3; r++) {
      let v = 0;
      for (let k = 0; k < 3; k++) v += a[k * 3 + r] * b[c * 3 + k];
      o[c * 3 + r] = v;
    }
  }
  return o;
}
