import { glStep } from '../renderer/gl-trail';
import { createProgram, isFloatColor } from '../renderer/gl-utils';
import { PIGMENT_GLSL, usePigmentModel } from '../color/pigment';
import { SRGB_GLSL } from '../color/color';
import type { Rect } from '../history/history';

/**
 * WetRenderer — wet-engine Phase 1 (docs/wet-engine-spec.md): the persistent
 * wet-layer simulation. Fluid brushes deposit **water + suspended pigment**
 * into a pair of document-sized RGBA16F sim textures; a fixed-timestep tick
 * (driven by the engine) diffuses water, lets suspended pigment bloom through
 * it, evaporates, and **settles** pigment into the layer texture as the water
 * drops — so paint keeps moving after pointer-up and visibly dries.
 *
 * Data (two ping-ponged RGBA16F textures, allocated lazily, freed when dry):
 *  - sim:   r = water amount, g = vorticity ω (curl of the velocity field,
 *           stored for the next step's confinement force), b/a = the
 *           velocity field in px/step (Phase 4 momentum; height lives in its
 *           own document-level texture, see height-renderer.ts).
 *  - color: premultiplied suspended pigment (what is still moving). The layer
 *           texture holds only *settled* paint.
 *
 * Per SIM_DT step, reading the OLD textures for both passes (consistent):
 *  1. settle pass → blends `suspended · dc` into the LAYER (premultiplied
 *     source-over), where dc rises as the neighbourhood's water drops (a
 *     dilated gate — see settleRate) and at the wet front (|∇w| high) — the
 *     classic dried-edge ring, this time from the sim.
 *  2. update pass (MRT, no blending) → new sim + color: water diffuses with a
 *     4-neighbour relaxation and evaporates; pigment diffuses only where the
 *     pair of cells is wet (bloom) and loses the fraction that pass 1 settled.
 *
 * Simulation state is deterministic: no RNG, no wall-clock — the engine
 * records the *number of steps* per frame (like the airbrush records dab
 * counts), so replay reproduces drying pixel-identically.
 *
 * Slice-1 simplifications (tracked in todo.md): pigment MASS moves linearly,
 * while colour mixes through Kubelka–Munk at deposit (dab vs. the wet paint
 * under it) and in the diffusion fold. The settle blend into the layer is
 * plain premultiplied source-over, and the live preview composites as
 * 'normal', so wet paint over previously DRIED paint mixes linearly, not KM.
 * Selection masks don't clip deposits yet.
 *
 * **Wet-rect allocation (v0.133.5):** the sim textures are sized to the wet
 * region, not the document — a small wash on a large canvas no longer costs
 * 4 × doc-sized RGBA16F textures (~61 MB at 1600×1200). The allocation
 * carries a doc-space origin (`ox`, `oy`); dab positions are translated to
 * sim-local on upload (the deposit/drag shaders are unchanged), the settle
 * pass remaps doc uv → sim uv via `u_simRect`, and the update pass anchors
 * its fingering noise to doc space via `u_simOrigin` so the paper pattern
 * survives regrowth. When the session's rect outgrows the allocation
 * (deposits or the per-step spread), a padded, 64-px-quantized replacement
 * is allocated and the old state is blitted across at the origin delta —
 * growth is a pure function of the recorded strokes, so replay is
 * unaffected.
 */

/** Fixed simulation timestep (ms) — must never depend on wall-clock. */
export const SIM_DT_MS = 16;
/** Water clamp: bounds both the shader state and the CPU dryness bookkeeping. */
const WATER_MAX = 2.5;
/** Water lost per step (evaporation). ~1.0 deposit dries in ~5s. */
const EVAP = 0.003;
/**
 * Diffusion rates, per step, toward the 8-tap (1 px + 2 px ring) average.
 * A 4-neighbour kernel moves information ~1 px/step, so visible blooming
 * (σ ≈ 15 px over ~2 s ≈ 125 steps) needs rates near the stability limit AND
 * the wider kernel — timid values spread ~3 px and read as static paint.
 */
const DIFF_W = 0.5;
/** Pigment relaxation where wet, per step (bloom speed). Below the water
 *  rate on purpose: the halo blooms while the stroke core keeps its density
 *  (full-rate relaxation flattens the core and every wash dries washed-out). */
const DIFF_P = 0.55;
/** Base settle fraction per step once water is gone. */
const SETTLE_DRY = 0.06;
/** Settle fraction per step while wet — pigment stays suspended (half-life
 *  ~7 s at full wet) so later strokes can still bloom into it. */
const SETTLE_WET = 0.0015;
/** Extra settle at the wet front (edge darkening). Toned down in v0.129.2:
 *  Phase 4's slope force makes advancing fronts far more common, and 1.5
 *  turned every stalled front into a hard outline. */
const EDGE_SETTLE = 1.0;
/** Dilated-wetness radius (px) for the settle gate: a pixel counts as wet if
 *  anything within this range is wet, so a stroke's barely-wet edge band next
 *  to a still-wet wash keeps its pigment suspended instead of baking a rim. */
const RIM_GATE_R = 8.0;
/** Force-dry rim: density boost at the wet front when the Dry action settles
 *  everything in one pass (the progressive front-vs-body differential that
 *  normally builds the rim never gets to run). Mirrors the Phase-0 settle
 *  shader's edge boost. */
const FORCE_RIM = 0.6;
/**
 * Phase 4 momentum (shallow-water lite; spec §Phase 4). Velocity lives in
 * sim.ba (px/step) and obeys: advect along itself (semi-Lagrangian), then
 * v += (G_TILT·tilt − G_SLOPE·∇w)·wet, then v *= DAMP, clamp to ±V_MAX.
 * Terminal speed under a constant force a is a·DAMP/(1−DAMP): full tilt →
 * 0.08·13.3 ≈ 1.1 px/step on a very wet wash (the force is gated by water
 * depth, so typical washes run slower — near the shipped Phase-2 feel),
 * reached over ~10 steps (washes ramp up); after the force stops the coast
 * distance is v/(1−DAMP) ≈ 10–15 px over ~a quarter second — that lag IS the
 * momentum. The −∇w term is the shallow-water stand-in for Navier–Stokes'
 * pressure: deep water pushes toward shallow, so puddles spread and fresh
 * water shoves into drying washes (backruns); it self-limits as diffusion
 * evens the water out.
 */
const G_TILT = 0.08;
/** Gentler than the v0.129.1 value (0.3): full strength ballooned every
 *  stroke into a scalloped blob whose uniform front dried as a hard outline
 *  (user report). The remaining spread is broken up by FINGER noise below. */
const G_SLOPE = 0.16;
/**
 * Fingering (the todo's "drip fingering", v0.129.2): modulate the flow
 * forces with a static value noise over document position, so fronts advance
 * unevenly and break into organic fingers instead of a mathematically smooth
 * arc — the hard-line antidote AND the classic watercolor look. Position-
 * hash noise is a pure function of the pixel, so replays stay deterministic.
 * Amplitude is the ± swing around 1; cell is the finger wavelength in px.
 */
const FINGER_AMP = 0.65;
const FINGER_CELL = 9.0;
const DAMP = 0.93;
/**
 * Vorticity confinement (Phase-4 follow-up, v0.133.4; Fedkiw's classic
 * trick). Damping + LINEAR backtrace bleed rotational energy out of the
 * velocity field, so stirring wet paint produced straight smears instead of
 * swirls. Each step stores the curl ω = ∂vy/∂x − ∂vx/∂y in the sim's spare
 * g channel (it advects and drags with the paint for free); the next step
 * reads the neighbours' |ω| for its gradient and pushes velocity along
 * N̂ × ω — feeding energy back INTO existing eddies (their centres are |ω|
 * maxima, so the force circulates around them; it's zero wherever the flow
 * has no rotation, leaving quiescent washes and pure tilt flows untouched).
 * One-step-lagged ∇|ω| is the standard formulation; deterministic.
 */
const VORT_EPS = 0.5;
/** Velocity clamp (px/step); also the advection bound the wet rect grows by.
 *  Exported: the engine clamps brush-impulse dab velocities to it. */
export const V_MAX = 2.0;
/**
 * Brush-motion shove (Phase-4 follow-up, v0.133.3) — two coupled terms, both
 * derived from the same per-dab brush-motion vector (recorded stamp geometry
 * only, so replay stays deterministic):
 *
 *  - **Drag**: suspended state under the dab is *displaced* along the brush
 *    motion immediately (semi-Lagrangian pull from upstream, offset scaled by
 *    dab coverage so rims shear naturally and the dab edge has no seam). This
 *    is what makes the shove VISIBLE: the velocity route alone tops out at
 *    V_MAX·(a few damped steps) ≈ a diffuse ~10 px — measured, not enough to
 *    read as "the brush pushed the paint".
 *  - **Velocity impulse**: the field relaxes toward the brush velocity
 *    (clamped to V_MAX), so the pushed paint keeps coasting after the brush
 *    passes and feeds the Phase-4 momentum dynamics.
 *
 * Bounded by construction: drag ≤ the CPU-side per-batch clamp, velocity ≤
 * V_MAX — no runaway, no extra wet-rect growth.
 */
const IMPULSE_K = 0.5;
/** Steps of pure settling after the water bound reaches zero, then force-dry. */
const TAIL_STEPS = 90;
/**
 * Textured paper (v0.135.1, Rebelle-gap study item): the document's paper
 * grain modulates the sim at full paper strength (u_paperStrength scales all
 * three). ABSORB: extra evaporation in the tooth (up to +1.6× where grain=1
 * — washes dry unevenly, the paper shows through). RESIST: water diffuses
 * slower across heavy tooth (up to −50% — blooms advance raggedly).
 * GRAN_SWING: settle-rate swing around the mean (valleys collect pigment,
 * ridges shed it — speckled granulation). Grain is a static doc-anchored
 * tile, so replays stay deterministic.
 */
/** Extra pigment drift on pre-wetted wash paper (wet-in-wet, v0.198.1); see
 *  the update pass. Capped by stability: DIFF_P × (1 + WASH_BLOOM) < 1. */
const WASH_BLOOM = 0.8;
/** Extra deep→shallow push on wash paper, so dropped-in water floods out. */
const WASH_FLOW = 2.0;
/**
 * Paper absorbs (v0.199.0): spreading follows how wet the paper already is.
 * WET_RAMP is the water range over which paper goes from "dry" (water barely
 * crosses into it) to "wet" (flows freely); DRY_ACCEPT is how much a dry
 * pixel still pulls the flow into itself (gravity-driven drips are exempt);
 * on wet paper pigment drift is boosted by up to ×(1 + WET_BLOOM) — capped by
 * stability like WASH_BLOOM — and the deep→shallow push by ×(1 + WET_FLOW).
 */
const WET_RAMP: [number, number] = [0.3, 1.0];
const DRY_ACCEPT = 0.05;
const WET_BLOOM = 0.8;
const WET_FLOW = 3.0;
const PAPER_ABSORB = 1.6;
const PAPER_RESIST = 0.5;
const GRAN_SWING = 1.2;

const QUAD_VERT = `#version 300 es
in vec2 a_corner;
out vec2 v_uv;
void main() {
  v_uv = a_corner * 0.5 + 0.5;
  gl_Position = vec4(a_corner, 0.0, 1.0);
}`;

// ── Deposit: instanced dabs → water (additive) or pigment (source-over) ──
// Two separate draws because the two attachments need different blending.
const DEPOSIT_VERT = `#version 300 es
in vec2 a_corner;              // unit quad
in vec4 a_dab;                 // cx, cy (doc px), radius, amount
in vec4 a_color;               // STRAIGHT pigment rgb, unused w
in vec2 a_gate;                // dry-brush strength, paper-height threshold
in float a_rot;                // tip rotation (radians); 0 for drag/lift
uniform vec2 u_docSize;
out vec2 v_local;
out vec2 v_docUv;
out float v_amount;
out vec4 v_color;
out vec2 v_gate;
out vec2 v_rot;                // cos/sin of a_rot
void main() {
  v_local = a_corner;
  v_rot = vec2(cos(a_rot), sin(a_rot));
  v_amount = a_dab.w;
  v_color = a_color;
  v_gate = a_gate;
  vec2 pos = a_dab.xy + a_corner * a_dab.z;
  v_docUv = pos / u_docSize;
  gl_Position = vec4(pos / u_docSize * 2.0 - 1.0, 0.0, 1.0);
}`;

const DRY_GATE_GLSL = `
uniform vec2 u_docSize;
// Dry brush (v0.195.2): an emptying brush only touches the paper's ridges.
// Height is the document paper grain (high = ridge, as the dry-media tooth
// reads it), doc-anchored like the sim's own paper sampling; smooth paper
// (strength 0) never gates.
uniform sampler2D u_paper;
uniform float u_paperStrength;
uniform float u_paperTexel;
uniform vec2 u_simOrigin;
// The threshold slides in (rather than the gate fading in) so every dense,
// overlapping dab skips the SAME pixels: a partial gate was refilled by the
// ~13 dabs over each pixel and only left speckles.
float dryGate(vec2 docUv, vec2 gate) {
  if (gate.x <= 0.0 || u_paperStrength <= 0.0) return 1.0;
  float h = texture(u_paper, (docUv * u_docSize + u_simOrigin) * u_paperTexel).r;
  float thr = gate.y - 0.6 * (1.0 - gate.x * u_paperStrength);
  return smoothstep(thr - 0.08, thr + 0.08, h);
}
`;

// Brush tip (v0.195.3): live dabs take the brush's own tip — image mask,
// static roundness, rotation — instead of a plain disc. The quad spans the
// tip's long side, so rotating/flattening inside it never clips. Same local
// frame and sampling as the mixer's textured dab (smudge-renderer.ts). Auto
// tips (u_tipMode 0) keep the classic radial falloff, now squashed by
// roundness.
const TIP_GLSL = `
uniform sampler2D u_tip;       // tip mask (R8, or RGBA colour tip: coverage in .a)
uniform float u_tipMode;       // 1.0 = image tip
uniform float u_tipRGBA;
uniform float u_tipRound;      // minor/major, 1 = round
float tipCoverage(vec2 local, vec2 rot, float soft) {
  vec2 tl = vec2(local.x * rot.x + local.y * rot.y, -local.x * rot.y + local.y * rot.x);
  tl.y /= max(u_tipRound, 0.05);
  if (u_tipMode > 0.5) {
    if (abs(tl.x) > 1.0 || abs(tl.y) > 1.0) return 0.0;
    vec4 tx = texture(u_tip, tl * 0.5 + 0.5);
    return u_tipRGBA > 0.5 ? tx.a : tx.r;
  }
  return 1.0 - smoothstep(soft, 1.0, length(tl));
}
`;

const DEPOSIT_WATER_FRAG = `#version 300 es
precision highp float;
in vec2 v_local;
in vec2 v_docUv;
in float v_amount;
in vec4 v_color;
in vec2 v_gate;
in vec2 v_rot;
out vec4 outColor;
${DRY_GATE_GLSL}
${TIP_GLSL}
void main() {
  float cov = tipCoverage(v_local, v_rot, 0.55) * v_amount * dryGate(v_docUv, v_gate);
  // MAX blend, red only (v0.195.2): a dab raises the paper TO its water level.
  // Additive deposits piled up under the dense dab spacing, so every stroke
  // saturated the clamp and a tap barely wet the paper.
  outColor = vec4(cov, 0.0, 0.0, 0.0);
}`;

const DEPOSIT_PIGMENT_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_under;     // suspended colour BEFORE this batch (snapshot)
uniform float u_linear;
in vec2 v_local;
in vec2 v_docUv;
in float v_amount;
in vec4 v_color;
in vec2 v_gate;
in vec2 v_rot;
out vec4 outColor;
${SRGB_GLSL}
${PIGMENT_GLSL}
${DRY_GATE_GLSL}
${TIP_GLSL}
void main() {
  float cov = tipCoverage(v_local, v_rot, 0.45) * v_amount * dryGate(v_docUv, v_gate);
  // KM at deposit: pre-mix the dab's colour with the wet paint already under
  // it, weighted by their masses — painting yellow INTO wet blue makes green
  // right away instead of linearly repainting toward yellow. Dabs then stack
  // source-over as before (within a stroke they share one colour).
  vec3 brush = v_color.rgb;
  vec4 under = texture(u_under, v_docUv);
  if (under.a > 0.001 && cov > 0.0005) {
    vec3 uc = under.rgb / under.a;
    float t = clamp(under.a / (under.a + cov * 2.0), 0.0, 0.9);
    vec3 bW = u_linear > 0.5 ? lin2srgb(brush) : brush;
    vec3 uW = u_linear > 0.5 ? lin2srgb(uc) : uc;
    vec3 m = pigmentMix(bW, uW, t);
    brush = u_linear > 0.5 ? srgb2lin(m) : m;
  }
  outColor = vec4(brush * cov, cov); // premultiplied, source-over blend
}`;

// ── Wash fill (v0.198.0): one band of a bucket wash, after the Watercolor
// Playground's fill pass (MIT). The field (doc px, bbox-sized RGBA16F) holds
// per pixel the distance from the tap (r, −1 outside), to the region's edge
// (g) and a weight (b, soft selection). Pixels between u_from and u_to get
// their share of a ramp that telescopes: over all bands, each pixel ends at
// exactly one coat, however many steps the front took to cross it — no rings.
// Fullscreen quad over the sim, scissored to the field's rect. u_pass 0 =
// water (MAX into red), 1 = pigment (premultiplied source-over, KM pre-mix
// against the snapshot of what was under, like the dab deposit). ──
const WASH_FRAG = `#version 300 es
precision highp float;
uniform highp sampler2D u_field;
uniform ivec4 u_fieldRect;     // x0, y0, w, h (doc px)
uniform sampler2D u_under;     // suspended colour snapshot (pigment pass)
uniform sampler2D u_paper;
uniform float u_paperStrength;
uniform float u_paperTexel;
uniform vec2 u_simOrigin;
uniform vec2 u_simSize;
uniform float u_from;
uniform float u_to;
uniform float u_lead;          // water runs this far ahead of the pigment
uniform float u_soft;          // px of feathering inside the region's edge
uniform float u_pass;
uniform float u_level;         // water level
uniform float u_pigment;       // pigment alpha of one full coat (at the tap)
uniform float u_grade;         // 0 = flat; 1 = fades to nothing at u_maxDist
uniform float u_maxDist;
uniform vec3 u_color;          // straight
uniform float u_linear;
out vec4 outColor;
${SRGB_GLSL}
${PIGMENT_GLSL}
const float WIDTH = 24.0;      // px over which the front ramps up
const float JITTER = 6.0;      // px the paper grain roughens the front
float ramp(float x) { return smoothstep(0.0, 1.0, clamp(x / WIDTH, 0.0, 1.0)); }
void main() {
  vec2 doc = gl_FragCoord.xy - 0.5 + u_simOrigin;
  ivec2 t = ivec2(floor(doc)) - u_fieldRect.xy;
  if (t.x < 0 || t.y < 0 || t.x >= u_fieldRect.z || t.y >= u_fieldRect.w) discard;
  vec4 f = texelFetch(u_field, t, 0);
  if (f.r < 0.0 || f.b <= 0.0) discard;
  float h = u_paperStrength > 0.0 ? texture(u_paper, (doc + 0.5) * u_paperTexel).r : 0.5;
  float r = max(0.0, f.r + (h - 0.5) * JITTER * u_paperStrength);
  float edge = u_soft > 0.0 ? smoothstep(0.0, u_soft, f.g + 0.5) : 1.0;
  float k = edge * f.b;
  if (u_pass < 0.5) {
    float w = ramp(u_to + u_lead - r) * k;
    if (w <= 0.0) discard;
    outColor = vec4(u_level * w, 0.0, 0.0, 0.0);
    return;
  }
  float p = u_pigment * k * (1.0 - u_grade * clamp(r / max(u_maxDist, 1.0), 0.0, 1.0));
  float cNew = p * ramp(u_to - r);
  float cPrev = p * ramp(u_from - r);
  if (cNew <= cPrev) discard;
  // The increment that takes a source-over stack from cPrev to cNew.
  float a = clamp((cNew - cPrev) / max(1.0 - cPrev, 1e-4), 0.0, 1.0);
  vec3 brush = u_color;
  vec4 under = texture(u_under, gl_FragCoord.xy / u_simSize);
  if (under.a > 0.001) {
    vec3 uc = under.rgb / under.a;
    float m = clamp(under.a / (under.a + p * 2.0), 0.0, 0.9);
    vec3 bW = u_linear > 0.5 ? lin2srgb(brush) : brush;
    vec3 uW = u_linear > 0.5 ? lin2srgb(uc) : uc;
    vec3 mixed = pigmentMix(bW, uW, m);
    brush = u_linear > 0.5 ? srgb2lin(mixed) : mixed;
  }
  outColor = vec4(brush * a, a);
}`;

// ── Drag/impulse: dabs shove the wet state along the brush's motion. ──
// Two programs sharing the deposit vertex shader, both reading snapshots (a
// shader can't read its own render target) and rewriting full texels with no
// blending — overlapping dabs in one batch share a stroke and near-identical
// motion, so last-writer-wins applies the shift once per pixel per batch.
// The dab's drag vector (px, per batch) rides the spare instance floats:
// a_dab.w = dx, a_color.w = dy.
const DRAG_SIM_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_under;     // sim snapshot BEFORE this batch
uniform vec2 u_docSize;
in vec2 v_local;
in vec2 v_docUv;
in float v_amount;             // drag.x (px)
in vec4 v_color;               // w = drag.y (px)
out vec4 outColor;
void main() {
  float d = length(v_local);
  float cov = 1.0 - smoothstep(0.55, 1.0, d);
  vec2 drag = vec2(v_amount, v_color.w);
  // Pull water from upstream (coverage-scaled: rims shear, edges stay seamless).
  vec2 suv = v_docUv - drag * cov / u_docSize;
  vec4 shifted = texture(u_under, suv);
  vec4 under = texture(u_under, v_docUv);
  vec2 vel = clamp(drag, vec2(-${V_MAX.toFixed(1)}), vec2(${V_MAX.toFixed(1)}));
  outColor = vec4(shifted.rg, mix(under.ba, vel, ${IMPULSE_K.toFixed(2)} * cov));
}`;

const DRAG_COL_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_under;     // suspended-colour snapshot BEFORE this batch
uniform vec2 u_docSize;
in vec2 v_local;
in vec2 v_docUv;
in float v_amount;             // drag.x (px)
in vec4 v_color;               // w = drag.y (px)
out vec4 outColor;
void main() {
  float d = length(v_local);
  float cov = 1.0 - smoothstep(0.55, 1.0, d);
  vec2 suv = v_docUv - vec2(v_amount, v_color.w) * cov / u_docSize;
  outColor = texture(u_under, suv);
}`;

// ── Re-wet (v0.135.0): a Water dab LIFTS dried paint off the layer back into
// suspension — Rebelle's signature "water re-activates dried paint". Two
// draws per batch, exact mass transfer:
//   lift  → colFbo   += layer(docUv) · L·cov   (additive; premultiplied mass)
//   erase → layer    ×= (1 − L·cov)            (dest-out)
// The settle pass later re-deposits the suspended mass — with blooms, flows
// and edge darkening — so re-wetted paint genuinely *moves*.
const LIFT_VERT = `#version 300 es
in vec2 a_corner;
in vec4 a_dab;                 // cx, cy (SIM-local px), radius, lift L
in vec4 a_color;               // unused
uniform vec2 u_docSize;        // sim allocation size (matches other passes)
uniform vec2 u_simOrigin;      // sim origin in real doc px
uniform vec2 u_realDoc;        // real document size (px)
out vec2 v_local;
out vec2 v_layerUv;
out float v_amount;
void main() {
  v_local = a_corner;
  v_amount = a_dab.w;
  vec2 pos = a_dab.xy + a_corner * a_dab.z;
  v_layerUv = (pos + u_simOrigin) / u_realDoc;
  gl_Position = vec4(pos / u_docSize * 2.0 - 1.0, 0.0, 1.0);
}`;

const LIFT_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_layer;     // settled paint (premultiplied)
in vec2 v_local;
in vec2 v_layerUv;
in float v_amount;
out vec4 outColor;
void main() {
  float d = length(v_local);
  float cov = (1.0 - smoothstep(0.45, 1.0, d)) * v_amount;
  outColor = texture(u_layer, v_layerUv) * cov; // additive: mass enters suspension
}`;

const ERASE_FRAG = `#version 300 es
precision highp float;
in vec2 v_local;
in vec2 v_docUv;
in float v_amount;
in vec4 v_color;
out vec4 outColor;
void main() {
  float d = length(v_local);
  float cov = (1.0 - smoothstep(0.45, 1.0, d)) * v_amount;
  outColor = vec4(0.0, 0.0, 0.0, cov); // dest-out: layer *= (1 − L·cov)
}`;

// ── Shared settle rate (settle + update passes MUST agree, or the mass the
// update pass removes from suspension wouldn't match what the settle pass
// deposited into the layer). Returns vec2(dc, front).
// Textured paper (v0.135.1): granulation lives HERE for the same reason —
// pigment lodging in the paper tooth changes the settle rate, and both
// passes must see the identical rate. Paper is sampled doc-anchored
// (sim px + origin), like the fingering noise. ──
const SETTLE_RATE_GLSL = `
uniform vec2 u_simOrigin;      // sim allocation origin (doc px)
uniform float u_oil;           // 1.0 = LIVE OILS session (viscous, non-drying)
uniform sampler2D u_paper;     // document paper grain tile (R8, REPEAT)
uniform float u_paperStrength; // 0 = smooth paper (sim unchanged)
uniform float u_paperTexel;    // 1 / (grain tile px × scale): doc px → grain uv
float paperAt(vec2 uv, vec2 texel) {
  return texture(u_paper, (uv / texel + u_simOrigin) * u_paperTexel).r;
}
vec2 settleRate(float w, vec2 uv, vec2 texel) {
  float wl = texture(u_sim, uv - vec2(texel.x, 0.0)).r;
  float wr = texture(u_sim, uv + vec2(texel.x, 0.0)).r;
  float wu = texture(u_sim, uv - vec2(0.0, texel.y)).r;
  float wd = texture(u_sim, uv + vec2(0.0, texel.y)).r;
  // Wet → barely settles; dry → settles fast. The wet FRONT (steep water
  // gradient) settles extra: pigment carried outward dries into a dark rim.
  float front = clamp((max(max(wl, wr), max(wu, wd)) - min(min(wl, wr), min(wu, wd))) * 3.0, 0.0, 1.0);
  // Wet-into-wet ridge fix (v0.133.1): gate the rate by the WETTEST water
  // within RIM_GATE_R px, not this pixel's own. A stroke's edge band is
  // locally barely-wet, so per-own-pixel gating settled it at near-dry speed
  // — baking each stroke's rim into the layer seconds before the next
  // overlapping stroke re-wet the area (permanent interior ridges: settled
  // paint never re-suspends). Next to a wet body the band now stays
  // suspended and merges; the rim only forms where the whole neighbourhood
  // dries — the wash's true front, at drying time.
  float wNear = max(w, max(max(wl, wr), max(wu, wd)));
  for (int i = 0; i < 2; i++) {
    vec2 px = texel * (i == 0 ? ${(RIM_GATE_R / 2).toFixed(1)} : ${RIM_GATE_R.toFixed(1)});
    wNear = max(wNear, texture(u_sim, uv + vec2( px.x, 0.0)).r);
    wNear = max(wNear, texture(u_sim, uv + vec2(-px.x, 0.0)).r);
    wNear = max(wNear, texture(u_sim, uv + vec2(0.0,  px.y)).r);
    wNear = max(wNear, texture(u_sim, uv + vec2(0.0, -px.y)).r);
    vec2 d = px * 0.7071;
    wNear = max(wNear, texture(u_sim, uv + d).r);
    wNear = max(wNear, texture(u_sim, uv - d).r);
    wNear = max(wNear, texture(u_sim, uv + vec2( d.x, -d.y)).r);
    wNear = max(wNear, texture(u_sim, uv + vec2(-d.x,  d.y)).r);
  }
  float wetLocal = smoothstep(0.0, 0.35, wNear);
  float dc = mix(${SETTLE_DRY.toFixed(4)}, ${SETTLE_WET.toFixed(4)}, wetLocal);
  // LIVE OILS: nothing bakes while the session is wet — the paint stays fully
  // workable until force-dried (u_force bypasses dc entirely, so 💧 Dry still
  // settles everything).
  dc *= mix(1.0, 0.0, u_oil);
  // Rim forms as the wash DRIES — boosting the front while still wet stamps
  // a dark ring at every mid-stroke pause (patchy strokes, harsh edges).
  dc *= 1.0 + ${EDGE_SETTLE.toFixed(2)} * front * (1.0 - wetLocal);
  // Granulation: heavy pigment lodges in the paper tooth — a signed swing
  // around the average, so valleys (LOW grain; high = ridge, as the dry-media
  // tooth reads it) collect extra pigment and ridges shed it (the speckled
  // wash look). Same rate in both passes by construction. v0.195.3 flipped
  // the sign: it used to settle on the ridges.
  if (u_paperStrength > 0.0) {
    dc *= 1.0 + u_paperStrength * ${GRAN_SWING.toFixed(2)} * (1.0 - paperAt(uv, texel) * 2.0);
  }
  return vec2(clamp(dc, 0.0, 1.0), front);
}`;

// ── Settle: old sim + old color → layer (premultiplied source-over) ──
const SETTLE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_sim;
uniform sampler2D u_color;
uniform vec2 u_texel;
uniform float u_force;         // 1.0 = settle everything now (dry action)
uniform vec2 u_docSize;        // layer target size (doc px)
uniform vec4 u_simRect;        // sim allocation: origin.xy, size.zw (doc px)
in vec2 v_uv;
out vec4 outColor;
${SETTLE_RATE_GLSL}

void main() {
  // The quad is doc-fullscreen (the target is the LAYER); the sim textures
  // cover only u_simRect — remap. The scissor keeps us inside the rect.
  vec2 uv = (v_uv * u_docSize - u_simRect.xy) / u_simRect.zw;
  vec4 col = texture(u_color, uv);
  if (col.a <= 0.0002) discard;
  float w = texture(u_sim, uv).r;
  vec2 sf = settleRate(w, uv, u_texel);
  float dc = max(sf.x, u_force);
  vec4 s = col * dc;
  // Force-dry (💧 Dry / natural session end) settles everything in ONE pass,
  // so the progressive settle differential never builds a rim — recreate it
  // as a density boost at the current wet front. The merged wash dries with
  // one rim at its outer silhouette, matching a natural dry.
  s *= 1.0 + u_force * ${FORCE_RIM.toFixed(2)} * sf.y;
  // Same trick for paper granulation: dc = 1 on force-dry bypasses the
  // settle-rate swing, so recreate the tooth's differential as a one-shot
  // density modulation (valleys collect, ridges shed). Suspension is
  // discarded after a force-dry, so per-pixel conservation isn't at stake —
  // exactly FORCE_RIM's contract.
  s *= 1.0 + u_force * u_paperStrength * ${GRAN_SWING.toFixed(2)} * (1.0 - paperAt(uv, u_texel) * 2.0);
  s = clamp(s, 0.0, 1.0);
  s.rgb = min(s.rgb, vec3(s.a)); // keep premultiplied-valid after the boost
  outColor = s;
}`;

// ── Update: old sim + old color → new sim + new color (MRT, no blending) ──
const UPDATE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_sim;
uniform sampler2D u_color;
uniform vec2 u_texel;
uniform float u_linear;        // 1.0 = scene-linear doc: mix in sRGB to match 8-bit
uniform vec2 u_tilt;           // canvas tilt (unit dir × strength 0..1); (0,0) = flat
// Wash walls (v0.198.0): each wash fill's region carries its own id in a
// doc-sized R8 texture, and nothing — water, pigment, advected paint — crosses
// between pixels of different ids, so a wash dries inside the line art it
// filled instead of bleeding past it. Off (u_wallOn 0) until a session has a
// wash, so ordinary strokes run the exact pre-wash code.
uniform float u_wallOn;
uniform highp sampler2D u_wall;
uniform vec2 u_docPx;
in vec2 v_uv;
layout(location = 0) out vec4 outSim;
layout(location = 1) out vec4 outColor;
${SRGB_GLSL}
${PIGMENT_GLSL}

// Static value noise over document pixels (fingering). Pure function of
// position — no RNG state, so replays stay deterministic.
float hash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
${SETTLE_RATE_GLSL}

vec2 wallInfo(vec2 uv) {
  vec2 d = clamp(floor(uv / u_texel + u_simOrigin), vec2(0.0), u_docPx - 1.0);
  return texelFetch(u_wall, ivec2(d), 0).rg;
}
float wallAt(vec2 uv) { return wallInfo(uv).r; }

void main() {
  vec2 t = u_texel;
  bool walled = u_wallOn > 0.5;
  vec2 wi = walled ? wallInfo(v_uv) : vec2(0.0);
  float wallSelf = wi.r;
  // Only pixels within a few px of a wall boundary (wi.g, precomputed on the
  // CPU) need the careful path; wash interiors run the ordinary sim, so
  // water and colour flow freely inside a wash (v0.198.1).
  bool guard = walled && wi.g > 0.5;
  // Momentum (Phase 4): sim.ba is a velocity field in px/step. Pull the whole
  // state semi-Lagrangian from upstream along it — velocity included, which
  // is the (u·∇)u momentum-advection term. A cell just ahead of a running
  // front holds v≈0 and would never pull the run onward, so adopt the fastest
  // wet 1-px neighbour heading this way (generalizes the Phase-2 fixed-tilt
  // upstream probe to arbitrary flow directions).
  vec2 vTrace = texture(u_sim, v_uv).ba;
  float bestMag = dot(vTrace, vTrace);
  // Element-wise init, not vec2[4](...): Adreno's GLSL compiler rejects local
  // array constructors with "S0032: no default precision" (desktop accepts).
  vec2 dirs[4];
  dirs[0] = vec2(-1.0, 0.0); dirs[1] = vec2(1.0, 0.0);
  dirs[2] = vec2(0.0, -1.0); dirs[3] = vec2(0.0, 1.0);
  for (int i = 0; i < 4; i++) {
    vec4 sn = texture(u_sim, v_uv + dirs[i] * t);
    float m = dot(sn.ba, sn.ba);
    if (m > bestMag && sn.r > 0.05 && dot(sn.ba, -dirs[i]) > 0.2) {
      bestMag = m;
      vTrace = sn.ba;
    }
  }
  // Paper absorbs (v0.199.0): a dry cell barely pulls the flow into itself —
  // water soaks in where it lands, so strokes on dry paper keep their shape.
  float wHere = texture(u_sim, v_uv).r;
  // ...except gravity: on a tilted canvas, flow running downhill breaks
  // through dry paper, so a heavy bead still drips.
  float downhill = dot(vTrace, u_tilt) / max(length(u_tilt), 1e-4);
  float accept = max(smoothstep(${WET_RAMP[0].toFixed(2)}, ${WET_RAMP[1].toFixed(2)}, wHere), smoothstep(0.15, 0.6, downhill));
  vTrace *= mix(${DRY_ACCEPT.toFixed(2)}, 1.0, accept);
  vec2 origin = v_uv - vTrace * t;
  // Never advect paint in from the other side of a wash wall. The sample is
  // bilinear, so all four texels it blends must be on this side.
  if (guard) {
    vec2 c0 = (floor(origin / t - 0.5) + 0.5) * t;
    if (wallAt(c0) != wallSelf || wallAt(c0 + vec2(t.x, 0.0)) != wallSelf ||
        wallAt(c0 + vec2(0.0, t.y)) != wallSelf || wallAt(c0 + t) != wallSelf) origin = v_uv;
  }
  vec4 sim = texture(u_sim, origin);
  vec4 col = texture(u_color, origin);
  float w = sim.r;

  // 8-tap neighbourhood: the 1 px ring plus a 2 px ring (diagonal-ish spread
  // and 2× information speed; a lone 2 px ring would checkerboard-decouple).
  vec2 offs[8]; // element-wise: array constructors fail on Adreno (see dirs)
  offs[0] = vec2(-t.x, 0.0);       offs[1] = vec2(t.x, 0.0);
  offs[2] = vec2(0.0, -t.y);       offs[3] = vec2(0.0, t.y);
  offs[4] = vec2(-2.0 * t.x, 0.0); offs[5] = vec2(2.0 * t.x, 0.0);
  offs[6] = vec2(0.0, -2.0 * t.y); offs[7] = vec2(0.0, 2.0 * t.y);
  // Pigment MASS (alpha) transports linearly — conservation is physical.
  // Pigment COLOUR mixes through Kubelka–Munk, folding each neighbour's
  // arriving mass in SEQUENTIALLY — a seam pixel receiving yellow from one
  // side and blue from the other must KM-mix the pair (green), not mix
  // toward their pre-averaged colour (grey murk). Repeated small-step KM
  // mixing integrates along the K/S path, so the seam blooms green.
  float wFlux = 0.0;     // Σ k·(wn − w): water exchange, dry-paper weighted
  float aNew = col.a;
  vec4 w1px = vec4(0.0); // 1-px ring water (x=left, y=right, z=down, w=up) for ∇w
  vec4 n1[4];            // full 1-px ring sim samples (curl + ∇|ω| below)
  // Running straight colour + mass for the sequential KM fold. Colours are
  // stored in the doc convention (linear for float docs); the KM basis is
  // fit in sRGB, so decode → mix → re-encode (smudge-shader convention).
  vec3 c = col.a > 0.0005 ? col.rgb / col.a : vec3(1.0);
  if (u_linear > 0.5) c = lin2srgb(c);
  float mass = col.a;
  // With walls the taps sit on this pixel's own texel grid (exact texels the
  // wall test can judge); a fractional origin would blend across the wall.
  vec2 tapBase = guard ? v_uv : origin;
  for (int i = 0; i < 8; i++) {
    vec4 snb = texture(u_sim, tapBase + offs[i]);
    vec4 cn = texture(u_color, tapBase + offs[i]);
    // Across a wash wall a neighbour reads as this pixel: no exchange.
    if (guard && wallAt(tapBase + offs[i]) != wallSelf) {
      snb = sim;
      cn = col;
    }
    float wn = snb.r;
    // Water only relaxes between pixels that are both properly wet.
    wFlux += smoothstep(${WET_RAMP[0].toFixed(2)}, ${WET_RAMP[1].toFixed(2)}, min(w, wn)) * (wn - w);
    if (i < 4) { w1px[i] = wn; n1[i] = snb; }
    // Pigment blooms only through water: each exchange is gated by the
    // wetness of the pair, so pigment never crawls across dry paper.
    // Oils don't wick AT ALL: pigment moves by being PUSHED (drag/velocity),
    // never by diffusion — even a few % per step visibly blurs a stroke over
    // seconds of idle sim. Advection still transports it when the field moves.
    float lam = ${DIFF_P.toFixed(3)} * 0.125 * smoothstep(0.0, 0.04, min(w, wn)) * (1.0 - u_oil);
    // Wet-in-wet inside a wash (v0.198.1): on pre-wetted paper pigment
    // drifts faster the deeper the water, so colour dropped into a water wash
    // blooms out softly and stops at the wash's wall. Up to ×${(1 + WASH_BLOOM).toFixed(1)}, which
    // keeps the 8-tap relaxation stable (Σλ = ${DIFF_P} × ${(1 + WASH_BLOOM).toFixed(1)} < 1). Outside washes
    // (wall id 0, or no walls bound) nothing changes.
    if (walled && wallSelf > 0.0) lam *= 1.0 + ${WASH_BLOOM.toFixed(2)} * smoothstep(0.2, 1.5, min(w, wn));
    else lam *= 1.0 + ${WET_BLOOM.toFixed(2)} * smoothstep(0.2, 1.5, min(w, wn));
    aNew += lam * (cn.a - col.a);
    if (cn.a > 0.0005) {
      float inc = lam * cn.a;
      vec3 nc = cn.rgb / cn.a;
      if (u_linear > 0.5) nc = lin2srgb(nc);
      c = mass > 0.0005
        ? pigmentMix(c, nc, clamp(inc / (mass + inc), 0.0, 1.0))
        : nc;
      mass += inc;
    }
  }

  // Water: relax toward the neighbour average, evaporate, clamp.
  // Textured paper: the tooth drinks water (absorption — uneven drying) and
  // resists the flow (diffusion drag). Sampled at THIS pixel (paper is a
  // property of the paper, not the advected parcel). Pigment needs no
  // separate resistance: its exchange is gated by the water it rides on.
  float paper = u_paperStrength > 0.0 ? paperAt(v_uv, u_texel) : 0.5;
  float soak = 1.0 + u_paperStrength * ${PAPER_ABSORB.toFixed(2)} * paper;
  float resist = 1.0 - u_paperStrength * ${PAPER_RESIST.toFixed(2)} * paper;
  // LIVE OILS (u_oil): the medium doesn't evaporate — it stays workable until
  // the artist dries it — and it doesn't self-spread (water diffusion ~0, so
  // no blooms; puddles keep their shape). Paper absorption is moot with
  // evaporation off; granulation still applies at settle time.
  float wNew = w + ${DIFF_W.toFixed(3)} * resist * mix(1.0, 0.06, u_oil) * wFlux * 0.125
             - ${EVAP.toFixed(4)} * soak * (1.0 - u_oil);
  wNew = clamp(wNew, 0.0, ${WATER_MAX.toFixed(1)});

  vec4 colNew;
  if (aNew <= 0.0005) {
    colNew = vec4(0.0);
  } else {
    if (u_linear > 0.5) c = srgb2lin(c);
    colNew = vec4(c * aNew, aNew);
  }

  // Remove the fraction the settle pass just deposited into the layer.
  float dc = settleRate(w, origin, u_texel).x;
  colNew *= 1.0 - dc;

  colNew = clamp(colNew, 0.0, 1.0);
  colNew.rgb = min(colNew.rgb, vec3(colNew.a)); // keep premultiplied-valid

  // Velocity update: advected momentum + forces − damping (constants doc'd
  // at the top). Tilt is gravity; −∇w is the shallow-water pressure term —
  // deep water pushes toward shallow (puddle spreading, backruns). Forces
  // only act on wet paint, and dry(ing) paper sheds its momentum.
  vec2 grad = 0.5 * vec2(w1px.y - w1px.x, w1px.w - w1px.z);
  // Dead-zone the slope force: wet-into-wet boundaries (an overlapping
  // stroke, batch steps inside one stroke) are gentle water steps that must
  // merge seamlessly, not grow pigment ridges — only a genuine wet front
  // (steep ∇w where the wash meets dry paper) should push.
  grad *= smoothstep(0.02, 0.06, length(grad));
  // Fingering: paper resists the flow unevenly, so fronts break into organic
  // fingers instead of drying as one mathematically smooth (hard) outline.
  // Noise is anchored in DOC pixels (sim px + origin): the paper pattern
  // must not shift when the wet-rect allocation grows or between sessions.
  float finger = 1.0 + ${FINGER_AMP.toFixed(2)} * (2.0 * valueNoise((v_uv / u_texel + u_simOrigin) / ${FINGER_CELL.toFixed(1)}) - 1.0);
  // Vorticity confinement: curl of the CURRENT field (stored for next step),
  // force from LAST step's stored ω (sim.g, one-step lag — see VORT_EPS).
  // Offsets: n1[0]=left, n1[1]=right, n1[2]=up (-y), n1[3]=down (+y).
  float curl = 0.5 * ((n1[1].a - n1[0].a) - (n1[3].b - n1[2].b));
  vec2 gradW = 0.5 * vec2(abs(n1[1].g) - abs(n1[0].g), abs(n1[3].g) - abs(n1[2].g));
  vec2 nHat = gradW / (length(gradW) + 0.00001);
  vec2 fVort = ${VORT_EPS.toFixed(2)} * vec2(nHat.y, -nHat.x) * sim.g;
  vec2 vNew = sim.ba;
  // Oils are thick: gravity/tilt barely moves them, the slope force is OFF
  // (an oil stroke's steep water edge must not self-spread — with any slope
  // force the fingering noise sculpts scalloped lumps into idle strokes),
  // fingering is neutralized for the same reason, and momentum bleeds off
  // fast (heavier damping). Paint moves when the brush/air pushes it and
  // stops where it's left; vorticity stays (stirred oils may swirl — it
  // feeds only on existing eddies, so idle paint is untouched).
  float thick = mix(1.0, 0.15, u_oil);
  float fingerEff = mix(finger, 1.0, u_oil);
  // Wet-in-wet inside a wash (v0.198.1): fresh water dropped into a damp wash
  // floods outward, carrying its colour (the bloom). Outside washes: ×1.
  float washFlow = (walled && wallSelf > 0.0) ? ${(1 + WASH_FLOW).toFixed(2)} : ${(1 + WET_FLOW).toFixed(2)};
  vNew += (u_tilt * ${G_TILT.toFixed(3)} * thick - grad * ${G_SLOPE.toFixed(3)} * washFlow * (1.0 - u_oil)) * (smoothstep(0.1, 0.8, w) * fingerEff)
         + fVort * smoothstep(0.1, 0.8, w);
  vNew *= mix(${DAMP.toFixed(3)}, 0.84, u_oil) * smoothstep(0.005, 0.04, wNew);
  vNew = clamp(vNew, vec2(-${V_MAX.toFixed(1)}), vec2(${V_MAX.toFixed(1)}));

  outSim = vec4(wNew, curl, vNew);
  outColor = colNew;
}`;

// ── Wet extent (v0.200.0): one texel per EXTENT_CELL² block of the measured
// rect, 1 where any channel of either ping-pong pair is non-zero. The engine
// shrinks the session rect to these cells (plus the spread since), so a dab
// stops being simulated over canvas it never reached. Exact: an all-zero
// neighbourhood updates to exactly zero (velocity is gated by water, pigment
// under 0.0005 snaps to 0, water clamps at 0), so skipping it changes nothing.
// Both pairs, because the one not written last still holds the step before:
// a cell left out while that copy is non-zero would be read back stale.
const EXTENT_CELL = 16;
const EXTENT_FRAG = `#version 300 es
precision highp float;
uniform highp sampler2D u_s0;
uniform highp sampler2D u_s1;
uniform highp sampler2D u_c0;
uniform highp sampler2D u_c1;
uniform ivec2 u_base;          // measured rect origin, sim texels
uniform ivec2 u_size;          // measured rect size, sim texels
out vec4 o;
void main() {
  ivec2 p0 = u_base + ivec2(gl_FragCoord.xy) * ${EXTENT_CELL};
  ivec2 p1 = min(p0 + ${EXTENT_CELL}, u_base + u_size);
  bool hit = false;
  for (int y = p0.y; y < p1.y && !hit; y++) {
    for (int x = p0.x; x < p1.x; x++) {
      ivec2 p = ivec2(x, y);
      if (any(notEqual(texelFetch(u_s0, p, 0), vec4(0.0))) || any(notEqual(texelFetch(u_s1, p, 0), vec4(0.0))) ||
          any(notEqual(texelFetch(u_c0, p, 0), vec4(0.0))) || any(notEqual(texelFetch(u_c1, p, 0), vec4(0.0)))) {
        hit = true;
        break;
      }
    }
  }
  o = vec4(hit ? 1.0 : 0.0);
}`;

// ── Live preview (v0.195.2): the suspended paint over a faint cool-dark veil
// wherever the paper is wet, so damp paper reads as damp (it lightens again
// as it dries). Display only: the sim state and the layer are untouched. The
// veil is premultiplied, ~12% darker on white, slightly less in blue. ──
const PREVIEW_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_sim;
uniform sampler2D u_color;
uniform float u_veil;          // veil alpha at full wetness (0 = off, e.g. oils)
in vec2 v_uv;
out vec4 outColor;
void main() {
  vec4 col = texture(u_color, v_uv);
  float a = u_veil * smoothstep(0.02, 0.5, texture(u_sim, v_uv).r);
  vec4 veil = vec4(vec3(0.0, 0.08, 0.33) * a, a);
  outColor = col + (1.0 - col.a) * veil;
}`;

/** A wash fill's field, as `washField` builds it (doc px, bbox-sized). */
export interface WashFieldData {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  data: Float32Array;
}

/** One band of a wash fill (see WASH_FRAG). */
export interface WashBand {
  from: number;
  to: number;
  /** Water level (MAX), pigment alpha of one coat, edge feather (px). */
  level: number;
  pigment: number;
  soft: number;
  grade: number;
  maxDist: number;
  /** Straight colour, in the document's colour space. */
  color: [number, number, number];
}

/** One fluid dab (doc px; color premultiplied by nothing — straight rgb). */
export interface WetDab {
  x: number;
  y: number;
  radius: number;
  water: number;
  pigment: number;
  color: [number, number, number];
  /** Brush drag at this dab (px, per batch; the shader clamps the velocity
   *  impulse it derives from this to V_MAX). */
  vx: number;
  vy: number;
  /** Re-wet lift fraction (0 = plain dab): this share of the settled layer
   *  paint under the dab moves back into suspension (see LIFT/ERASE). */
  rewet?: number;
  /** Dry-brush strength (0 = off) and the paper height it must reach. */
  dry?: number;
  grainThr?: number;
  /** Tip rotation (radians, y-down doc space); 0 = unrotated. */
  rot?: number;
  /** Water reaches `halo` × radius (≥ 1); pigment stays at radius. */
  halo?: number;
}

/** The stroke's tip for the deposit passes (see TIP_GLSL). */
export interface WetTip {
  /** Image tip mask, or null for an auto (round) tip. */
  texture: WebGLTexture | null;
  rgba: boolean;
  /** Static roundness, minor/major (1 = round). */
  roundness: number;
}

export class WetRenderer {
  private readonly gl: WebGL2RenderingContext;
  /** RGBA16F renderable? Without it the wet engine is unavailable. */
  readonly supported: boolean;

  private depositWaterProgram!: WebGLProgram;
  private depositPigmentProgram!: WebGLProgram;
  private dragSimProgram!: WebGLProgram;
  private dragColProgram!: WebGLProgram;
  private liftProgram!: WebGLProgram;
  private eraseProgram!: WebGLProgram;
  private settleProgram!: WebGLProgram;
  private updateProgram!: WebGLProgram;
  private previewProgram!: WebGLProgram;
  private washProgram!: WebGLProgram;
  private washLoc: Record<string, WebGLUniformLocation | null> = {};
  /** The active wash fill's field texture + rect (doc px). */
  private wash: { tex: WebGLTexture; x0: number; y0: number; w: number; h: number } | null = null;
  private uPrevSim: WebGLUniformLocation | null = null;
  private uPrevColor: WebGLUniformLocation | null = null;
  private uPrevVeil: WebGLUniformLocation | null = null;
  /** Preview target, sim-sized (reallocated when the sim regrows). */
  private prevTex: WebGLTexture | null = null;
  private prevFbo: WebGLFramebuffer | null = null;
  private prevW = 0;
  private prevH = 0;
  private quadVao!: WebGLVertexArrayObject;
  private dabVao!: WebGLVertexArrayObject;
  /** Own VAOs for the drag passes — attribute locations are per-program, and
   *  piling more programs' attribs onto the shared dabVao risks an index
   *  collision silently corrupting another pass's layout. */
  private dragSimVao!: WebGLVertexArrayObject;
  private dragColVao!: WebGLVertexArrayObject;
  private liftVao!: WebGLVertexArrayObject;
  private eraseVao!: WebGLVertexArrayObject;
  private dabBuffer!: WebGLBuffer;

  private uWaterDoc: WebGLUniformLocation | null = null;
  private uPigDoc: WebGLUniformLocation | null = null;
  private uPigUnder: WebGLUniformLocation | null = null;
  private uPigLinear: WebGLUniformLocation | null = null;
  /** Paper uniforms of the two deposit programs (dry-brush gate). */
  private depositPaperLocs: {
    program: WebGLProgram;
    paper: WebGLUniformLocation | null;
    strength: WebGLUniformLocation | null;
    texel: WebGLUniformLocation | null;
    origin: WebGLUniformLocation | null;
    tip: WebGLUniformLocation | null;
    tipMode: WebGLUniformLocation | null;
    tipRGBA: WebGLUniformLocation | null;
    tipRound: WebGLUniformLocation | null;
  }[] = [];
  private uDragSimDoc: WebGLUniformLocation | null = null;
  private uDragSimUnder: WebGLUniformLocation | null = null;
  private uDragColDoc: WebGLUniformLocation | null = null;
  private uDragColUnder: WebGLUniformLocation | null = null;
  private uLiftDoc: WebGLUniformLocation | null = null;
  private uLiftOrigin: WebGLUniformLocation | null = null;
  private uLiftRealDoc: WebGLUniformLocation | null = null;
  private uLiftLayer: WebGLUniformLocation | null = null;
  private uEraseDoc: WebGLUniformLocation | null = null;
  private uSetSim: WebGLUniformLocation | null = null;
  private uSetOrigin: WebGLUniformLocation | null = null;
  private uSetPaper: WebGLUniformLocation | null = null;
  private uSetPaperStrength: WebGLUniformLocation | null = null;
  private uSetPaperTexel: WebGLUniformLocation | null = null;
  private uUpdPaper: WebGLUniformLocation | null = null;
  private uUpdPaperStrength: WebGLUniformLocation | null = null;
  private uUpdPaperTexel: WebGLUniformLocation | null = null;
  /** LIVE OILS session mode (viscous, non-drying update pass). */
  private oilMode = false;
  private uUpdOil: WebGLUniformLocation | null = null;
  private uUpdWallOn: WebGLUniformLocation | null = null;
  private uUpdWall: WebGLUniformLocation | null = null;
  private uUpdDocPx: WebGLUniformLocation | null = null;
  /** Wash walls: doc-sized R8 region ids (0 = no wash), CPU mirror + texture.
   *  Allocated by the session's first wash, freed with the session. */
  private wallTex: WebGLTexture | null = null;
  private wallCpu: Uint8Array | null = null;
  private wallBand: Uint8Array | null = null;
  private wallNext = 1;
  private uSetOil: WebGLUniformLocation | null = null;
  /** Document paper (null = smooth: strength 0 + 1×1 fallback bound). */
  private paperTex: WebGLTexture | null = null;
  private paperStrength = 0;
  private paperTexel = 1;
  private fallbackPaper: WebGLTexture | null = null;
  private uSetColor: WebGLUniformLocation | null = null;
  private uSetTexel: WebGLUniformLocation | null = null;
  private uSetForce: WebGLUniformLocation | null = null;
  private uSetDoc: WebGLUniformLocation | null = null;
  private uSetRect: WebGLUniformLocation | null = null;
  private uUpdSim: WebGLUniformLocation | null = null;
  private uUpdColor: WebGLUniformLocation | null = null;
  private uUpdTexel: WebGLUniformLocation | null = null;
  private uUpdLinear: WebGLUniformLocation | null = null;
  private uUpdTilt: WebGLUniformLocation | null = null;
  private uUpdOrigin: WebGLUniformLocation | null = null;
  private tiltX = 0;
  private tiltY = 0;
  /** Scene-linear (float) document — KM mixing sRGB-wraps to match 8-bit. */
  private readonly linearDocs: boolean;

  // Ping-pong state; [cur] is canonical between ticks.
  private simTex: (WebGLTexture | null)[] = [null, null];
  private colTex: (WebGLTexture | null)[] = [null, null];
  private simFbo: (WebGLFramebuffer | null)[] = [null, null];
  private colFbo: (WebGLFramebuffer | null)[] = [null, null];
  private mrtFbo: (WebGLFramebuffer | null)[] = [null, null];
  private cur = 0;
  /** Sim allocation size (px) — the WET RECT's size, not the document's. */
  private width = 0;
  private height = 0;
  /** Sim allocation origin in doc px. */
  private ox = 0;
  private oy = 0;
  /** Document size (growth clamp), remembered from ensure(). */
  private docW = 0;
  private docH = 0;

  // Wet-extent measurement (EXTENT_FRAG): built on first use, read back
  // through a pixel-pack buffer behind a fence so the step never stalls.
  private extentProgram: WebGLProgram | null = null;
  private extentLoc: Record<string, WebGLUniformLocation | null> = {};
  private extentTex: WebGLTexture | null = null;
  private extentFbo: WebGLFramebuffer | null = null;
  private extentW = 0;
  private extentH = 0;
  private extentPbo: WebGLBuffer | null = null;
  private extentPending: { sync: WebGLSync; rect: Rect; cw: number; ch: number } | null = null;

  private static readonly DAB_FLOATS = 11; // cx, cy, radius, amount, r, g, b, pad, dry, grainThr, rot
  private static readonly DAB_BATCH = 256;
  private dabData = new Float32Array(WetRenderer.DAB_BATCH * WetRenderer.DAB_FLOATS);

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.supported = !!gl.getExtension('EXT_color_buffer_float');
    this.linearDocs = isFloatColor(gl);
    if (!this.supported) return;

    this.depositWaterProgram = createProgram(gl, DEPOSIT_VERT, DEPOSIT_WATER_FRAG);
    this.depositPigmentProgram = createProgram(gl, DEPOSIT_VERT, DEPOSIT_PIGMENT_FRAG);
    this.dragSimProgram = createProgram(gl, DEPOSIT_VERT, DRAG_SIM_FRAG);
    this.dragColProgram = createProgram(gl, DEPOSIT_VERT, DRAG_COL_FRAG);
    this.liftProgram = createProgram(gl, LIFT_VERT, LIFT_FRAG);
    this.eraseProgram = createProgram(gl, DEPOSIT_VERT, ERASE_FRAG);
    this.settleProgram = createProgram(gl, QUAD_VERT, SETTLE_FRAG);
    this.updateProgram = createProgram(gl, QUAD_VERT, UPDATE_FRAG);
    this.previewProgram = createProgram(gl, QUAD_VERT, PREVIEW_FRAG);
    this.washProgram = createProgram(gl, QUAD_VERT, WASH_FRAG);
    for (const n of ['u_field', 'u_fieldRect', 'u_under', 'u_paper', 'u_paperStrength', 'u_paperTexel',
      'u_simOrigin', 'u_simSize', 'u_from', 'u_to', 'u_lead', 'u_soft', 'u_pass', 'u_level', 'u_pigment',
      'u_grade', 'u_maxDist', 'u_color', 'u_linear']) {
      this.washLoc[n] = gl.getUniformLocation(this.washProgram, n);
    }
    this.uPrevSim = gl.getUniformLocation(this.previewProgram, 'u_sim');
    this.uPrevColor = gl.getUniformLocation(this.previewProgram, 'u_color');
    this.uPrevVeil = gl.getUniformLocation(this.previewProgram, 'u_veil');
    this.uWaterDoc = gl.getUniformLocation(this.depositWaterProgram, 'u_docSize');
    this.uPigDoc = gl.getUniformLocation(this.depositPigmentProgram, 'u_docSize');
    this.uPigUnder = gl.getUniformLocation(this.depositPigmentProgram, 'u_under');
    this.uPigLinear = gl.getUniformLocation(this.depositPigmentProgram, 'u_linear');
    this.depositPaperLocs = [this.depositWaterProgram, this.depositPigmentProgram].map((program) => ({
      program,
      paper: gl.getUniformLocation(program, 'u_paper'),
      strength: gl.getUniformLocation(program, 'u_paperStrength'),
      texel: gl.getUniformLocation(program, 'u_paperTexel'),
      origin: gl.getUniformLocation(program, 'u_simOrigin'),
      tip: gl.getUniformLocation(program, 'u_tip'),
      tipMode: gl.getUniformLocation(program, 'u_tipMode'),
      tipRGBA: gl.getUniformLocation(program, 'u_tipRGBA'),
      tipRound: gl.getUniformLocation(program, 'u_tipRound'),
    }));
    this.uDragSimDoc = gl.getUniformLocation(this.dragSimProgram, 'u_docSize');
    this.uDragSimUnder = gl.getUniformLocation(this.dragSimProgram, 'u_under');
    this.uDragColDoc = gl.getUniformLocation(this.dragColProgram, 'u_docSize');
    this.uDragColUnder = gl.getUniformLocation(this.dragColProgram, 'u_under');
    this.uLiftDoc = gl.getUniformLocation(this.liftProgram, 'u_docSize');
    this.uLiftOrigin = gl.getUniformLocation(this.liftProgram, 'u_simOrigin');
    this.uLiftRealDoc = gl.getUniformLocation(this.liftProgram, 'u_realDoc');
    this.uLiftLayer = gl.getUniformLocation(this.liftProgram, 'u_layer');
    this.uEraseDoc = gl.getUniformLocation(this.eraseProgram, 'u_docSize');
    this.uSetSim = gl.getUniformLocation(this.settleProgram, 'u_sim');
    this.uSetColor = gl.getUniformLocation(this.settleProgram, 'u_color');
    this.uSetTexel = gl.getUniformLocation(this.settleProgram, 'u_texel');
    this.uSetForce = gl.getUniformLocation(this.settleProgram, 'u_force');
    this.uSetDoc = gl.getUniformLocation(this.settleProgram, 'u_docSize');
    this.uSetRect = gl.getUniformLocation(this.settleProgram, 'u_simRect');
    this.uUpdSim = gl.getUniformLocation(this.updateProgram, 'u_sim');
    this.uUpdColor = gl.getUniformLocation(this.updateProgram, 'u_color');
    this.uUpdTexel = gl.getUniformLocation(this.updateProgram, 'u_texel');
    this.uUpdLinear = gl.getUniformLocation(this.updateProgram, 'u_linear');
    this.uUpdTilt = gl.getUniformLocation(this.updateProgram, 'u_tilt');
    this.uUpdOrigin = gl.getUniformLocation(this.updateProgram, 'u_simOrigin');
    this.uUpdOil = gl.getUniformLocation(this.updateProgram, 'u_oil');
    this.uUpdWallOn = gl.getUniformLocation(this.updateProgram, 'u_wallOn');
    this.uUpdWall = gl.getUniformLocation(this.updateProgram, 'u_wall');
    this.uUpdDocPx = gl.getUniformLocation(this.updateProgram, 'u_docPx');
    this.uSetOrigin = gl.getUniformLocation(this.settleProgram, 'u_simOrigin');
    this.uSetOil = gl.getUniformLocation(this.settleProgram, 'u_oil');
    this.uSetPaper = gl.getUniformLocation(this.settleProgram, 'u_paper');
    this.uSetPaperStrength = gl.getUniformLocation(this.settleProgram, 'u_paperStrength');
    this.uSetPaperTexel = gl.getUniformLocation(this.settleProgram, 'u_paperTexel');
    this.uUpdPaper = gl.getUniformLocation(this.updateProgram, 'u_paper');
    this.uUpdPaperStrength = gl.getUniformLocation(this.updateProgram, 'u_paperStrength');
    this.uUpdPaperTexel = gl.getUniformLocation(this.updateProgram, 'u_paperTexel');
    // 1×1 mid-grey fallback so the paper sampler is always valid (smooth docs).
    this.fallbackPaper = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.fallbackPaper);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, 1, 1, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, new Uint8Array([128]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindTexture(gl.TEXTURE_2D, null);

    // Fullscreen quad (settle/update passes).
    const quadVao = gl.createVertexArray();
    if (!quadVao) throw new Error('gl.createVertexArray returned null');
    this.quadVao = quadVao;
    const quadBuf = gl.createBuffer();
    gl.bindVertexArray(quadVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    for (const prog of [this.settleProgram, this.updateProgram, this.previewProgram, this.washProgram]) {
      const loc = gl.getAttribLocation(prog, 'a_corner');
      if (loc >= 0) {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      }
    }
    gl.bindVertexArray(null);

    // Instanced dab quad (deposit passes; both programs share the layout).
    const dabVao = gl.createVertexArray();
    const dabBuffer = gl.createBuffer();
    if (!dabVao || !dabBuffer) throw new Error('wet deposit buffers failed');
    this.dabVao = dabVao;
    this.dabBuffer = dabBuffer;
    const cornerBuf = gl.createBuffer();
    gl.bindVertexArray(dabVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    for (const prog of [this.depositWaterProgram, this.depositPigmentProgram]) {
      const loc = gl.getAttribLocation(prog, 'a_corner');
      if (loc >= 0) {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, dabBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.dabData.byteLength, gl.DYNAMIC_DRAW);
    const stride = WetRenderer.DAB_FLOATS * 4;
    for (const prog of [this.depositWaterProgram, this.depositPigmentProgram]) {
      const dabLoc = gl.getAttribLocation(prog, 'a_dab');
      const colLoc = gl.getAttribLocation(prog, 'a_color');
      const gateLoc = gl.getAttribLocation(prog, 'a_gate');
      const rotLoc = gl.getAttribLocation(prog, 'a_rot');
      if (rotLoc >= 0) {
        gl.enableVertexAttribArray(rotLoc);
        gl.vertexAttribPointer(rotLoc, 1, gl.FLOAT, false, stride, 40);
        gl.vertexAttribDivisor(rotLoc, 1);
      }
      if (dabLoc >= 0) {
        gl.enableVertexAttribArray(dabLoc);
        gl.vertexAttribPointer(dabLoc, 4, gl.FLOAT, false, stride, 0);
        gl.vertexAttribDivisor(dabLoc, 1);
      }
      if (colLoc >= 0) {
        gl.enableVertexAttribArray(colLoc);
        gl.vertexAttribPointer(colLoc, 4, gl.FLOAT, false, stride, 16);
        gl.vertexAttribDivisor(colLoc, 1);
      }
      if (gateLoc >= 0) {
        gl.enableVertexAttribArray(gateLoc);
        gl.vertexAttribPointer(gateLoc, 2, gl.FLOAT, false, stride, 32);
        gl.vertexAttribDivisor(gateLoc, 1);
      }
    }
    gl.bindVertexArray(null);

    // Drag VAOs: same corner + instance buffers, each program's locations.
    const makeDabVao = (prog: WebGLProgram): WebGLVertexArrayObject => {
      const vao = gl.createVertexArray();
      if (!vao) throw new Error('wet drag vao failed');
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
      const loc = gl.getAttribLocation(prog, 'a_corner');
      if (loc >= 0) {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, dabBuffer);
      const dabLoc = gl.getAttribLocation(prog, 'a_dab');
      const colLoc = gl.getAttribLocation(prog, 'a_color');
      if (dabLoc >= 0) {
        gl.enableVertexAttribArray(dabLoc);
        gl.vertexAttribPointer(dabLoc, 4, gl.FLOAT, false, stride, 0);
        gl.vertexAttribDivisor(dabLoc, 1);
      }
      if (colLoc >= 0) {
        gl.enableVertexAttribArray(colLoc);
        gl.vertexAttribPointer(colLoc, 4, gl.FLOAT, false, stride, 16);
        gl.vertexAttribDivisor(colLoc, 1);
      }
      gl.bindVertexArray(null);
      return vao;
    };
    this.dragSimVao = makeDabVao(this.dragSimProgram);
    this.dragColVao = makeDabVao(this.dragColProgram);
    this.liftVao = makeDabVao(this.liftProgram);
    this.eraseVao = makeDabVao(this.eraseProgram);
  }

  /** LIVE OILS session mode: viscous, non-drying update physics. */
  setOilMode(on: boolean): void {
    this.oilMode = on;
  }

  /** The drawing's pigment model (1 or 2) for the paint this sim mixes. */
  private pigmentModel = 1;
  setPigmentModel(model: number): void {
    this.pigmentModel = model;
  }

  /**
   * Set the document's paper for the sim: grain texture (R8 tile, REPEAT),
   * texel = 1/(tile px × scale), strength 0..1 (0 = smooth, uniforms no-op).
   */
  setPaper(tex: WebGLTexture | null, texel: number, strength: number): void {
    this.paperTex = tex;
    this.paperTexel = texel;
    this.paperStrength = tex ? Math.max(0, Math.min(1, strength)) : 0;
  }

  /** Canvas tilt: direction × strength (each -1..1, magnitude clamped ≤1). */
  setTilt(x: number, y: number): void {
    const m = Math.hypot(x, y);
    const k = m > 1 ? 1 / m : 1;
    this.tiltX = x * k;
    this.tiltY = y * k;
  }

  /** The suspended-pigment texture (null when dry). */
  get suspendedTexture(): WebGLTexture | null {
    return this.colTex[this.cur];
  }

  /**
   * Start measuring where the sim state is non-zero inside `rect` (doc px).
   * Asynchronous: the answer comes from takeExtent() on a later step. False
   * (and nothing started) while a measurement is in flight or with no state.
   */
  requestExtent(rect: Rect): boolean {
    if (!this.active || this.extentPending) return false;
    const gl = this.gl;
    const x0 = Math.max(rect.x, this.ox);
    const y0 = Math.max(rect.y, this.oy);
    const x1 = Math.min(rect.x + rect.width, this.ox + this.width);
    const y1 = Math.min(rect.y + rect.height, this.oy + this.height);
    if (x1 <= x0 || y1 <= y0) return false;
    const cw = Math.ceil((x1 - x0) / EXTENT_CELL);
    const ch = Math.ceil((y1 - y0) / EXTENT_CELL);
    if (!this.extentProgram) {
      // Built after quadVao, which enabled a_corner at the settle program's
      // location: pin this program's a_corner there too.
      const corner = gl.getAttribLocation(this.settleProgram, 'a_corner');
      this.extentProgram = createProgram(gl, QUAD_VERT, EXTENT_FRAG, { a_corner: Math.max(0, corner) });
      for (const n of ['u_s0', 'u_s1', 'u_c0', 'u_c1', 'u_base', 'u_size']) {
        this.extentLoc[n] = gl.getUniformLocation(this.extentProgram, n);
      }
    }
    if (!this.extentTex || cw > this.extentW || ch > this.extentH) {
      if (this.extentFbo) gl.deleteFramebuffer(this.extentFbo);
      if (this.extentTex) gl.deleteTexture(this.extentTex);
      this.extentW = Math.max(cw, this.extentW);
      this.extentH = Math.max(ch, this.extentH);
      this.extentTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.extentTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, this.extentW, this.extentH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.bindTexture(gl.TEXTURE_2D, null);
      this.extentFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.extentFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.extentTex, 0);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.extentFbo);
    gl.viewport(0, 0, cw, ch);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.useProgram(this.extentProgram);
    const textures = [this.simTex[0], this.simTex[1], this.colTex[0], this.colTex[1]];
    ['u_s0', 'u_s1', 'u_c0', 'u_c1'].forEach((n, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, textures[i]);
      gl.uniform1i(this.extentLoc[n], i);
    });
    gl.uniform2i(this.extentLoc.u_base, x0 - this.ox, y0 - this.oy);
    gl.uniform2i(this.extentLoc.u_size, x1 - x0, y1 - y0);
    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    if (!this.extentPbo) this.extentPbo = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.extentPbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, cw * ch * 4, gl.STREAM_READ);
    gl.readPixels(0, 0, cw, ch, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) return false;
    gl.flush();
    this.extentPending = { sync, rect: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, cw, ch };
    return true;
  }

  /**
   * The finished measurement, if any: undefined while none is ready, null
   * when every cell was empty, else the doc-px bounding box of the non-empty
   * cells (whole cells, clipped to the measured rect).
   */
  takeExtent(): Rect | null | undefined {
    const m = this.extentPending;
    if (!m) return undefined;
    const gl = this.gl;
    const st = gl.clientWaitSync(m.sync, 0, 0);
    if (st !== gl.ALREADY_SIGNALED && st !== gl.CONDITION_SATISFIED) return undefined;
    gl.deleteSync(m.sync);
    this.extentPending = null;
    const px = new Uint8Array(m.cw * m.ch * 4);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.extentPbo);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, px);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    let i0 = m.cw, j0 = m.ch, i1 = -1, j1 = -1;
    for (let j = 0; j < m.ch; j++) {
      for (let i = 0; i < m.cw; i++) {
        if (px[(j * m.cw + i) * 4] === 0) continue;
        if (i < i0) i0 = i;
        if (i > i1) i1 = i;
        if (j < j0) j0 = j;
        if (j > j1) j1 = j;
      }
    }
    if (i1 < 0) return null;
    const x = m.rect.x + i0 * EXTENT_CELL;
    const y = m.rect.y + j0 * EXTENT_CELL;
    return {
      x,
      y,
      width: Math.min(m.rect.x + m.rect.width, m.rect.x + (i1 + 1) * EXTENT_CELL) - x,
      height: Math.min(m.rect.y + m.rect.height, m.rect.y + (j1 + 1) * EXTENT_CELL) - y,
    };
  }

  private releaseExtent(): void {
    const gl = this.gl;
    if (this.extentPending) gl.deleteSync(this.extentPending.sync);
    this.extentPending = null;
    if (this.extentFbo) gl.deleteFramebuffer(this.extentFbo);
    if (this.extentTex) gl.deleteTexture(this.extentTex);
    if (this.extentPbo) gl.deleteBuffer(this.extentPbo);
    this.extentFbo = null;
    this.extentTex = null;
    this.extentPbo = null;
    this.extentW = this.extentH = 0;
  }

  /**
   * Render and return the live preview: suspended paint plus the wet-paper
   * veil (see PREVIEW_FRAG), covering `suspendedRect`. Null when dry. Falls
   * back to the bare suspended texture if the preview target can't be made.
   * With `active` (doc px) only that part is drawn and the rest cleared: the
   * state outside the session's active rect is all zero, which previews as
   * zero, so this is the same picture without a full-allocation pass.
   */
  previewTexture(active?: Rect): WebGLTexture | null {
    const col = this.colTex[this.cur];
    if (!col) return null;
    const gl = this.gl;
    if (!this.prevTex || this.prevW !== this.width || this.prevH !== this.height) {
      this.releasePreview();
      const tex = gl.createTexture();
      const fbo = gl.createFramebuffer();
      if (!tex || !fbo) return col;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, this.width, this.height, 0, gl.RGBA, gl.HALF_FLOAT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      this.prevTex = tex;
      this.prevFbo = fbo;
      this.prevW = this.width;
      this.prevH = this.height;
    }
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.prevFbo);
    gl.viewport(0, 0, this.width, this.height);
    if (active) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(active.x - this.ox, active.y - this.oy, active.width, active.height);
    }
    gl.useProgram(this.previewProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.simTex[this.cur]);
    gl.uniform1i(this.uPrevSim, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, col);
    gl.uniform1i(this.uPrevColor, 1);
    // Oils don't look damp; a float doc composites linearly, where the same
    // visible darkening needs a stronger veil (0.88^2.2 ≈ 0.76).
    gl.uniform1f(this.uPrevVeil, this.oilMode ? 0 : this.linearDocs ? 0.24 : 0.12);
    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    gl.disable(gl.SCISSOR_TEST);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return this.prevTex;
  }

  private releasePreview(): void {
    const gl = this.gl;
    if (this.prevFbo) gl.deleteFramebuffer(this.prevFbo);
    if (this.prevTex) gl.deleteTexture(this.prevTex);
    this.prevFbo = null;
    this.prevTex = null;
    this.prevW = this.prevH = 0;
  }

  /** Doc-space rect the suspended texture covers (the sim allocation). */
  get suspendedRect(): Rect {
    return { x: this.ox, y: this.oy, width: this.width, height: this.height };
  }

  get active(): boolean {
    return this.simTex[0] !== null;
  }

  /** Allocation padding + quantum: pad absorbs the per-step spread (~4 px)
   *  for hundreds of steps and the quantum keeps regrowth infrequent. */
  private static readonly RECT_PAD = 96;
  private static readonly RECT_QUANTUM = 64;

  /** Pad + quantize a needed doc-space rect, clamped to the document. */
  private padRect(needed: Rect): Rect {
    const q = WetRenderer.RECT_QUANTUM;
    const p = WetRenderer.RECT_PAD;
    const x0 = Math.max(0, Math.floor((needed.x - p) / q) * q);
    const y0 = Math.max(0, Math.floor((needed.y - p) / q) * q);
    const x1 = Math.min(this.docW, Math.ceil((needed.x + needed.width + p) / q) * q);
    const y1 = Math.min(this.docH, Math.ceil((needed.y + needed.height + p) / q) * q);
    return { x: x0, y: y0, width: Math.max(q, x1 - x0), height: Math.max(q, y1 - y0) };
  }

  /** Create the 2× (sim, color, fbos, mrt) set at `w`×`h`, cleared. */
  private allocTextures(w: number, h: number): {
    simTex: WebGLTexture[];
    colTex: WebGLTexture[];
    simFbo: WebGLFramebuffer[];
    colFbo: WebGLFramebuffer[];
    mrtFbo: WebGLFramebuffer[];
  } {
    const gl = this.gl;
    const make = (): WebGLTexture => {
      const tex = gl.createTexture();
      if (!tex) throw new Error('wet sim texture failed');
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      // LINEAR (core for 16F in WebGL2): the suspended-color texture doubles
      // as the live preview, and the tilt advection backtraces at fractional
      // texel offsets, so both textures need interpolation.
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindTexture(gl.TEXTURE_2D, null);
      return tex;
    };
    const fboFor = (tex: WebGLTexture): WebGLFramebuffer => {
      const fbo = gl.createFramebuffer();
      if (!fbo) throw new Error('wet sim framebuffer failed');
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return fbo;
    };
    const out = {
      simTex: [] as WebGLTexture[],
      colTex: [] as WebGLTexture[],
      simFbo: [] as WebGLFramebuffer[],
      colFbo: [] as WebGLFramebuffer[],
      mrtFbo: [] as WebGLFramebuffer[],
    };
    for (const i of [0, 1]) {
      out.simTex[i] = make();
      out.colTex[i] = make();
      out.simFbo[i] = fboFor(out.simTex[i]);
      out.colFbo[i] = fboFor(out.colTex[i]);
      const mrt = gl.createFramebuffer();
      if (!mrt) throw new Error('wet mrt framebuffer failed');
      gl.bindFramebuffer(gl.FRAMEBUFFER, mrt);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out.simTex[i], 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, out.colTex[i], 0);
      out.mrtFbo[i] = mrt;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // Zero both pairs (fresh state; regrowth blits the old region on top).
    const gl2 = this.gl;
    gl2.disable(gl2.BLEND);
    gl2.disable(gl2.SCISSOR_TEST);
    gl2.clearColor(0, 0, 0, 0);
    for (const i of [0, 1]) {
      gl2.bindFramebuffer(gl2.FRAMEBUFFER, out.mrtFbo[i]);
      gl2.drawBuffers([gl2.COLOR_ATTACHMENT0, gl2.COLOR_ATTACHMENT1]);
      gl2.viewport(0, 0, w, h);
      gl2.clear(gl2.COLOR_BUFFER_BIT);
      gl2.drawBuffers([gl2.COLOR_ATTACHMENT0]);
    }
    gl2.bindFramebuffer(gl2.FRAMEBUFFER, null);
    return out;
  }

  /**
   * Lazily allocate the sim sized to `seed` (a doc-space rect, padded and
   * clamped internally); if a session is already live, grow to include it.
   * Returns false if unsupported.
   */
  ensure(docWidth: number, docHeight: number, seed: Rect): boolean {
    if (!this.supported) return false;
    this.docW = docWidth;
    this.docH = docHeight;
    if (this.simTex[0]) {
      this.ensureRect(seed);
      return true;
    }
    glStep('wet-alloc');
    const r = this.padRect(seed);
    const set = this.allocTextures(r.width, r.height);
    this.simTex = set.simTex;
    this.colTex = set.colTex;
    this.simFbo = set.simFbo;
    this.colFbo = set.colFbo;
    this.mrtFbo = set.mrtFbo;
    this.ox = r.x;
    this.oy = r.y;
    this.width = r.width;
    this.height = r.height;
    this.cur = 0;
    return true;
  }

  /** Grow the allocation to cover `needed` (doc-space), preserving state. */
  private ensureRect(needed: Rect): void {
    if (!this.simTex[0]) return;
    const nx0 = Math.max(0, Math.floor(needed.x));
    const ny0 = Math.max(0, Math.floor(needed.y));
    const nx1 = Math.min(this.docW, Math.ceil(needed.x + needed.width));
    const ny1 = Math.min(this.docH, Math.ceil(needed.y + needed.height));
    if (nx0 >= this.ox && ny0 >= this.oy && nx1 <= this.ox + this.width && ny1 <= this.oy + this.height) {
      return; // fits
    }
    const gl = this.gl;
    const r = this.padRect({
      x: Math.min(this.ox, nx0),
      y: Math.min(this.oy, ny0),
      width: Math.max(this.ox + this.width, nx1) - Math.min(this.ox, nx0),
      height: Math.max(this.oy + this.height, ny1) - Math.min(this.oy, ny0),
    });
    const set = this.allocTextures(r.width, r.height);
    // Blit the live state (index cur) into the new set's index 0 at the
    // origin delta; the other ping-pong index only ever holds scratch.
    const dx = this.ox - r.x;
    const dy = this.oy - r.y;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.simFbo[this.cur]);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, set.simFbo[0]);
    gl.blitFramebuffer(0, 0, this.width, this.height, dx, dy, dx + this.width, dy + this.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.colFbo[this.cur]);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, set.colFbo[0]);
    gl.blitFramebuffer(0, 0, this.width, this.height, dx, dy, dx + this.width, dy + this.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.releaseTextures();
    this.simTex = set.simTex;
    this.colTex = set.colTex;
    this.simFbo = set.simFbo;
    this.colFbo = set.colFbo;
    this.mrtFbo = set.mrtFbo;
    this.ox = r.x;
    this.oy = r.y;
    this.width = r.width;
    this.height = r.height;
    this.cur = 0;
  }

  /** Zero both ping-pong pairs (fresh wet session). */
  private clear(): void {
    const gl = this.gl;
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    for (const i of [0, 1]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.mrtFbo[i]);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.viewport(0, 0, this.width, this.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Add dabs of water + pigment into the current sim state. */
  deposit(
    dabs: WetDab[],
    /** Active layer, required when any dab lifts (rewet > 0). */
    layer?: { texture: WebGLTexture; framebuffer: WebGLFramebuffer },
    /** The stroke's tip; absent = the classic round disc. */
    tip?: WetTip | null,
  ): void {
    if (!this.active || dabs.length === 0) return;
    const gl = this.gl;
    // Doc-space batch bbox → grow the allocation if the batch leaves it,
    // then work in SIM-LOCAL coordinates (dab positions minus the origin).
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (const d of dabs) {
      const r = d.radius * Math.max(1, d.halo ?? 1);
      bx0 = Math.min(bx0, d.x - r - 2);
      by0 = Math.min(by0, d.y - r - 2);
      bx1 = Math.max(bx1, d.x + r + 2);
      by1 = Math.max(by1, d.y + r + 2);
    }
    this.ensureRect({ x: bx0, y: by0, width: bx1 - bx0, height: by1 - by0 });
    const ox = this.ox;
    const oy = this.oy;
    // Snapshot region (sim-local) for the KM pre-mix / drag "under" reads —
    // a shader can't read its own render target.
    const sx0 = Math.max(0, Math.floor(bx0 - ox));
    const sy0 = Math.max(0, Math.floor(by0 - oy));
    const sx1 = Math.min(this.width, Math.ceil(bx1 - ox));
    const sy1 = Math.min(this.height, Math.ceil(by1 - oy));
    const region = sx1 > sx0 && sy1 > sy0;
    const blitRegion = (from: (WebGLFramebuffer | null)[], to: (WebGLFramebuffer | null)[]) => {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from[this.cur]);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to[1 - this.cur]);
      gl.blitFramebuffer(sx0, sy0, sx1, sy1, sx0, sy0, sx1, sy1, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    };

    // Brush-motion drag/impulse (BEFORE this batch's deposits: shove the
    // existing wet state, then lay the new paint on top). Skipped when the
    // whole batch is motionless (taps) — a resting brush shouldn't erase the
    // flow or churn the paint under it.
    let moving = false;
    for (const d of dabs) {
      if (Math.abs(d.vx) + Math.abs(d.vy) > 0.01) {
        moving = true;
        break;
      }
    }
    if (moving && region) {
      blitRegion(this.simFbo, this.simFbo);
      blitRegion(this.colFbo, this.colFbo);
      gl.disable(gl.BLEND);
      gl.viewport(0, 0, this.width, this.height);
      const drawDrag = (
        program: WebGLProgram,
        vao: WebGLVertexArrayObject,
        target: WebGLFramebuffer | null,
        underTex: WebGLTexture | null,
        uDoc: WebGLUniformLocation | null,
        uUnder: WebGLUniformLocation | null,
      ) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        gl.useProgram(program);
        gl.uniform2f(uDoc, this.width, this.height);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, underTex);
        gl.uniform1i(uUnder, 1);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindVertexArray(vao);
        for (let start = 0; start < dabs.length; start += WetRenderer.DAB_BATCH) {
          const n = Math.min(WetRenderer.DAB_BATCH, dabs.length - start);
          for (let i = 0; i < n; i++) {
            const d = dabs[start + i];
            const o = i * WetRenderer.DAB_FLOATS;
            this.dabData[o] = d.x - ox;
            this.dabData[o + 1] = d.y - oy;
            this.dabData[o + 2] = d.radius;
            this.dabData[o + 3] = d.vx; // a_dab.w = drag.x
            this.dabData[o + 4] = 0;
            this.dabData[o + 5] = 0;
            this.dabData[o + 6] = 0;
            this.dabData[o + 7] = d.vy; // a_color.w = drag.y
          }
          gl.bindBuffer(gl.ARRAY_BUFFER, this.dabBuffer);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.dabData.subarray(0, n * WetRenderer.DAB_FLOATS));
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
        }
        gl.bindVertexArray(null);
      };
      drawDrag(
        this.dragSimProgram,
        this.dragSimVao,
        this.simFbo[this.cur],
        this.simTex[1 - this.cur],
        this.uDragSimDoc,
        this.uDragSimUnder,
      );
      drawDrag(
        this.dragColProgram,
        this.dragColVao,
        this.colFbo[this.cur],
        this.colTex[1 - this.cur],
        this.uDragColDoc,
        this.uDragColUnder,
      );
    }

    // Re-wet lift: move settled layer paint under lifting dabs back into
    // suspension (colFbo += layer·L·cov, then layer ×= 1−L·cov). Reads the
    // layer texture while writing the SIM colour target and vice versa — no
    // snapshot needed, the source is never the render target.
    const lifting = layer && dabs.some((d) => (d.rewet ?? 0) > 0.0005);
    if (lifting) {
      const fill = (kind: 'lift' | 'erase') => {
        for (let start = 0; start < dabs.length; start += WetRenderer.DAB_BATCH) {
          const n = Math.min(WetRenderer.DAB_BATCH, dabs.length - start);
          for (let i = 0; i < n; i++) {
            const d = dabs[start + i];
            const o = i * WetRenderer.DAB_FLOATS;
            // lift draws in SIM-local px, erase in real DOC px.
            this.dabData[o] = kind === 'lift' ? d.x - ox : d.x;
            this.dabData[o + 1] = kind === 'lift' ? d.y - oy : d.y;
            this.dabData[o + 2] = d.radius;
            this.dabData[o + 3] = d.rewet ?? 0;
            this.dabData[o + 4] = 0;
            this.dabData[o + 5] = 0;
            this.dabData[o + 6] = 0;
            this.dabData[o + 7] = 0;
          }
          gl.bindBuffer(gl.ARRAY_BUFFER, this.dabBuffer);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.dabData.subarray(0, n * WetRenderer.DAB_FLOATS));
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
        }
      };
      gl.enable(gl.BLEND);
      // 1. layer → suspension (additive premultiplied mass), sim-space draw.
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.colFbo[this.cur]);
      gl.viewport(0, 0, this.width, this.height);
      gl.useProgram(this.liftProgram);
      gl.uniform2f(this.uLiftDoc, this.width, this.height);
      gl.uniform2f(this.uLiftOrigin, ox, oy);
      gl.uniform2f(this.uLiftRealDoc, this.docW, this.docH);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, layer!.texture);
      gl.uniform1i(this.uLiftLayer, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindVertexArray(this.liftVao);
      fill('lift');
      // 2. layer ×= (1 − L·cov) (dest-out), doc-space draw on the layer FBO.
      gl.bindFramebuffer(gl.FRAMEBUFFER, layer!.framebuffer);
      gl.viewport(0, 0, this.docW, this.docH);
      gl.useProgram(this.eraseProgram);
      gl.uniform2f(this.uEraseDoc, this.docW, this.docH);
      gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(this.eraseVao);
      fill('erase');
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
    }

    // Snapshot the batch region of the suspended colour (post-drag) into the
    // OTHER ping-pong texture: the pigment pass reads it as "what's under the
    // dab" for the KM pre-mix (a shader can't read its own render target).
    if (region) blitRegion(this.colFbo, this.colFbo);
    // Paper for the dry-brush gate (unit 2 — the pigment pass reads its
    // snapshot on unit 1).
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.paperTex ?? this.fallbackPaper);
    // Tip mask on unit 3 (bound to the fallback when unused, so the sampler
    // never points at nothing).
    const tipTex = tip?.texture ?? null;
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, tipTex ?? this.fallbackPaper);
    gl.activeTexture(gl.TEXTURE0);
    for (const loc of this.depositPaperLocs) {
      gl.useProgram(loc.program);
      gl.uniform1i(loc.paper, 2);
      gl.uniform1f(loc.strength, this.paperStrength);
      gl.uniform1f(loc.texel, this.paperTexel);
      gl.uniform2f(loc.origin, ox, oy);
      gl.uniform1i(loc.tip, 3);
      gl.uniform1f(loc.tipMode, tipTex ? 1 : 0);
      gl.uniform1f(loc.tipRGBA, tipTex && tip?.rgba ? 1 : 0);
      gl.uniform1f(loc.tipRound, Math.min(1, Math.max(0.05, tip?.roundness ?? 1)));
    }
    gl.bindVertexArray(this.dabVao);
    for (let start = 0; start < dabs.length; start += WetRenderer.DAB_BATCH) {
      const n = Math.min(WetRenderer.DAB_BATCH, dabs.length - start);
      // Water sub-batch.
      for (let i = 0; i < n; i++) {
        const d = dabs[start + i];
        const o = i * WetRenderer.DAB_FLOATS;
        this.dabData[o] = d.x - ox;
        this.dabData[o + 1] = d.y - oy;
        // The water pass reaches the halo; the pigment pass resets this below.
        this.dabData[o + 2] = d.radius * Math.max(1, d.halo ?? 1);
        this.dabData[o + 3] = d.water;
        // STRAIGHT colour — the shader premultiplies by cov (falloff ×
        // pigment). Multiplying by pigment here too darkened every wash's
        // hue toward black by its own concentration (olive yellows, muddy
        // mixes).
        this.dabData[o + 4] = d.color[0];
        this.dabData[o + 5] = d.color[1];
        this.dabData[o + 6] = d.color[2];
        this.dabData[o + 7] = 0;
        this.dabData[o + 8] = d.dry ?? 0;
        this.dabData[o + 9] = d.grainThr ?? 0;
        this.dabData[o + 10] = d.rot ?? 0;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.dabBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.dabData.subarray(0, n * WetRenderer.DAB_FLOATS));

      gl.viewport(0, 0, this.width, this.height);
      // Water: MAX into the sim texture's red channel only — the mask keeps
      // MAX off vorticity and velocity (it would clamp negative velocities).
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.simFbo[this.cur]);
      gl.useProgram(this.depositWaterProgram);
      gl.uniform2f(this.uWaterDoc, this.width, this.height);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.MAX);
      gl.colorMask(true, false, false, false);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      gl.colorMask(true, true, true, true);
      gl.blendEquation(gl.FUNC_ADD);
      // Pigment: premultiplied source-over into the suspended-color texture,
      // amount = pigment load (acts as the dab's alpha). The instance buffer
      // carries water in a_dab.w for the water pass; re-upload with pigment.
      for (let i = 0; i < n; i++) {
        const d = dabs[start + i];
        this.dabData[i * WetRenderer.DAB_FLOATS + 2] = d.radius;
        this.dabData[i * WetRenderer.DAB_FLOATS + 3] = d.pigment;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.dabBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.dabData.subarray(0, n * WetRenderer.DAB_FLOATS));
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.colFbo[this.cur]);
      gl.useProgram(this.depositPigmentProgram);
      usePigmentModel(gl, this.depositPigmentProgram, this.pigmentModel);
      gl.uniform2f(this.uPigDoc, this.width, this.height);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.colTex[1 - this.cur]);
      gl.uniform1i(this.uPigUnder, 1);
      gl.uniform1f(this.uPigLinear, this.linearDocs ? 1 : 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /**
   * One fixed step: settle old state into the layer, then compute the new
   * sim state. `rect` bounds the work (grow it by 1 px per step outside).
   * `alloc` (default `rect`) is what the allocation must cover. The engine
   * passes its grow-only rect here so the allocation grows on the same
   * schedule as before the sim rect could shrink: the shaders work in
   * allocation UVs, and a different allocation size rounds sample positions
   * differently, which the sim then amplifies.
   */
  step(layerFramebuffer: WebGLFramebuffer, rect: Rect, force = false, alloc: Rect = rect): void {
    if (!this.active) return;
    // The session rect spreads a few px per step — grow the allocation
    // before the state can advect/diffuse past the edge.
    this.ensureRect(alloc);
    const gl = this.gl;
    const src = this.cur;
    const dst = 1 - this.cur;

    // 1) Settle old suspended pigment into the layer (reads OLD textures).
    // Target is the DOC-sized layer: doc viewport, doc-space scissor; the
    // shader remaps doc uv → sim uv via u_simRect.
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(rect.x, rect.y, rect.width, rect.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, layerFramebuffer);
    gl.viewport(0, 0, this.docW, this.docH);
    gl.useProgram(this.settleProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.simTex[src]);
    gl.uniform1i(this.uSetSim, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.colTex[src]);
    gl.uniform1i(this.uSetColor, 1);
    gl.uniform2f(this.uSetTexel, 1 / this.width, 1 / this.height);
    gl.uniform1f(this.uSetForce, force ? 1 : 0);
    gl.uniform2f(this.uSetDoc, this.docW, this.docH);
    gl.uniform4f(this.uSetRect, this.ox, this.oy, this.width, this.height);
    gl.uniform2f(this.uSetOrigin, this.ox, this.oy);
    gl.uniform1f(this.uSetOil, this.oilMode ? 1 : 0);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.paperTex ?? this.fallbackPaper);
    gl.uniform1i(this.uSetPaper, 2);
    gl.uniform1f(this.uSetPaperStrength, this.paperStrength);
    gl.uniform1f(this.uSetPaperTexel, this.paperTexel);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.BLEND);

    // 2) Update the sim (MRT write into the other pair; same OLD inputs).
    // Target is the SIM-sized pair: sim viewport, sim-local scissor.
    gl.scissor(rect.x - this.ox, rect.y - this.oy, rect.width, rect.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.mrtFbo[dst]);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.updateProgram);
    usePigmentModel(gl, this.updateProgram, this.pigmentModel);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.simTex[src]);
    gl.uniform1i(this.uUpdSim, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.colTex[src]);
    gl.uniform1i(this.uUpdColor, 1);
    gl.uniform2f(this.uUpdTexel, 1 / this.width, 1 / this.height);
    gl.uniform1f(this.uUpdLinear, this.linearDocs ? 1 : 0);
    gl.uniform2f(this.uUpdTilt, this.tiltX, this.tiltY);
    gl.uniform2f(this.uUpdOrigin, this.ox, this.oy);
    gl.uniform1f(this.uUpdOil, this.oilMode ? 1 : 0);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.paperTex ?? this.fallbackPaper);
    gl.uniform1i(this.uUpdPaper, 2);
    gl.uniform1f(this.uUpdPaperStrength, this.paperStrength);
    gl.uniform1f(this.uUpdPaperTexel, this.paperTexel);
    gl.uniform1f(this.uUpdWallOn, this.wallTex ? 1 : 0);
    gl.uniform2f(this.uUpdDocPx, this.docW, this.docH);
    gl.uniform1i(this.uUpdWall, 4);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.wallTex ?? this.fallbackPaper);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    gl.bindVertexArray(null);

    gl.disable(gl.SCISSOR_TEST);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.cur = dst;
  }

  /** Settle ALL remaining suspended pigment into the layer and clear the sim. */
  dryNow(layerFramebuffer: WebGLFramebuffer, rect: Rect): void {
    if (!this.active) return;
    this.step(layerFramebuffer, rect, true);
    this.clear();
  }

  /** Delete the current GL texture/fbo set (regrowth swaps in a new one). */
  private releaseTextures(): void {
    const gl = this.gl;
    for (const i of [0, 1]) {
      if (this.simFbo[i]) gl.deleteFramebuffer(this.simFbo[i]);
      if (this.colFbo[i]) gl.deleteFramebuffer(this.colFbo[i]);
      if (this.mrtFbo[i]) gl.deleteFramebuffer(this.mrtFbo[i]);
      if (this.simTex[i]) gl.deleteTexture(this.simTex[i]);
      if (this.colTex[i]) gl.deleteTexture(this.colTex[i]);
      this.simFbo[i] = this.colFbo[i] = this.mrtFbo[i] = null;
      this.simTex[i] = this.colTex[i] = null;
    }
  }

  /**
   * Start (or with null, drop) a wash fill: upload its field as an RGBA16F
   * texture and grow the sim over its rect. Half floats keep a 4000-px canvas
   * at 8 bytes a pixel; distances past 2048 px quantize to 2-4 px, far under
   * the 24-px ramp.
   */
  setWashField(field: WashFieldData | null): void {
    const gl = this.gl;
    if (this.wash) {
      gl.deleteTexture(this.wash.tex);
      this.wash = null;
    }
    if (!field || !this.supported) return;
    const w = field.x1 - field.x0;
    const h = field.y1 - field.y0;
    const tex = gl.createTexture();
    if (!tex || w <= 0 || h <= 0) return;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.FLOAT, field.data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.wash = { tex, x0: field.x0, y0: field.y0, w, h };
    this.ensureRect({ x: field.x0, y: field.y0, width: w, height: h });
    this.addWall(field, w, h);
  }

  /** Stamp a wash region into the walls under a fresh id (last wash wins). */
  private addWall(field: WashFieldData, w: number, h: number): void {
    const gl = this.gl;
    const dw = this.docW;
    const dh = this.docH;
    if (dw <= 0 || dh <= 0) return;
    if (!this.wallCpu || this.wallCpu.length !== dw * dh) {
      this.wallCpu = new Uint8Array(dw * dh);
      this.wallBand = new Uint8Array(dw * dh);
      this.wallNext = 1;
      if (this.wallTex) gl.deleteTexture(this.wallTex);
      this.wallTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.wallTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, dw, dh, 0, gl.RG, gl.UNSIGNED_BYTE, new Uint8Array(dw * dh * 2));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    const id = this.wallNext;
    this.wallNext = this.wallNext >= 255 ? 1 : this.wallNext + 1;
    const ids = this.wallCpu;
    for (let y = 0; y < h; y++) {
      const row = (field.y0 + y) * dw + field.x0;
      for (let x = 0; x < w; x++) if (field.data[(y * w + x) * 4] >= 0) ids[row + x] = id;
    }
    // The guard band: every pixel within BAND px (Chebyshev) of a boundary
    // between different ids. Recomputed over the stamped rect plus a margin;
    // the sim's reads reach V_MAX (2) + the 2-px taps + 1 px of bilinear.
    const BAND = 6;
    const rx0 = Math.max(0, field.x0 - BAND - 1);
    const ry0 = Math.max(0, field.y0 - BAND - 1);
    const rx1 = Math.min(dw, field.x0 + w + BAND + 1);
    const ry1 = Math.min(dh, field.y0 + h + BAND + 1);
    const rw = rx1 - rx0;
    const rh = ry1 - ry0;
    const edge = new Uint8Array(rw * rh);
    for (let y = ry0; y < ry1; y++) {
      for (let x = rx0; x < rx1; x++) {
        const i = y * dw + x;
        const v = ids[i];
        if ((x > 0 && ids[i - 1] !== v) || (x < dw - 1 && ids[i + 1] !== v) ||
            (y > 0 && ids[i - dw] !== v) || (y < dh - 1 && ids[i + dw] !== v)) edge[(y - ry0) * rw + (x - rx0)] = 1;
      }
    }
    // Separable dilation by BAND (max filter): rows, then columns.
    const tmp = new Uint8Array(rw * rh);
    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        let m = 0;
        for (let k = Math.max(0, x - BAND); k <= Math.min(rw - 1, x + BAND) && !m; k++) m = edge[y * rw + k];
        tmp[y * rw + x] = m;
      }
    }
    const rg = new Uint8Array(rw * rh * 2);
    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        let m = 0;
        for (let k = Math.max(0, y - BAND); k <= Math.min(rh - 1, y + BAND) && !m; k++) m = tmp[k * rw + x];
        const o = (y * rw + x) * 2;
        rg[o] = ids[(ry0 + y) * dw + rx0 + x];
        // OR with the band already stored there (an earlier wash's edge)
        rg[o + 1] = m || (this.wallBand![(ry0 + y) * dw + rx0 + x]) ? 255 : 0;
        this.wallBand![(ry0 + y) * dw + rx0 + x] = rg[o + 1];
      }
    }
    gl.bindTexture(gl.TEXTURE_2D, this.wallTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, rx0, ry0, rw, rh, gl.RG, gl.UNSIGNED_BYTE, rg);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  /** Lay down one band of the active wash fill (water, then pigment). */
  depositWash(b: WashBand): void {
    const wf = this.wash;
    if (!this.active || !wf) return;
    const gl = this.gl;
    const ox = this.ox;
    const oy = this.oy;
    // The field's rect in sim-local px, clipped to the allocation.
    const sx0 = Math.max(0, wf.x0 - ox);
    const sy0 = Math.max(0, wf.y0 - oy);
    const sx1 = Math.min(this.width, wf.x0 + wf.w - ox);
    const sy1 = Math.min(this.height, wf.y0 + wf.h - oy);
    if (sx1 <= sx0 || sy1 <= sy0) return;
    const L = this.washLoc;
    gl.useProgram(this.washProgram);
    usePigmentModel(gl, this.washProgram, this.pigmentModel);
    gl.uniform1i(L.u_field, 0);
    gl.uniform4i(L.u_fieldRect, wf.x0, wf.y0, wf.w, wf.h);
    gl.uniform1i(L.u_under, 1);
    gl.uniform1i(L.u_paper, 2);
    gl.uniform1f(L.u_paperStrength, this.paperTex ? this.paperStrength : 0);
    gl.uniform1f(L.u_paperTexel, this.paperTexel);
    gl.uniform2f(L.u_simOrigin, ox, oy);
    gl.uniform2f(L.u_simSize, this.width, this.height);
    gl.uniform1f(L.u_from, b.from);
    gl.uniform1f(L.u_to, b.to);
    gl.uniform1f(L.u_lead, 10);
    gl.uniform1f(L.u_soft, b.soft);
    gl.uniform1f(L.u_level, Math.min(WATER_MAX, b.level));
    gl.uniform1f(L.u_pigment, b.pigment);
    gl.uniform1f(L.u_grade, b.grade);
    gl.uniform1f(L.u_maxDist, b.maxDist);
    gl.uniform3f(L.u_color, b.color[0], b.color[1], b.color[2]);
    gl.uniform1f(L.u_linear, this.linearDocs ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, wf.tex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.paperTex ?? this.fallbackPaper);
    gl.viewport(0, 0, this.width, this.height);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(sx0, sy0, sx1 - sx0, sy1 - sy0);
    gl.bindVertexArray(this.quadVao);
    gl.enable(gl.BLEND);
    // Water: MAX into red only (a level, as the dabs deposit it).
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.simFbo[this.cur]);
    gl.uniform1f(L.u_pass, 0);
    gl.blendEquation(gl.MAX);
    gl.colorMask(true, false, false, false);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.colorMask(true, true, true, true);
    gl.blendEquation(gl.FUNC_ADD);
    if (b.pigment <= 0) {
      // A water-only wash: no colour to lay down.
      gl.disable(gl.BLEND);
      gl.disable(gl.SCISSOR_TEST);
      gl.bindVertexArray(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return;
    }
    // Pigment: snapshot what's under (a shader can't read its own target),
    // then premultiplied source-over.
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.colFbo[this.cur]);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.colFbo[1 - this.cur]);
    gl.blitFramebuffer(sx0, sy0, sx1, sy1, sx0, sy0, sx1, sy1, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.colFbo[this.cur]);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.colTex[1 - this.cur]);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1f(L.u_pass, 1);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Free the sim textures (fully dry, document closed, or context lost). */
  release(): void {
    this.setWashField(null);
    if (this.wallTex) this.gl.deleteTexture(this.wallTex);
    this.wallTex = null;
    this.wallCpu = null;
    this.wallBand = null;
    this.releaseTextures();
    this.releasePreview();
    this.releaseExtent();
    this.width = this.height = 0;
    this.ox = this.oy = 0;
  }

  dispose(): void {
    this.release();
    if (!this.supported) return;
    const gl = this.gl;
    gl.deleteProgram(this.depositWaterProgram);
    gl.deleteProgram(this.depositPigmentProgram);
    gl.deleteProgram(this.dragSimProgram);
    gl.deleteProgram(this.dragColProgram);
    gl.deleteProgram(this.liftProgram);
    gl.deleteProgram(this.eraseProgram);
    gl.deleteProgram(this.settleProgram);
    gl.deleteProgram(this.updateProgram);
    gl.deleteProgram(this.previewProgram);
    gl.deleteProgram(this.washProgram);
    if (this.extentProgram) gl.deleteProgram(this.extentProgram);
    gl.deleteVertexArray(this.quadVao);
    gl.deleteVertexArray(this.dabVao);
    gl.deleteVertexArray(this.dragSimVao);
    gl.deleteVertexArray(this.dragColVao);
    gl.deleteVertexArray(this.liftVao);
    gl.deleteVertexArray(this.eraseVao);
  }
}

/** CPU-side dryness bookkeeping (deterministic — counts, never readbacks). */
export class WetClock {
  /** Upper bound of per-pixel water (mirrors the shader's clamp). */
  level = 0;
  /** Post-water settling countdown. */
  tail = 0;

  /** Dabs SET water with MAX blending (v0.195.2), so the per-pixel bound is
   *  the largest level deposited, not a sum. */
  depositWater(amount: number): void {
    this.level = Math.min(WATER_MAX, Math.max(this.level, amount));
    this.tail = TAIL_STEPS;
  }

  /** Advance one step. Returns 'wet' | 'tail' | 'dry' (dry = force-settle now). */
  step(): 'wet' | 'tail' | 'dry' {
    if (this.level > 0) {
      this.level = Math.max(0, this.level - EVAP);
      return 'wet';
    }
    if (this.tail > 0) {
      this.tail--;
      return this.tail === 0 ? 'dry' : 'tail';
    }
    return 'dry';
  }

  get wet(): boolean {
    return this.level > 0 || this.tail > 0;
  }

  reset(): void {
    this.level = 0;
    this.tail = 0;
  }
}
