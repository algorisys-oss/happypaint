import { createProgram, isFloatColor } from '../renderer/gl-utils';
import { SRGB_GLSL } from '../color/color';
import type { BrushTip } from './brush-tips';
import { autoShapeCode } from './brush-tips';
import { GRAIN_FILL_DEFAULT, grainTile, type GrainPattern } from './brush-grain';

/** Grain settings resolved for a draw call. */
export interface GrainDraw {
  pattern: GrainPattern;
  scale: number;
  strength: number;
  /** Turn the grain's tile by this much (radians) — set per stroke by random
   *  grain placement so overlapping strokes don't line their tiles up. */
  rot?: number;
  /** Share of a dab that reaches the tooth's valleys (BrushSettings
   *  grain.fill); absent = GRAIN_FILL_DEFAULT. */
  fill?: number;
}

/**
 * The paint already on the layer being stroked (v0.157.0): its pixels and, when
 * it has any, its impasto height field. Both doc-sized. The paper's tooth is
 * thresholded against this — see the paper pass in the fragment shader.
 */
export interface SurfaceDraw {
  paint: WebGLTexture;
  height: WebGLTexture | null;
}

/**
 * StampRenderer — draws batches of brush stamps (instanced quads with a
 * radial-falloff shader) into a document-space framebuffer (the active-stroke
 * texture). Output is premultiplied alpha, blended "over" so flow accumulates.
 */

// cx, cy, radius, alpha, rotation, aspect, r, g, b, hardness, grainOffX, grainOffY
const FLOATS_PER_INSTANCE = 12;
const MAX_INSTANCES = 1024;

const VERTEX_SRC = `#version 300 es
in vec2 a_corner;             // unit quad corner, (-1,-1)..(1,1)
in vec4 a_inst;               // center.xy (doc px), radius (doc px), alpha
in vec2 a_shape;              // rotation (radians), aspect (minor/major)
in vec3 a_color;              // per-dab rgb (0..1), for colour dynamics
in float a_hardness;          // per-dab edge hardness (auto tips)
in vec2 a_grainOff;           // grain offset (doc px): shifts the tooth to follow the stroke
uniform vec2 u_docSize;
out vec2 v_local;
out float v_alpha;
out vec2 v_maskUv;
out vec2 v_docPos;
out vec3 v_color;
out float v_hardness;
out float v_aa;              // min edge feather in normalized units (radius-aware AA)
out vec2 v_grainOff;
void main() {
  v_local = a_corner;         // falloff stays circular in corner space → ellipse in doc
  v_alpha = a_inst.w;
  v_color = a_color;
  v_hardness = a_hardness;
  v_grainOff = a_grainOff;
  // Area-preserving ellipse: stretch one axis, shrink the other by sqrt(aspect).
  float sc = sqrt(a_shape.y);
  // Radius-aware AA: guarantee ~1.2 doc-px of edge feather regardless of brush
  // size, so small/hard dabs don't alias. Measured on the minor half-extent
  // (radius·sc, the tighter axis); capped at half-radius so a 1-2px dab stays a
  // soft dot rather than vanishing into all-feather. Large brushes → tiny value
  // (the artistic softness dominates), so they're unchanged.
  v_aa = clamp(1.2 / max(1.0, a_inst.z * sc), 0.0, 0.5);
  vec2 scaled = a_corner * vec2(a_inst.z / sc, a_inst.z * sc);
  float c = cos(a_shape.x), s = sin(a_shape.x);
  vec2 rot = vec2(scaled.x * c - scaled.y * s, scaled.x * s + scaled.y * c);
  vec2 pos = a_inst.xy + rot;
  v_maskUv = pos / u_docSize;
  v_docPos = pos;             // doc px, for canvas-fixed grain
  // doc px -> clip; no y-flip (framebuffer textures store doc orientation).
  gl_Position = vec4(pos / u_docSize * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT_SRC = `#version 300 es
precision highp float;
${SRGB_GLSL}
uniform float u_linear;       // 1.0 = scene-linear doc: linearize the brush colour
uniform sampler2D u_mask;
uniform float u_useMask;      // 1.0 = clip stamps to the selection mask
uniform sampler2D u_tip;      // image tip alpha mask (or RGBA colour tip)
uniform float u_tipMode;      // 0 = procedural auto tip, 1 = image tip
uniform float u_tipRGBA;      // 1.0 = colour tip: sample vec4 (rgb=paint, a=coverage)
uniform float u_tipBaked;     // 1.0 = paint the tip's baked colours; 0 = tint to picked colour
uniform float u_tipVariation; // tint mode: how strongly tip value + hue-break enriches the colour
uniform float u_tipLum;       // tint mode: the tip's own mean luminance (its "middle grey")
uniform float u_tipHue;       // recolour a colour tip: hue rotation (fraction of the wheel)
uniform float u_tipSat;       // recolour: saturation multiplier (1 = unchanged)
uniform float u_tipVal;       // recolour: value/brightness multiplier (1 = unchanged)
uniform float u_shape;        // auto tip: 0 circle, 1 gauss, 2 square
uniform sampler2D u_grain;    // tileable grain pattern
uniform float u_grainMode;    // 1.0 = modulate coverage by the grain
uniform float u_grainScale;   // doc px per grain tile
uniform float u_grainStrength;
uniform float u_grainFill;    // relative floor in the valleys (grain.fill)
uniform vec2 u_grainRot;      // (cos, sin) of the grain tile's turn
uniform sampler2D u_maskTip;  // dual-brush mask (a second image tip)
uniform float u_maskMode2;    // 1.0 = carve coverage by the mask tip
uniform float u_maskStrength; // 0..1 blend amount
uniform sampler2D u_paper;    // DOCUMENT paper tooth (canvas-fixed), unit 3
uniform float u_paperMode;    // 1.0 = the document's paper also carves coverage
uniform float u_paperScale;   // doc px per paper tile
uniform float u_paperStrength;
uniform sampler2D u_surface;  // the layer's own pixels (paint already down), unit 6
uniform float u_surfaceMode;  // 1.0 = let the paint underneath fill the tooth
uniform sampler2D u_surfaceH; // the layer's impasto height field, unit 7
uniform float u_surfaceHMode; // 1.0 = the layer carries relief worth sampling
in vec2 v_local;
in float v_alpha;
in vec2 v_maskUv;
in vec2 v_docPos;
in vec3 v_color;
in float v_hardness;
in float v_aa;
in vec2 v_grainOff;
out vec4 outColor;
vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
}
vec3 hsv2rgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}
void main() {
  // Edge transition starts at 'inner': the harder of the artistic softness
  // (v_hardness) and the radius-aware feather floor (keeps about 1px AA on small dabs).
  float inner = min(v_hardness, 1.0 - v_aa);
  float m;
  vec3 tipRgb = vec3(0.0);
  if (u_tipMode > 0.5) {
    vec4 tx = texture(u_tip, v_local * 0.5 + 0.5);
    if (u_tipRGBA > 0.5) { m = tx.a; tipRgb = tx.rgb; } // colour tip
    else { m = tx.r; }                                  // alpha mask
    // Recolour a colour tip (change its baked paint colours): rotate hue and
    // scale saturation/value. Skipped at defaults so the round-trip can't drift.
    if (u_tipRGBA > 0.5 && (u_tipHue != 0.0 || u_tipSat != 1.0 || u_tipVal != 1.0)) {
      vec3 hsv = rgb2hsv(tipRgb);
      hsv.x = fract(hsv.x + u_tipHue);
      hsv.y = clamp(hsv.y * u_tipSat, 0.0, 1.0);
      hsv.z = clamp(hsv.z * u_tipVal, 0.0, 1.0);
      tipRgb = hsv2rgb(hsv);
    }
  } else if (u_shape < 0.5) {
    m = 1.0 - smoothstep(inner, 1.0, length(v_local));            // circle
  } else if (u_shape < 1.5) {
    float d = length(v_local);
    m = d >= 1.0 ? 0.0 : exp(-d * d * mix(2.0, 10.0, v_hardness)); // gaussian
  } else {
    float e = max(abs(v_local.x), abs(v_local.y));
    m = 1.0 - smoothstep(inner, 1.0, e);                          // square
  }
  float a = m * v_alpha;
  a *= mix(1.0, texture(u_mask, v_maskUv).r, u_useMask);
  if (u_maskMode2 > 0.5) {
    // Dual brush: carve coverage with a second tip in dab-local space, so the
    // mask rotates/scales with the stamp (Krita masked-brush).
    float md = texture(u_maskTip, v_local * 0.5 + 0.5).r;
    a *= mix(1.0, md, u_maskStrength);
  }
  if (u_grainMode > 0.5) {
    // Tooth/cutoff: grain is a canvas-fixed height map; coverage is blocked
    // where the height is below a strength-driven threshold. Within ONE
    // stroke blocked pixels stay blocked (that IS the pencil texture), but
    // the block must not be absolute: a hard 0 left the same valley pixels
    // white forever — no amount of scrubbing could fill them (user report:
    // graphite/pencil/6B gaps persist across repeated strokes). The small
    // RELATIVE floor keeps the first pass's tooth (a faint ~12%-of-dab
    // speck) while each further stroke accumulates source-over on the
    // layer, filling the tooth like real graphite being worked in.
    // Subtract the per-dab offset so the tooth can follow the stroke (rolling
    // grain) — zero offset = canvas-fixed paper tooth.
    vec2 gp = v_docPos - v_grainOff;
    gp = vec2(u_grainRot.x * gp.x - u_grainRot.y * gp.y, u_grainRot.y * gp.x + u_grainRot.x * gp.y);
    float g = texture(u_grain, gp / u_grainScale).r;
    a *= max(smoothstep(u_grainStrength - 0.25, u_grainStrength + 0.05, g), u_grainFill);
  }
  if (u_paperMode > 0.5) {
    // DOCUMENT paper (v0.153.0): the surface itself bites every dry mark, so a
    // pencil on Rough breaks up the way it does on real cold-press — Rebelle's
    // behaviour, and what "paper" means to an artist beyond the wet sim.
    //
    // Same tooth/cutoff shape as the brush's own grain above, including the
    // 0.12 relative floor, so the paper stays *workable*: one pass shows the
    // tooth, further passes accumulate source-over and fill it in like graphite
    // being worked into the sheet. An absolute cut would leave valleys white
    // forever (the v0.117 pencil-gap report).
    //
    // ALWAYS canvas-fixed — no grainOff. Rolling tooth is a brush effect; the
    // paper does not travel with the stroke.
    //
    // The two multiply, so a grainy brush on a rough paper is rougher than
    // either alone. That is correct — it is the real-world result — and the
    // engine keeps doc paper strength well below the brush's for that reason.
    //
    // THE BITE FOLLOWS THE PAINT ALREADY THERE (v0.157.0, artist request). A
    // tooth only bites an EMPTY surface: once paint sits in the valleys there is
    // nothing left to break the next stroke up. Before this the tooth cut at
    // full strength forever, so body colour kept picking up canvas-white pits
    // no matter how thick it was laid — patched in v0.156.0 by dropping the
    // thick brushes to paperResponse 0.25, which is a per-brush constant where
    // the truth is per-pixel. Two signals fill the tooth:
    //   height — the impasto field: real thickness, and it accumulates DURING
    //            the stroke, so a loaded daub fills its own tooth as it goes.
    //   alpha  — opacity, weighted lower: an opaque wash covers the sheet
    //            without filling it, so it only softens the bite (a pencil over
    //            a flat fill still finds tooth), while relief closes it.
    float fill = 0.0;
    if (u_surfaceMode > 0.5) {
      fill = texture(u_surface, v_maskUv).a * 0.55;
      if (u_surfaceHMode > 0.5) {
        // Matches the compositor's relief ramp (smoothstep 0.02..0.25): where
        // the height reads as a lit ridge, the tooth is full.
        fill = max(fill, smoothstep(0.02, 0.25, texture(u_surfaceH, v_maskUv).r));
      }
    }
    float bite = u_paperStrength * (1.0 - fill);
    float p = texture(u_paper, v_docPos / u_paperScale).r;
    a *= max(smoothstep(bite - 0.25, bite + 0.05, p), 0.12);
  }
  // Colour (RGBA) tip: either paint the tip's baked paint colours, or use the
  // tip's value + hue-break to enrich the picked colour (thick oil in any hue).
  vec3 base = v_color;
  if (u_tipRGBA > 0.5) {
    if (u_tipBaked > 0.5) {
      base = tipRgb;                                     // Krita-faithful RGBA
    } else {
      float L = dot(tipRgb, vec3(0.299, 0.587, 0.114));  // tip luminance
      // Value: light/dark ridges around the TIP's own mean luminance, so the
      // picked colour keeps its value and only gains the ridge relief. The old
      // 2.0*L assumed a mid-grey tip; the oil daubs average ~0.6, so every
      // colour was pulled toward the tip's warm value and a pale blue or yellow
      // came out dim and washed — "as if the opacity is down" (artist report).
      float rel = clamp(L / max(u_tipLum, 0.05), 0.0, 2.0);
      // Hue-break rides the picked colour's own chroma: a saturated hue carries
      // the loaded-brush warm/cool break well, a pale tint is just muddied by it
      // (the ochre residual turning a light blue grey-green was the same report).
      float mx = max(max(v_color.r, v_color.g), v_color.b);
      float mn = min(min(v_color.r, v_color.g), v_color.b);
      float sat = (mx - mn) / max(mx, 1e-4);
      base = v_color * mix(1.0, rel, u_tipVariation)
             + (tipRgb - vec3(L)) * (u_tipVariation * 0.5 * mix(0.25, 1.0, sat));
      base = clamp(base, 0.0, 1.0);
    }
  }
  // Scene-linear docs store linear-light; the brush colour arrives sRGB-encoded
  // (dynamics/HSV jitter ran in perceptual space), so linearize it here.
  vec3 rgb = u_linear > 0.5 ? srgb2lin(base) : base;
  outColor = vec4(rgb, 1.0) * a; // premultiplied
}`;

export class StampRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly instanceBuffer: WebGLBuffer;
  private readonly uDocSize: WebGLUniformLocation | null;
  private readonly uLinear: WebGLUniformLocation | null;
  private readonly uMask: WebGLUniformLocation | null;
  private readonly uUseMask: WebGLUniformLocation | null;
  private readonly uTip: WebGLUniformLocation | null;
  private readonly uTipMode: WebGLUniformLocation | null;
  private readonly uTipRGBA: WebGLUniformLocation | null;
  private readonly uTipBaked: WebGLUniformLocation | null;
  private readonly uTipVariation: WebGLUniformLocation | null;
  private readonly uTipLum: WebGLUniformLocation | null;
  private readonly uTipHue: WebGLUniformLocation | null;
  private readonly uTipSat: WebGLUniformLocation | null;
  private readonly uTipVal: WebGLUniformLocation | null;
  private readonly uShape: WebGLUniformLocation | null;
  private readonly uGrain: WebGLUniformLocation | null;
  private readonly uGrainMode: WebGLUniformLocation | null;
  private readonly uGrainScale: WebGLUniformLocation | null;
  private readonly uGrainRot: WebGLUniformLocation | null;
  private readonly uGrainStrength: WebGLUniformLocation | null;
  private readonly uGrainFill: WebGLUniformLocation | null;
  private readonly uMaskTip: WebGLUniformLocation | null;
  private readonly uMaskMode2: WebGLUniformLocation | null;
  private readonly uMaskStrength: WebGLUniformLocation | null;
  private readonly uPaper: WebGLUniformLocation | null;
  private readonly uPaperMode: WebGLUniformLocation | null;
  private readonly uPaperScale: WebGLUniformLocation | null;
  private readonly uPaperStrength: WebGLUniformLocation | null;
  private readonly uSurface: WebGLUniformLocation | null;
  private readonly uSurfaceMode: WebGLUniformLocation | null;
  private readonly uSurfaceH: WebGLUniformLocation | null;
  private readonly uSurfaceHMode: WebGLUniformLocation | null;
  /** Lazily-created GL textures for image tips, keyed by tip id. */
  private readonly tipTextures = new Map<string, WebGLTexture>();
  /** Ids of image tips that carry colour (RGBA), learned when first resolved. */
  private readonly colorTipIds = new Set<string>();
  /** Mean luminance of each colour tip (see TipMask.lum), learned on resolve. */
  private readonly tipLums = new Map<string, number>();
  /** Lazily-created GL textures for grain patterns, keyed by pattern id. */
  private readonly grainTextures = new Map<string, WebGLTexture>();

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.program = createProgram(gl, VERTEX_SRC, FRAGMENT_SRC);
    this.uDocSize = gl.getUniformLocation(this.program, 'u_docSize');
    this.uLinear = gl.getUniformLocation(this.program, 'u_linear');
    this.uMask = gl.getUniformLocation(this.program, 'u_mask');
    this.uUseMask = gl.getUniformLocation(this.program, 'u_useMask');
    this.uTip = gl.getUniformLocation(this.program, 'u_tip');
    this.uTipMode = gl.getUniformLocation(this.program, 'u_tipMode');
    this.uTipRGBA = gl.getUniformLocation(this.program, 'u_tipRGBA');
    this.uTipBaked = gl.getUniformLocation(this.program, 'u_tipBaked');
    this.uTipVariation = gl.getUniformLocation(this.program, 'u_tipVariation');
    this.uTipLum = gl.getUniformLocation(this.program, 'u_tipLum');
    this.uTipHue = gl.getUniformLocation(this.program, 'u_tipHue');
    this.uTipSat = gl.getUniformLocation(this.program, 'u_tipSat');
    this.uTipVal = gl.getUniformLocation(this.program, 'u_tipVal');
    this.uShape = gl.getUniformLocation(this.program, 'u_shape');
    this.uGrain = gl.getUniformLocation(this.program, 'u_grain');
    this.uGrainMode = gl.getUniformLocation(this.program, 'u_grainMode');
    this.uGrainScale = gl.getUniformLocation(this.program, 'u_grainScale');
    this.uGrainRot = gl.getUniformLocation(this.program, 'u_grainRot');
    this.uGrainStrength = gl.getUniformLocation(this.program, 'u_grainStrength');
    this.uGrainFill = gl.getUniformLocation(this.program, 'u_grainFill');
    this.uMaskTip = gl.getUniformLocation(this.program, 'u_maskTip');
    this.uMaskMode2 = gl.getUniformLocation(this.program, 'u_maskMode2');
    this.uMaskStrength = gl.getUniformLocation(this.program, 'u_maskStrength');
    this.uPaper = gl.getUniformLocation(this.program, 'u_paper');
    this.uPaperMode = gl.getUniformLocation(this.program, 'u_paperMode');
    this.uPaperScale = gl.getUniformLocation(this.program, 'u_paperScale');
    this.uPaperStrength = gl.getUniformLocation(this.program, 'u_paperStrength');
    this.uSurface = gl.getUniformLocation(this.program, 'u_surface');
    this.uSurfaceMode = gl.getUniformLocation(this.program, 'u_surfaceMode');
    this.uSurfaceH = gl.getUniformLocation(this.program, 'u_surfaceH');
    this.uSurfaceHMode = gl.getUniformLocation(this.program, 'u_surfaceHMode');

    const vao = gl.createVertexArray();
    if (!vao) throw new Error('gl.createVertexArray returned null');
    this.vao = vao;
    gl.bindVertexArray(vao);

    const cornerBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const aCorner = gl.getAttribLocation(this.program, 'a_corner');
    gl.enableVertexAttribArray(aCorner);
    gl.vertexAttribPointer(aCorner, 2, gl.FLOAT, false, 0, 0);

    const instanceBuffer = gl.createBuffer();
    if (!instanceBuffer) throw new Error('gl.createBuffer returned null');
    this.instanceBuffer = instanceBuffer;
    gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, MAX_INSTANCES * FLOATS_PER_INSTANCE * 4, gl.DYNAMIC_DRAW);
    const stride = FLOATS_PER_INSTANCE * 4;
    const aInst = gl.getAttribLocation(this.program, 'a_inst');
    gl.enableVertexAttribArray(aInst);
    gl.vertexAttribPointer(aInst, 4, gl.FLOAT, false, stride, 0);
    gl.vertexAttribDivisor(aInst, 1);
    const aShape = gl.getAttribLocation(this.program, 'a_shape');
    gl.enableVertexAttribArray(aShape);
    gl.vertexAttribPointer(aShape, 2, gl.FLOAT, false, stride, 16);
    gl.vertexAttribDivisor(aShape, 1);
    const aColor = gl.getAttribLocation(this.program, 'a_color');
    gl.enableVertexAttribArray(aColor);
    gl.vertexAttribPointer(aColor, 3, gl.FLOAT, false, stride, 24);
    gl.vertexAttribDivisor(aColor, 1);
    const aHardness = gl.getAttribLocation(this.program, 'a_hardness');
    gl.enableVertexAttribArray(aHardness);
    gl.vertexAttribPointer(aHardness, 1, gl.FLOAT, false, stride, 36);
    gl.vertexAttribDivisor(aHardness, 1);
    const aGrainOff = gl.getAttribLocation(this.program, 'a_grainOff');
    gl.enableVertexAttribArray(aGrainOff);
    gl.vertexAttribPointer(aGrainOff, 2, gl.FLOAT, false, stride, 40);
    gl.vertexAttribDivisor(aGrainOff, 1);

    gl.bindVertexArray(null);
  }

  /**
   * Draw `count` stamps (packed as FLOATS_PER_INSTANCE floats each) into the
   * given framebuffer of size docWidth×docHeight.
   */
  draw(
    framebuffer: WebGLFramebuffer,
    docWidth: number,
    docHeight: number,
    data: Float32Array,
    count: number,
    tip: BrushTip,
    mask: WebGLTexture | null = null,
    wash = false,
    grain: GrainDraw | null = null,
    maskTip: BrushTip | null = null,
    maskStrength = 0,
    useTipColor = false,
    tipRecolor: { hue: number; sat: number; val: number } | null = null,
    /** Document paper tooth (v0.153.0) — null while erasing, see BrushEngine. */
    paper: GrainDraw | null = null,
    /** Paint already on the layer, so the tooth backs off where it's filled
     *  (v0.157.0). Only read by the paper pass; null = bite at full strength. */
    surface: SurfaceDraw | null = null,
  ): void {
    if (count <= 0) return;
    const gl = this.gl;
    const tipTexture = tip.kind === 'image' ? this.resolveTip(tip) : null;
    const tipIsColor = tipTexture != null && this.colorTipIds.has(tip.id);
    const grainTexture = grain ? this.resolveGrain(grain.pattern) : null;
    const paperTexture = paper ? this.resolveGrain(paper.pattern) : null;
    // Dual-brush mask: only image tips carve; reuse the tip-texture cache by id.
    const maskTexture =
      maskTip && maskTip.kind === 'image' && maskStrength > 0 ? this.resolveTip(maskTip) : null;

    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, docWidth, docHeight);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // Wash (non-buildup): take the per-pixel max of the premultiplied stamp and
    // what's already in the stroke buffer, so overlapping stamps cap coverage
    // at the strongest one instead of accumulating. (MAX ignores blendFunc.)
    if (wash) gl.blendEquation(gl.MAX);

    gl.uniform2f(this.uDocSize, docWidth, docHeight);
    gl.uniform1f(this.uLinear, isFloatColor(gl) ? 1 : 0);
    gl.uniform1f(this.uUseMask, mask ? 1 : 0);
    gl.uniform1i(this.uMask, 1);
    gl.uniform1f(this.uTipMode, tipTexture ? 1 : 0);
    gl.uniform1f(this.uTipRGBA, tipIsColor ? 1 : 0);
    gl.uniform1f(this.uTipBaked, tipIsColor && useTipColor ? 1 : 0);
    gl.uniform1f(this.uTipVariation, 0.85);
    gl.uniform1f(this.uTipLum, this.tipLums.get(tip.id) ?? 0.5);
    gl.uniform1f(this.uTipHue, tipRecolor?.hue ?? 0);
    gl.uniform1f(this.uTipSat, tipRecolor?.sat ?? 1);
    gl.uniform1f(this.uTipVal, tipRecolor?.val ?? 1);
    gl.uniform1f(this.uShape, tip.kind === 'auto' ? autoShapeCode(tip.shape) : 0);
    gl.uniform1i(this.uTip, 2);
    gl.uniform1f(this.uGrainMode, grainTexture ? 1 : 0);
    gl.uniform1f(this.uGrainScale, grain ? Math.max(1, grain.scale) : 1);
    gl.uniform1f(this.uGrainStrength, grain ? grain.strength : 0);
    gl.uniform1f(this.uGrainFill, grain?.fill ?? GRAIN_FILL_DEFAULT);
    const grot = grain?.rot ?? 0;
    gl.uniform2f(this.uGrainRot, Math.cos(grot), Math.sin(grot));
    gl.uniform1i(this.uGrain, 3);
    gl.uniform1f(this.uMaskMode2, maskTexture ? 1 : 0);
    gl.uniform1f(this.uMaskStrength, maskStrength);
    gl.uniform1i(this.uMaskTip, 4);
    gl.uniform1f(this.uPaperMode, paperTexture ? 1 : 0);
    gl.uniform1f(this.uPaperScale, paper ? Math.max(1, paper.scale) : 1);
    gl.uniform1f(this.uPaperStrength, paper ? paper.strength : 0);
    gl.uniform1i(this.uPaper, 5);
    // Surface fill (v0.157.0): only meaningful while the paper pass runs, so a
    // null paper means nothing gets bound and the branch stays off.
    const surf = paperTexture ? surface : null;
    gl.uniform1f(this.uSurfaceMode, surf ? 1 : 0);
    gl.uniform1f(this.uSurfaceHMode, surf?.height ? 1 : 0);
    gl.uniform1i(this.uSurface, 6);
    gl.uniform1i(this.uSurfaceH, 7);
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, surf?.height ?? null);
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, surf?.paint ?? null);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, paperTexture);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, maskTexture);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, grainTexture);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, tipTexture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, mask);
    gl.activeTexture(gl.TEXTURE0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuffer);
    for (let offset = 0; offset < count; offset += MAX_INSTANCES) {
      const n = Math.min(MAX_INSTANCES, count - offset);
      gl.bufferSubData(
        gl.ARRAY_BUFFER,
        0,
        data.subarray(offset * FLOATS_PER_INSTANCE, (offset + n) * FLOATS_PER_INSTANCE),
      );
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    }

    if (wash) gl.blendEquation(gl.FUNC_ADD); // restore default for other passes
    // Release the surface samplers (units 6/7) before leaving. Unlike the tip /
    // grain / paper textures these are the layer's OWN paint and height — render
    // TARGETS, not static assets. Left bound, the next draw *into* one of them —
    // endStroke's flatten into `layer.framebuffer`, or heightRenderer.stamp()
    // into the height FBO — is a texture/framebuffer feedback loop, which WebGL
    // rejects with INVALID_OPERATION and silently drops. That is the v0.164.1
    // bug: every brush with `paperResponse > 0` (the whole Sketching set) drew
    // fine into the stroke buffer, then vanished on pointer-up because the
    // flatten never landed.
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /**
   * GPU texture for an image tip plus whether it carries colour — public so the
   * wet mixer can shape its dab with the very same tip (textured blending).
   * Null for auto (procedural) tips, which have no texture to sample.
   */
  tipTexture(tip: BrushTip): { texture: WebGLTexture; rgba: boolean } | null {
    if (tip.kind !== 'image') return null;
    const texture = this.resolveTip(tip);
    return texture ? { texture, rgba: this.colorTipIds.has(tip.id) } : null;
  }

  /** Lazily build (and cache) a texture for an image tip: R8 for a plain alpha
   *  mask, RGBA8 (rgb=paint, a=coverage) for a colour tip (records the id). */
  private resolveTip(tip: Extract<BrushTip, { kind: 'image' }>): WebGLTexture | null {
    const cached = this.tipTextures.get(tip.id);
    if (cached) return cached;
    const gl = this.gl;
    const { size, data, rgb, lum } = tip.generate();
    const tex = gl.createTexture();
    if (!tex) return null;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (rgb) {
      // Interleave the straight rgb + coverage alpha into one RGBA8 texture.
      const rgba = new Uint8Array(size * size * 4);
      for (let i = 0; i < size * size; i++) {
        rgba[i * 4] = rgb[i * 3];
        rgba[i * 4 + 1] = rgb[i * 3 + 1];
        rgba[i * 4 + 2] = rgb[i * 3 + 2];
        rgba[i * 4 + 3] = data[i];
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      this.colorTipIds.add(tip.id);
      if (lum !== undefined) this.tipLums.set(tip.id, lum);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, size, size, 0, gl.RED, gl.UNSIGNED_BYTE, data);
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.tipTextures.set(tip.id, tex);
    return tex;
  }

  /** Lazily build (and cache) a tiling R8 texture for a grain pattern.
   *  Public so the settle pass (wet-engine Phase 0) reuses the same cache. */
  resolveGrain(pattern: GrainPattern): WebGLTexture | null {
    const cached = this.grainTextures.get(pattern.id);
    if (cached) return cached;
    const gl = this.gl;
    const { size, data } = grainTile(pattern);
    const tex = gl.createTexture();
    if (!tex) return null;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, size, size, 0, gl.RED, gl.UNSIGNED_BYTE, data);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    // Physical papers are sized by DPI, so a low-DPI document minifies them:
    // mipmap those. Classic grains keep their exact (non-mipmapped) sampling.
    if (pattern.unitMm) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, pattern.unitMm ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.grainTextures.set(pattern.id, tex);
    return tex;
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this.gl.deleteVertexArray(this.vao);
    this.gl.deleteBuffer(this.instanceBuffer);
    for (const tex of this.tipTextures.values()) this.gl.deleteTexture(tex);
    for (const tex of this.grainTextures.values()) this.gl.deleteTexture(tex);
    this.tipTextures.clear();
    this.tipLums.clear();
    this.grainTextures.clear();
  }
}

export { FLOATS_PER_INSTANCE };
