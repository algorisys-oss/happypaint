import type { DipInk } from './dip-ink';
import type { BrushDynamics } from './dynamics';
import type { BlendMode } from '../layer';
import type { SettleFx } from '../wet/settle-renderer';
import { PROCREATE_PRESETS } from './procreate-presets';

/** Pencil's grain fill (see `BrushSettings.grain.fill`): with it, 2–3 passes
 *  fill the tooth, where the old 0.12 floor took many more. */
const GRAIN_FILL_PENCIL = 0.35;

/**
 * Brush presets — brushes are data, not classes. The brush engine reads these
 * settings; new brushes are new entries here (a user brush editor comes later).
 */

/** The side-of-lead shading the pencils and charcoal share (v0.255.6):
 *  starts at tilt 0.5, past a normal Apple Pencil grip (~0.35–0.45). */
export const TILT_SHADE_LEAD = { from: 0.5, size: 3, flow: 0.45 } as const;

export interface BrushSettings {
  /** Stamp diameter in document px (at full pressure). */
  size: number;
  /** Distance between stamps as a fraction of size (0.05 = very dense). */
  spacing: number;
  /**
   * Random per-gap spacing jitter (0..1). Each dab's distance to the next is
   * multiplied by a random factor in ~[1−j, 1+j] (floored so dabs never stack),
   * for an irregular, hand-stippled cadence. 0 = even spacing (default).
   */
  spacingJitter?: number;
  /** Stamp edge: 0 = fully soft falloff, ~0.98 = hard edge. */
  hardness: number;
  /** Per-stamp alpha; low values build up like an airbrush. */
  flow: number;
  /** Stroke-level opacity cap applied when compositing/flattening. */
  opacity: number;
  /** How strongly pressure drives size (0 = not at all, 1 = fully). */
  sizePressure: number;
  /** How strongly pressure drives flow. */
  flowPressure: number;
  /**
   * Velocity sensitivity (0..1): how strongly stroke *speed* thins the line
   * (`speedSize`) and lightens the paint (`speedFlow`). At full speed the dab
   * radius/alpha is scaled by `1 − strength`; 0/absent = no speed effect. Unlike
   * pressure this works with a mouse, so it's the way to get a velocity taper on
   * hardware without a pressure sensor. Multiplies on top of pressure dynamics.
   */
  speedSize?: number;
  speedFlow?: number;
  /**
   * Side-of-lead shading (v0.255.6, an idea from InkStudio): leaning the pen
   * past `from` (tilt 0 = upright … 1 = flat) grows the dab toward `size` ×
   * and its paint toward `flow` ×, so a pencil laid on its side lays a broad,
   * light, grainy tone. Smoothstep between `from` and fully flat; absent = no
   * effect. A path-agnostic multiplier like `speedSize`, so a brush's own
   * pressure response is untouched — and Brush vector paths store no tilt,
   * so saved paths re-render as before. `from` must clear a normal hold: an
   * Apple Pencil held 50–60° above the page reads tilt ≈ 0.35–0.45.
   */
  tiltShade?: { from: number; size: number; flow: number };
  /**
   * Dip-ink mode (v0.256.0): the ink on the nib when this stroke starts and
   * how much a dip holds (see dip-ink.ts). Set only by the canvas, for a
   * paint-layer stroke with an Ink brush while the mode is on — never by a
   * preset, never saved in a drawing or brush file. Absent = endless ink.
   */
  dipInk?: DipInk;
  /**
   * Global override (Photoshop's "Always use pressure for Size/Opacity"): when
   * set, pen pressure fully drives the parameter regardless of the brush's own
   * dynamics — across both the legacy scalar path and any sensor bindings.
   * Layered on by `effectiveBrush()` from the app-wide setting, not stored in
   * presets. The `pressureCurve` still shapes the response.
   */
  forceSizePressure?: boolean;
  forceFlowPressure?: boolean;
  /** Always-on EMA smoothing strength 0..1 (higher = smoother, laggier line). */
  smoothing: number;
  /**
   * Opt-in **pulled-string** stabilizer for clean inking, stacked on top of the
   * always-on `smoothing`. The brush trails the cursor on a string whose length
   * scales with `strength`; while the cursor stays inside it the brush parks,
   * and beyond it the brush is dragged along — the deliberate inker feel.
   * Off by default (absent or `enabled: false`). See `stroke/stabilizer.ts`.
   * `viewScale` is the zoom the stroke was drawn at, stamped by the engine at
   * stroke start (never stored in presets): the string is measured on SCREEN,
   * so it must be divided into document px by the zoom.
   */
  stabilizer?: { enabled: boolean; strength: number; viewScale?: number };
  /**
   * Wash (non-buildup) mode: overlapping stamps within one stroke take the
   * per-pixel maximum coverage instead of accumulating, so passing back over
   * an area doesn't darken it beyond the brush opacity. False = buildup
   * (airbrush-style accumulation, the default).
   */
  wash: boolean;
  /**
   * How strongly pen tilt elongates the stamp into an angled ellipse (0 = the
   * stamp stays round regardless of tilt, 1 = full calligraphic elongation).
   * No effect without a tilting pen (mouse/finger report zero tilt).
   */
  tiltStrength: number;
  /**
   * Pressure response curve: the exponent applied to raw pressure before it
   * drives size/flow. 1 = linear; <1 = soft (light touches register strongly);
   * >1 = firm (you must press harder for full effect). Range ~0.33..3.
   */
  pressureCurve: number;
  /** Brush tip (dab shape) id; see brush-tips.ts. */
  tipId: string;
  /**
   * Static tip roundness 0.05..1 (absent = 1, round): flattens any tip into an
   * ellipse / flat nib, keeping its long side at `size`. See tip-form.ts.
   */
  tipRoundness?: number;
  /**
   * Static tip angle in degrees, counter-clockwise on screen like Photoshop /
   * Krita (absent = 0; 45° = a "/" nib). Added to whatever orientation the
   * rotation source gives (pen-tilt azimuth, stroke direction, twist, none).
   */
  tipAngleDeg?: number;
  /**
   * For a *colour* tip (one whose `TipMask` carries `rgb` — Krita's "RGBA"
   * thick-paint brushes): paint the tip's own baked paint colours literally,
   * ignoring the picked colour (Krita-faithful). When false/absent the tip
   * instead *tints* — its value + hue-break enrich the colour you picked, so you
   * paint thick oil in any hue. No effect on plain alpha tips.
   */
  useTipColor?: boolean;
  /**
   * Recolour a colour (RGBA) tip: rotate its baked paint colours' `hue`
   * (−0.5..0.5 of the wheel) and scale `sat`/`val` (1 = unchanged). Lets you
   * take the same oil-daub tip into a different colour family. Absent = no
   * recolour. Ignored for plain alpha tips.
   */
  tipRecolor?: { hue: number; sat: number; val: number };
  /**
   * Optional sensor→curve dynamics. When a parameter is bound here it uses the
   * dynamics system; otherwise the legacy scalar path (sizePressure etc.) runs.
   */
  dynamics?: BrushDynamics;
  /**
   * Optional canvas grain/texture: pattern id, tile size (doc px), strength, and
   * `move` 0..1 — how much the grain follows the stroke (0 = canvas-fixed paper
   * tooth, 1 = the texture rolls along locked to the brush). Default 0.
   *
   * `random` shifts and turns the tile once per stroke, so overlapping
   * strokes don't line their repeats up (artist feedback round 21). Absent =
   * fixed to the canvas (paper tooth). Not per dab: a different sample at
   * every overlapping dab fills the tooth in and the texture disappears.
   *
   * `fill` 0..1 (v0.253.9): how much of a dab still reaches the tooth's
   * valleys, so how many passes fill the tooth with graphite. Absent = 0.12,
   * the floor every grain had before, so brushes and Brush paths saved
   * without it keep their look (the version marker).
   */
  grain?: { id: string; scale: number; strength: number; move?: number; random?: boolean; fill?: number };
  /**
   * How strongly the DOCUMENT paper's tooth bites this brush (0..1, default 1).
   * Scales the doc-paper strength the stamp shader thresholds against; 0 skips
   * the paper pass entirely.
   *
   * This is a medium property, not a preference. Ink, markers and screentone are
   * wet/solvent media that flood the tooth and read as high-contrast regardless
   * of the sheet, so they ship at 0 — before this they picked up pencil-like
   * white speckle on any textured paper (artist report). Dry media (pencil,
   * charcoal, pastel, dry ink) stay at 1, which is the whole point of paper.
   */
  paperResponse?: number;
  /**
   * Optional dual-brush mask: a second image tip multiplied into each dab in
   * dab-local space, so it rotates/scales **with** the stamp (unlike grain,
   * which is canvas-fixed). `id` references a brush tip; `strength` 0..1 blends
   * the effect. Krita's "masked brush". Only image tips carve (auto shapes are
   * ignored).
   */
  maskTip?: { id: string; strength: number };
  /**
   * Wet mixing (Photoshop Mixer-Brush style). Absent or `wetness` 0 = dry; any
   * wetness routes the stroke through the smudge pickup path.
   *   wetness — how strongly the brush picks up & smears the canvas (smear strength)
   *   load    — paint in the reservoir; depletes along the stroke (reloads each stroke)
   *   mix     — canvas-pickup vs reservoir-colour ratio (0 = all reservoir paint,
   *             1 = all canvas pickup)
   * The reservoir colour drifts toward the picked-up colour as you drag
   * (contamination), so wet strokes blend like real paint.
   */
  wet?: {
    wetness: number;
    load: number;
    mix: number;
    /**
     * Dab spacing of the wet path, as a fraction of the size (v0.256.3), with
     * each dab's amounts scaled to it. Absent = the classic 0.25, whose soft
     * disc shows as a bead every quarter size on a watercolour.
     */
    dabSpacing?: number;
    /**
     * Subtractive (Kubelka-Munk) colour mixing instead of RGB averaging, so wet
     * paint blends like real pigment (yellow + blue = green). See
     * `engine/color/pigment.ts`. Default false (legacy RGB lerp).
     */
    pigment?: boolean;
    /**
     * Shape the wet dab with the brush's own **tip** instead of a plain radial
     * disc, rotated along the stroke (v0.156.0). This is what lets a brush blend
     * paint *and keep its texture* — the smooth dab is why blending used to wipe
     * every mark's tooth away. Off = the classic smooth mixer dab.
     */
    tip?: boolean;
    /**
     * Blend mode (0..1): the dab levels the impasto relief it passes over rather
     * than building it, taking this fraction of the height off at full coverage.
     * The rest is a smoothing pass, so ridges soften instead of vanishing — an
     * oil blender knocking back impasto while the texture survives.
     */
    blend?: number;
  };
  /**
   * Opacity linearization (0..1, default 0.9). Rescales each dab's alpha so a
   * stroke reaches its target opacity independent of dab spacing/density
   * (MyPaint's `opaque_linearize`). 0 = raw accumulation (denser = darker).
   * No effect on opaque (flow≈1), wash, or scatter brushes.
   */
  opaqueLinearize?: number;
  /**
   * How the stroke composites into the active layer (default 'normal'). Lets a
   * brush paint *through* a blend mode — e.g. fire/glow brushes default to 'add'
   * so they bloom without the user changing the layer's blend mode.
   */
  blendMode?: BlendMode;
  /**
   * Stroke-end taper (comic-inker feel). `entry`/`exit` are lengths in doc px
   * over which the dab radius ramps from a fine point up to full size (entry)
   * and back down to a point (exit), independent of pressure. 0 = no taper
   * (default). Exit taper defers the stroke's tail until the pen lifts, so it's
   * best on small/medium brushes (inkers/liners) where dab spacing stays dense
   * enough that the shrinking tip doesn't bead.
   *
   * `fit` (v0.276.4): a stroke shorter than entry + exit shrinks both lengths
   * to fit, so a flick is a small pointed mark instead of nothing
   * (`taper-tail.ts` `taperFitScale`). Every stroke drawn now has it
   * (`effectiveBrush`); the preset data does not, so a vector path saved
   * before — which keeps its own brush copy, or is frozen to the preset —
   * redraws as it was (CLAUDE.md: an update never changes how an existing
   * drawing looks).
   */
  taper?: { entry: number; exit: number; fit?: boolean };
  /**
   * Airbrush: keep depositing dabs over time while the stroke is held, even when
   * the pointer is stationary (`rate` = dabs/second). Absent or 0 = off
   * (movement-driven only). Builds up with the brush's flow/buildup.
   */
  airbrush?: { rate: number };
  /**
   * Wet-engine fluid brush (Phase 1, docs/wet-engine-spec.md): the stroke
   * deposits **water + suspended pigment** into the drying simulation instead
   * of stamping pixels — the paint keeps blooming after pointer-up, mixes
   * into other wet strokes, and settles into the layer as it dries (with a
   * dark rim at the wet front).
   *   water   — wetness per dab: bloom distance and drying time
   *   pigment — pigment load per dab (0 = a pure water brush)
   * Needs float render targets (RGBA16F); on unsupported GPUs the brush
   * falls through to the normal dry stroke path.
   */
  fluid?: {
    water: number;
    pigment: number;
    /** Re-wet: fraction of settled layer paint each dab lifts back into the
     *  live sim (Rebelle's Water brush on DRIED paint). */
    rewet?: number;
    /** Blow: directed air stream — amplified drag + velocity impulse into the
     *  wet sim, no deposit. Only affects paint that is currently wet. */
    blow?: number;
    /** LIVE OILS: viscous, non-drying wet session — paint stays workable
     *  (push it with brushes/Blow) until dried with 💧 Dry. */
    oil?: boolean;
    /** Water halo (v0.199.2): water is laid `halo` times wider than the
     *  pigment (1 = none), so the stroke wets the paper around itself and the
     *  colour feathers out into it — wet-on-wet in a single stroke. */
    halo?: number;
  };
  /**
   * Impasto (wet-engine Phase 3): thick paint. Each wet dab also builds up
   * the layer's height field that the compositor relief-lights, so strokes
   * catch light along their ridges. `depth` 0..1. Only wet (smudge-path)
   * brushes build height today. Requires float render targets.
   */
  impasto?: { depth: number };
  /**
   * Watercolor settle pass at stroke flatten (wet-engine Phase 0, see
   * docs/wet-engine-spec.md): `edgeDarken` deepens the wash at the stroke rim
   * (the dried evaporation ring), `granulate` settles pigment into the brush's
   * `grain` pattern (no-op without one). Both 0..1, hue-preserving density
   * boosts. Only affects dry (non-`wet`) strokes — wet strokes deposit through
   * the smudge path, which never flattens. Ignored for erase/mask strokes.
   */
  settle?: SettleFx;
}

/** Library category for grouping presets (Krita/Procreate-style). */
export type BrushCategory =
  | 'Sketching'
  | 'Ink'
  | 'Marker'
  | 'Paint'
  | 'Watercolor'
  | 'Airbrush'
  | 'Eraser'
  | 'Charcoal & Chalk'
  | 'Texture & FX'
  | 'Nature'
  | 'Effects'
  | 'Nature Outline'
  | 'Portrait'
  | 'Manga';

/** Display order for category groups in the brush library. */
export const BRUSH_CATEGORIES: BrushCategory[] = [
  'Sketching',
  'Ink',
  'Manga',
  'Marker',
  'Paint',
  'Watercolor',
  'Airbrush',
  'Eraser',
  'Charcoal & Chalk',
  'Texture & FX',
  'Nature',
  'Effects',
  'Nature Outline',
  'Portrait',
];

/**
 * What the Eraser tool picks up the first time you use it (v0.151.0). The
 * eraser shares the working-brush machinery with the brush, so before this it
 * simply inherited whatever you were painting with — and erasing with e.g. the
 * Pencil (flow 0.85, flowPressure 0.6, paper grain 0.4) removes only part of
 * the alpha per dab and leaves speckle in the grain valleys, so it took three
 * or four passes to clear a mark. A dedicated flat, grainless eraser clears in
 * one. Pick any other brush as an eraser if you want its texture — that choice
 * is now remembered per tool.
 */
export const DEFAULT_ERASER_PRESET = 'eraser-hard';

export interface BrushPreset extends BrushSettings {
  id: string;
  name: string;
  category: BrushCategory;
}

/**
 * A small, representative set shown as the toolbar quick-select strip (the full
 * set lives in the library modal). Procreate/Krita keep only a few favorites on
 * the main bar so it stays tidy.
 */
export const BRUSH_FAVORITES: string[] = [
  'hard-round',
  'soft-round',
  'pencil',
  'ink',
  'comic-inker',
  'marker',
  'soft-airbrush',
  'watercolor',
  'bristle',
];

export const BRUSH_PRESETS: BrushPreset[] = [
  // ── Manga pens (docs/manga-spec.md P1) ────────────────────────────────────
  // The Clip Studio nib lineup, which is what a manga inker reaches for by
  // name. Every mechanism these need already shipped — `taper`, `stabilizer`,
  // `pressureCurve`, `wash` — so this is preset data and nothing else.
  //
  // They are deliberately separated by *pressure behaviour*, not just size: a
  // real nib's character is how hard you must press before it opens up. So the
  // set runs from soft-and-dramatic (G-pen) through firm-and-fine (Maru) to
  // completely unresponsive (Millipen), and `pressureCurve` carries most of
  // that difference. `wash: false` throughout the pens, so crossing your own
  // line stays solid black rather than darkening — which is what ink does.
  {
    // Gペン — the workhorse. Whips from hairline to bold, and a soft pressure
    // curve means a light touch already registers, which is what makes it feel
    // alive under the hand. The long exit taper is the signature whip-out.
    // (`comic-inker` in Ink is a tamer version of the same idea; this one has
    // the wider range and the softer response.)
    id: 'manga-g-pen',
    name: 'G-pen',
    category: 'Manga',
    size: 14,
    spacing: 0.05,
    hardness: 0.98,
    flow: 1,
    opacity: 1,
    sizePressure: 0.95,
    flowPressure: 0,
    smoothing: 0.3,
    wash: false,
    tiltStrength: 0.15,
    pressureCurve: 0.8,
    tipId: 'round',
    paperResponse: 0,
    taper: { entry: 18, exit: 34 },
  },
  {
    // 丸ペン (maru/mapping pen) — the finest nib: hair, eyelashes, hatching.
    // Firm curve on purpose (you must press for width), so fine detail stays
    // fine even when your hand leans in.
    id: 'manga-maru-pen',
    name: 'Maru Pen',
    category: 'Manga',
    size: 4,
    spacing: 0.04,
    hardness: 1,
    flow: 1,
    opacity: 1,
    sizePressure: 0.45,
    flowPressure: 0,
    smoothing: 0.35,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.5,
    tipId: 'round',
    paperResponse: 0,
    taper: { entry: 6, exit: 10 },
  },
  {
    // カブラペン (kabura/turnip pen) — between G and Maru. An even, dependable
    // contour line: enough variance to look drawn, not enough to surprise you.
    id: 'manga-kabura-pen',
    name: 'Kabura Pen',
    category: 'Manga',
    size: 9,
    spacing: 0.05,
    hardness: 0.98,
    flow: 1,
    opacity: 1,
    sizePressure: 0.6,
    flowPressure: 0,
    smoothing: 0.4,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1,
    tipId: 'round',
    paperResponse: 0,
    taper: { entry: 10, exit: 16 },
  },
  {
    // スクールペン — fine and firm, for backgrounds and effect lines where you
    // want a lot of strokes to sit together without any one of them shouting.
    id: 'manga-school-pen',
    name: 'School Pen',
    category: 'Manga',
    size: 6,
    spacing: 0.05,
    hardness: 0.99,
    flow: 1,
    opacity: 1,
    sizePressure: 0.5,
    flowPressure: 0,
    smoothing: 0.45,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.25,
    tipId: 'round',
    paperResponse: 0,
    taper: { entry: 8, exit: 12 },
  },
  {
    // ミリペン — a technical fineliner: dead uniform width, no taper, no
    // pressure response at all. The stabilizer is on because this is the pen
    // you rule long straight edges with.
    //
    // The uniformity is load-bearing, not stylistic: manga-spec P6 strokes
    // panel borders through this preset, and a border that tapered at its ends
    // or thinned under a light hand would not read as a frame.
    id: 'manga-millipen',
    name: 'Millipen',
    category: 'Manga',
    size: 5,
    spacing: 0.04,
    hardness: 1,
    flow: 1,
    opacity: 1,
    sizePressure: 0,
    flowPressure: 0,
    smoothing: 0.5,
    stabilizer: { enabled: true, strength: 0.45 },
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1,
    tipId: 'round',
    paperResponse: 0,
  },
  {
    // トーン削り — scraping highlights back out of a screentone. Painted on the
    // tone layer's MASK (`beginStroke` already allows that), so "scraping" is
    // just an eraser stroke there. `wash: true` because a scrape is all-or-
    // nothing: going back over a spot must not deepen it.
    id: 'manga-tone-scraper',
    name: 'Tone Scraper',
    category: 'Manga',
    size: 14,
    spacing: 0.05,
    hardness: 0.9,
    flow: 1,
    opacity: 1,
    sizePressure: 0,
    flowPressure: 0,
    smoothing: 0.3,
    wash: true,
    tiltStrength: 0,
    pressureCurve: 1,
    tipId: 'round',
    paperResponse: 0,
  },
  {
    // トーンぼかし — fading a tone off into nothing, again on the tone's mask.
    // Soft and buildup (`wash: false`), so repeated passes deepen the fade
    // gradually and you can feel your way to the gradient instead of stamping
    // it in one go.
    id: 'manga-tone-fade',
    name: 'Tone Fade',
    category: 'Manga',
    size: 40,
    spacing: 0.06,
    hardness: 0.15,
    flow: 0.3,
    opacity: 1,
    sizePressure: 0.2,
    flowPressure: 0.8,
    smoothing: 0.3,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 0.75,
    tipId: 'round',
    paperResponse: 0,
  },
  {
    id: 'hard-round',
    name: 'Hard Round',
    category: 'Sketching',
    size: 24,
    spacing: 0.1,
    hardness: 0.95,
    flow: 1,
    opacity: 1,
    sizePressure: 0.85,
    // Flat clean round: pressure tapers width only, not opacity — every stroke
    // lays the same solid tone (Procreate's monoline/hard-round feel).
    flowPressure: 0,
    smoothing: 0.25,
    wash: false,
    tiltStrength: 0.4,
    pressureCurve: 1.0,
    tipId: 'round',
  },
  // ── Erasers (v0.151.0) ──
  // Erasing is subtractive: what matters is *coverage per dab*. Flow 1 with no
  // flow-pressure and no grain means one pass clears completely — the property
  // a painting brush deliberately lacks. Size runs large (erasing is usually a
  // bigger gesture than drawing) and is remembered per tool anyway.
  {
    id: 'eraser-hard',
    name: 'Hard Eraser',
    category: 'Eraser',
    size: 40,
    spacing: 0.08,
    hardness: 0.95,
    flow: 1,
    opacity: 1,
    // Pressure tapers the *width* a little (so a light touch nibbles an edge),
    // never the coverage — a half-erased pixel is the thing being fixed here.
    sizePressure: 0.5,
    flowPressure: 0,
    smoothing: 0.25,
    wash: false,
    tiltStrength: 0.3,
    pressureCurve: 1.0,
    tipId: 'round',
  },
  {
    id: 'eraser-soft',
    name: 'Soft Eraser',
    category: 'Eraser',
    size: 60,
    spacing: 0.06,
    hardness: 0.12,
    flow: 1,
    opacity: 1,
    sizePressure: 0.5,
    flowPressure: 0,
    smoothing: 0.3,
    wash: false,
    tiltStrength: 0.3,
    pressureCurve: 1.0,
    tipId: 'round',
  },
  {
    id: 'eraser-square-hard',
    name: 'Square Hard',
    category: 'Eraser',
    // A hard square clears right into a corner without the round eraser's
    // scalloped edge — the classic block eraser.
    size: 40,
    spacing: 0.06,
    hardness: 1,
    flow: 1,
    opacity: 1,
    sizePressure: 0,
    flowPressure: 0,
    smoothing: 0.2,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'square',
  },
  {
    id: 'eraser-square-soft',
    name: 'Square Soft',
    category: 'Eraser',
    size: 50,
    spacing: 0.06,
    hardness: 0.3,
    flow: 1,
    opacity: 1,
    sizePressure: 0.4,
    flowPressure: 0,
    smoothing: 0.25,
    wash: false,
    tiltStrength: 0.2,
    pressureCurve: 1.0,
    tipId: 'square',
  },
  {
    id: 'eraser-spatter',
    name: 'Spatter Eraser',
    category: 'Eraser',
    // Breaks an edge up into flecks — for distressing a shape rather than
    // clearing it, the way a stiff bristle brush lifts dry paint.
    size: 55,
    spacing: 0.14,
    hardness: 0.8,
    flow: 1,
    opacity: 1,
    sizePressure: 0.5,
    flowPressure: 0.2,
    smoothing: 0.2,
    wash: false,
    tiltStrength: 0.4,
    pressureCurve: 1.2,
    tipId: 'spatter',
  },
  {
    id: 'eraser-textured',
    name: 'Textured Eraser',
    category: 'Eraser',
    size: 45,
    spacing: 0.1,
    hardness: 0.75,
    // Deliberately grainy and short of full flow: a kneaded-eraser feel for
    // lifting tone off charcoal/pastel rather than clearing to nothing.
    flow: 0.9,
    opacity: 1,
    sizePressure: 0.6,
    flowPressure: 0.25,
    smoothing: 0.2,
    wash: false,
    tiltStrength: 0.5,
    pressureCurve: 1.2,
    tipId: 'round',
    grain: { id: 'grain', scale: 40, strength: 0.3 },
  },
  {
    id: 'soft-airbrush',
    name: 'Soft Airbrush',
    category: 'Airbrush',
    size: 64,
    spacing: 0.08,
    hardness: 0.05,
    // With opacity linearization, `flow` is per-pass coverage (no longer
    // over-builds with overlap), so the old 0.12 read far too faint — a soft
    // airbrush wants a visible-but-light single pass that builds across strokes.
    // 0.35 built too fast for subtle gradients; the user picked 0.20 from a
    // side-by-side on 2026-12-24 (size 160, ~600 px/s, pressure up to 0.7:
    // one pass 13%, three 31%, held 1.5 s 38%; at 0.35: 23% / 49% / 59%).
    flow: 0.2,
    opacity: 1,
    sizePressure: 0.4,
    flowPressure: 0.8,
    smoothing: 0.3,
    wash: false,
    tiltStrength: 0.6,
    pressureCurve: 0.7,
    tipId: 'round',
    airbrush: { rate: 25 }, // sprays while held, like a real airbrush
  },
  {
    id: 'pencil',
    name: 'Pencil',
    category: 'Sketching',
    size: 8,
    // Tighter spacing for a continuous textured line (per-dab spacing keeps the
    // light-pressure end from going gappy).
    spacing: 0.15,
    hardness: 0.7,
    flow: 0.85,
    opacity: 1,
    sizePressure: 1,
    flowPressure: 0.6,
    smoothing: 0.15,
    wash: false,
    tiltStrength: 1.0,
    // Side-of-lead shading (v0.255.6): lean past a normal grip and the mark
    // grows up to 3× wider and 0.45× as dark — graphite laid on its side.
    tiltShade: TILT_SHADE_LEAD,
    pressureCurve: 1.4,
    tipId: 'round',
    // Pencil Tooth at 4× the old `paper` scale: the same pore size, a repeat
    // every 240 px. `fill` lets 2–3 passes work graphite into the tooth
    // (artist feedback round 48; v0.253.9).
    grain: { id: 'pencil-tooth', scale: 240, strength: 0.4, fill: GRAIN_FILL_PENCIL },
  },
  {
    id: 'ink',
    name: 'Ink',
    category: 'Ink',
    size: 9,
    spacing: 0.1,
    hardness: 0.98,
    flow: 1,
    opacity: 1,
    sizePressure: 1,
    flowPressure: 0,
    smoothing: 0.4,
    wash: false,
    tiltStrength: 0.2,
    pressureCurve: 1.0,
    tipId: 'round',
    paperResponse: 0,
  },
  {
    // Procreate's default lineart brush, by feel: crisp hard round, moderate
    // pressure→size with a 0.5 floor (lines never go wispy at light touch),
    // short symmetric end tapers, and — its signature — heavy stabilization:
    // high EMA smoothing plus the pulled-string stabilizer (StreamLine).
    id: 'studio-pen',
    name: 'Studio Pen',
    category: 'Ink',
    size: 10,
    spacing: 0.05,
    hardness: 0.98,
    flow: 1,
    opacity: 1,
    sizePressure: 0.5,
    flowPressure: 0,
    smoothing: 0.65,
    stabilizer: { enabled: true, strength: 0.5 },
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'round',
    paperResponse: 0,
    taper: { entry: 10, exit: 12 },
    dynamics: {
      size: [{ sensor: 'pressure', curve: [{ x: 0, y: 0.5 }, { x: 1, y: 1 }] }],
    },
  },
  {
    id: 'chalk',
    name: 'Chalk',
    category: 'Charcoal & Chalk',
    size: 26,
    spacing: 0.09,
    hardness: 0.5,
    flow: 0.9,
    opacity: 1,
    sizePressure: 0.5,
    flowPressure: 0.5,
    smoothing: 0.2,
    wash: false,
    tiltStrength: 0,
    // Side-of-the-stick shading (v0.255.6): lean past a normal grip and the
    // mark grows up to 3× wider and 0.45× as dark.
    tiltShade: TILT_SHADE_LEAD,
    pressureCurve: 1.0,
    tipId: 'chalk',
    dynamics: {
      size: [{ sensor: 'pressure', curve: [{ x: 0, y: 0.4 }, { x: 1, y: 1 }] }],
      flow: [{ sensor: 'random', curve: [{ x: 0, y: 0.6 }, { x: 1, y: 1 }] }],
    },
    // Fine isotropic sand that bites at the edges, not a coarse weave that
    // punches persistent holes through the solid core.
    grain: { id: 'paper', scale: 70, strength: 0.35 },
  },
  {
    id: 'spatter',
    name: 'Spatter',
    category: 'Texture & FX',
    size: 40,
    spacing: 0.5,
    hardness: 0.5,
    flow: 1,
    opacity: 1,
    sizePressure: 0.3,
    flowPressure: 0,
    smoothing: 0.2,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'spatter',
    dynamics: {
      scatter: 0.5,
      rotation: { source: 'none', jitter: 1 },
      size: [{ sensor: 'pressure', curve: [{ x: 0, y: 0.5 }, { x: 1, y: 1 }] }],
      flow: [{ sensor: 'random', curve: [{ x: 0, y: 0.4 }, { x: 1, y: 1 }] }],
      color: { hue: 0.04, sat: 0.15, val: 0.15 },
    },
  },
  {
    // Showcase of the dual-brush mask: a soft round carved by bristle streaks
    // (the mask rotates/scales with each dab).
    id: 'textured-round',
    name: 'Textured Round',
    category: 'Texture & FX',
    size: 48,
    spacing: 0.06,
    hardness: 0.6,
    flow: 0.9,
    opacity: 1,
    sizePressure: 0.5,
    flowPressure: 0.3,
    smoothing: 0.2,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'soft',
    maskTip: { id: 'bristle', strength: 0.85 },
  },
  {
    id: 'bristle',
    name: 'Bristle',
    category: 'Paint',
    size: 30,
    spacing: 0.05,
    hardness: 0.5,
    flow: 0.9,
    opacity: 1,
    sizePressure: 0.6,
    flowPressure: 0.3,
    smoothing: 0.25,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'bristle',
    dynamics: {
      rotation: { source: 'angle' }, // bristles rake along the stroke direction
      size: [
        { sensor: 'pressure', curve: [{ x: 0, y: 0.45 }, { x: 1, y: 1 }] },
        { sensor: 'speed', curve: [{ x: 0, y: 1 }, { x: 1, y: 0.55 }] }, // faster = thinner
      ],
    },
  },

  // ── Natural-media library (params guided by Krita's default presets) ──
  {
    // Krita d)_Ink-2_Fineliner: tiny circle, spacing ~0.1, opaque, little size var.
    id: 'fineliner',
    name: 'Fineliner',
    category: 'Ink',
    size: 3,
    spacing: 0.08,
    hardness: 0.98,
    flow: 1,
    opacity: 1,
    sizePressure: 0.15,
    flowPressure: 0,
    smoothing: 0.5,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'round',
    paperResponse: 0,
  },
  {
    // Showcase of pressure→hardness dynamics: a liner that's soft/feathered at a
    // light touch and crisp when you press, with pressure→size too.
    id: 'dynamic-liner',
    name: 'Dynamic Liner',
    category: 'Ink',
    size: 10,
    spacing: 0.06,
    hardness: 0.95,
    flow: 1,
    opacity: 1,
    sizePressure: 0.6,
    flowPressure: 0,
    smoothing: 0.4,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'round',
    paperResponse: 0,
    dynamics: {
      size: [{ sensor: 'pressure', curve: [{ x: 0, y: 0.25 }, { x: 1, y: 1 }] }],
      hardness: [{ sensor: 'pressure', curve: [{ x: 0, y: 0.35 }, { x: 1, y: 1 }] }],
    },
  },
  {
    // Krita d)_Ink-3_Gpen: smooth opaque pen with a touch more pressure→size.
    id: 'gel-pen',
    name: 'Gel Pen',
    category: 'Ink',
    size: 7,
    spacing: 0.07,
    hardness: 0.95,
    flow: 1,
    opacity: 1,
    sizePressure: 0.5,
    flowPressure: 0,
    smoothing: 0.35,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'round',
    paperResponse: 0,
  },
  {
    // Hand lettering in speech bubbles (v0.275.1). Letters are strokes of
    // 10–40 px, so what flatters a long contour ruins them: a taper measured in
    // px eats the whole stroke, a pulled string cuts O, U and S into straight
    // lines, and heavy smoothing stops a stroke short of where the pen lifted.
    // So: no taper, no stabilizer, hardly any smoothing, and only a little
    // width from pressure, for even, legible letters.
    id: 'lettering-pen',
    name: 'Lettering Pen',
    category: 'Ink',
    size: 6,
    spacing: 0.05,
    hardness: 0.98,
    flow: 1,
    opacity: 1,
    sizePressure: 0.2,
    flowPressure: 0,
    smoothing: 0.1,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'round',
    paperResponse: 0,
  },
  {
    // Expressive brush pen — big pressure→size range + tilt shaping (Sumi-e).
    id: 'sumi-e',
    name: 'Sumi-e Brush',
    category: 'Ink',
    size: 30,
    spacing: 0.06,
    hardness: 0.85,
    flow: 1,
    opacity: 1,
    sizePressure: 1,
    // Brush pen (Procreate ink-wash feel): pressure drives opacity as well as
    // size, so a light touch reads thinner *and* lighter.
    flowPressure: 0.5,
    smoothing: 0.2,
    wash: false,
    tiltStrength: 0.8,
    pressureCurve: 1.3,
    tipId: 'round',
    paperResponse: 0,
  },
  {
    // Brush pen — the pocket brush pen of comic and sketchbook artists: a soft
    // pointed tip full of black ink. Solid black at every pressure (no
    // pressure→flow, which is what makes Sumi-e an ink wash); a hairline under
    // a light hand and a wedge when pressed (slow start); the tip lies down
    // into a broad side stroke when the pen leans. No fixed taper: the points
    // come from the hand, so dots and short flicks keep their ink. The size
    // floor is 7% (2 px): at 4% the lightest tap was a 1 px dab that
    // anti-aliased away (darkest pixel 9 of 255), and a tap has to mark.
    id: 'brush-pen',
    name: 'Brush Pen',
    category: 'Ink',
    size: 28,
    spacing: 0.04,
    hardness: 0.96,
    flow: 1,
    opacity: 1,
    sizePressure: 1,
    flowPressure: 0,
    speedSize: 0.25,
    smoothing: 0.15,
    wash: false,
    tiltStrength: 0.6,
    tiltShade: { from: 0.5, size: 2.5, flow: 1 },
    pressureCurve: 1,
    tipId: 'round',
    paperResponse: 0,
    dynamics: {
      size: [{ sensor: 'pressure', interp: 'smooth', curve: [{ x: 0, y: 0.07 }, { x: 0.3, y: 0.12 }, { x: 0.6, y: 0.38 }, { x: 1, y: 1 }] }],
    },
  },
  {
    // Krita e)_Marker_*: very tight spacing, flat even colour that does NOT
    // over-build within a stroke → wash mode + an opacity cap below 1.
    id: 'marker',
    name: 'Marker',
    category: 'Marker',
    size: 30,
    spacing: 0.04,
    hardness: 0.9,
    flow: 1,
    opacity: 0.85,
    sizePressure: 0.1,
    flowPressure: 0,
    smoothing: 0.25,
    wash: true,
    tiltStrength: 0.3,
    pressureCurve: 1.0,
    tipId: 'round',
    paperResponse: 0.2,
  },
  {
    // Dry textured charcoal — image tip + coarse grain, pressure on size & flow.
    id: 'charcoal',
    name: 'Charcoal',
    category: 'Charcoal & Chalk',
    size: 24,
    spacing: 0.08,
    hardness: 0.4,
    flow: 0.9,
    opacity: 1,
    sizePressure: 0.6,
    flowPressure: 0.6,
    smoothing: 0.15,
    wash: false,
    tiltStrength: 0.5,
    // Side-of-lead shading (v0.255.6): lean past a normal grip and the mark
    // grows up to 3× wider and 0.45× as dark — graphite laid on its side.
    tiltShade: TILT_SHADE_LEAD,
    pressureCurve: 1.1,
    tipId: 'chalk',
    // Light tooth, not a stipple: a low grain cutoff keeps a hint of paper grain
    // while the stroke fills solid — Krita's charcoal reads solid, not speckled.
    // A high strength here re-introduces the persistent white gaps (field report).
    grain: { id: 'grain', scale: 50, strength: 0.28 },
  },
  {
    // Softer, broader chalk/pastel — gentle pressure, fine paper grain.
    id: 'soft-pastel',
    name: 'Soft Pastel',
    category: 'Charcoal & Chalk',
    size: 32,
    spacing: 0.07,
    hardness: 0.5,
    flow: 0.85,
    opacity: 1,
    sizePressure: 0.4,
    flowPressure: 0.5,
    smoothing: 0.2,
    wash: false,
    tiltStrength: 0,
    // Side-of-the-stick shading (v0.255.6): lean past a normal grip and the
    // mark grows up to 3× wider and 0.45× as dark.
    tiltShade: TILT_SHADE_LEAD,
    pressureCurve: 1.0,
    tipId: 'chalk',
    grain: { id: 'paper', scale: 60, strength: 0.4 },
  },
  {
    // Pastel C — soft chalk pastel over a strong paper tooth (Photoshop "Pastel"
    // dry-media feel): semi-dry, broken textured edge, builds up with pressure.
    // Buildup (not wash) so layered passes deepen the tone; a smooth press-to-
    // deepen flow ramp gives the chalky tonal range, and tilt broadens it for
    // side-of-stick shading. Heavier, toothier than Soft Pastel.
    id: 'pastel-c',
    name: 'Pastel C',
    category: 'Charcoal & Chalk',
    size: 28,
    spacing: 0.06,
    hardness: 0.45,
    flow: 0.85,
    opacity: 1,
    sizePressure: 0.4,
    flowPressure: 0.6,
    smoothing: 0.15,
    wash: false,
    tiltStrength: 0.5,
    // Side-of-the-stick shading (v0.255.6): lean past a normal grip and the
    // mark grows up to 3× wider and 0.45× as dark.
    tiltShade: TILT_SHADE_LEAD,
    pressureCurve: 1.0,
    tipId: 'chalk',
    dynamics: {
      flow: [
        {
          sensor: 'pressure',
          interp: 'smooth',
          curve: [{ x: 0, y: 0.25 }, { x: 0.5, y: 0.55 }, { x: 1, y: 1 }],
        },
      ],
    },
    grain: { id: 'paper', scale: 55, strength: 0.5 },
  },
  {
    // Krita j)_Watercolor / colorsmudge: soft, low-flow buildup that drags and
    // mixes the underlying colour (our wet path) over a paper grain. Transparent
    // (multiply) like the other watercolours — overlapping washes deepen and the
    // paper shows through, instead of an opaque cap.
    id: 'watercolor',
    name: 'Watercolor',
    category: 'Watercolor',
    blendMode: 'multiply',
    size: 42,
    spacing: 0.06,
    hardness: 0.2,
    flow: 0.4,
    opacity: 0.7,
    sizePressure: 0.3,
    flowPressure: 0.6,
    smoothing: 0.3,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'round',
    grain: { id: 'paper', scale: 90, strength: 0.25 },
    wet: { wetness: 0.75, load: 1, mix: 0.65, pigment: true, dabSpacing: 0.1 },
  },
  {
    // LIVE oils (v0.136.0): paint that STAYS wet on the canvas — come back a
    // minute later with a knife, Fan Blender stroke or Blow and it still
    // moves. Viscous and non-drying (no blooms, no runs); builds impasto
    // relief; dries only via 💧 Dry or interactions that force a dry.
    id: 'oil-paint-live',
    name: 'Oil Paint Live',
    category: 'Paint',
    size: 30,
    spacing: 0.06,
    hardness: 0.45,
    flow: 0.9,
    opacity: 1,
    sizePressure: 0.4,
    flowPressure: 0.3,
    smoothing: 0.25,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'round',
    fluid: { water: 0.9, pigment: 0.85, oil: true },
    impasto: { depth: 0.8 },
  },
  {
    // Krita i)_Wet_Paint / colorsmudge: bristly oil that smears & deposits paint.
    id: 'oil-paint',
    name: 'Oil Paint',
    category: 'Paint',
    size: 26,
    spacing: 0.05,
    hardness: 0.5,
    flow: 0.95,
    opacity: 1,
    sizePressure: 0.5,
    flowPressure: 0.3,
    smoothing: 0.25,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'bristle',
    dynamics: { rotation: { source: 'angle' } },
    wet: { wetness: 0.75, load: 1, mix: 0.5, pigment: true },
    impasto: { depth: 0.45 },
  },
  {
    // Krita k)_Blender_*: pushes existing colour around with almost no paint of
    // its own (mostly smear — a low wet rate keeps the deposit minimal).
    id: 'blender',
    name: 'Blender',
    category: 'Texture & FX',
    size: 30,
    spacing: 0.05,
    hardness: 0.5,
    flow: 1,
    opacity: 1,
    sizePressure: 0.4,
    flowPressure: 0,
    smoothing: 0.2,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'round',
    wet: { wetness: 0.75, load: 1, mix: 0.94, pigment: true },
  },
  {
    // Tighter, harder airbrush that still builds gradually (linearized flow).
    id: 'hard-airbrush',
    name: 'Hard Airbrush',
    category: 'Airbrush',
    size: 40,
    spacing: 0.06,
    hardness: 0.6,
    flow: 0.5,
    opacity: 1,
    sizePressure: 0.3,
    flowPressure: 0.7,
    smoothing: 0.25,
    wash: false,
    tiltStrength: 0.3,
    pressureCurve: 0.8,
    tipId: 'round',
    airbrush: { rate: 30 },
  },

  // ── Added library brushes (spread across categories) ──
  {
    // Soft graphite (6B): grainy, pressure-driven darkness, tilt broadens it.
    id: 'graphite',
    name: 'Graphite',
    category: 'Sketching',
    size: 7,
    spacing: 0.07,
    hardness: 0.55,
    flow: 0.85,
    opacity: 1,
    sizePressure: 0.7,
    flowPressure: 0.6,
    smoothing: 0.15,
    wash: false,
    tiltStrength: 0.6,
    // Side-of-lead shading (v0.255.6): lean past a normal grip and the mark
    // grows up to 3× wider and 0.45× as dark — graphite laid on its side.
    tiltShade: TILT_SHADE_LEAD,
    pressureCurve: 1.0,
    tipId: 'round',
    grain: { id: 'grain', scale: 36, strength: 0.32 },
  },
  {
    // Dry, rough ink — chalk tip over fine grain for a drybrush ink edge.
    id: 'dry-ink',
    name: 'Dry Ink',
    category: 'Ink',
    size: 11,
    spacing: 0.07,
    hardness: 0.85,
    flow: 1,
    opacity: 1,
    // Strong pressure→width so the drybrush ink tapers thin-to-thick like a real
    // loaded brush (matches the Sumi-e feel), not just lightens.
    sizePressure: 0.85,
    // Drybrush ink — expressive: pressure lightens the stroke (ink-wash feel).
    flowPressure: 0.4,
    smoothing: 0.3,
    wash: false,
    tiltStrength: 0.2,
    pressureCurve: 1.1,
    tipId: 'chalk',
    grain: { id: 'grain', scale: 34, strength: 0.3 },
  },
  {
    // Chisel marker — square nib + tilt for calligraphic edges; wash (no buildup).
    id: 'chisel-marker',
    name: 'Chisel Marker',
    category: 'Marker',
    size: 24,
    spacing: 0.05,
    hardness: 0.9,
    flow: 0.9,
    opacity: 0.92,
    sizePressure: 0.2,
    flowPressure: 0,
    smoothing: 0.2,
    wash: true,
    tiltStrength: 0.9,
    pressureCurve: 1.0,
    tipId: 'square',
    paperResponse: 0.2,
  },
  {
    // Twist calligraphy — a chisel nib whose edge follows the pen's BARREL
    // ROTATION (Apple Pencil Pro, Wacom Art Pen), not tilt. Rotate the pen to
    // change the stroke's angled edge like a real broad nib. A flat `ratio`
    // binding holds the nib elongated regardless of tilt so the twist reads.
    id: 'twist-calligraphy',
    name: 'Twist Calligraphy',
    category: 'Marker',
    size: 28,
    spacing: 0.04,
    hardness: 0.92,
    flow: 0.95,
    opacity: 0.95,
    sizePressure: 0.3,
    flowPressure: 0,
    smoothing: 0.2,
    wash: true,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'square',
    paperResponse: 0,
    dynamics: {
      rotation: { source: 'twist' },
      ratio: [
        {
          sensor: 'random',
          curve: [
            { x: 0, y: 0.34 },
            { x: 1, y: 0.34 },
          ],
        },
      ],
    },
  },
  {
    // Lost & Found Edge (v0.255.6, an idea from InkStudio): a wedge tip, hard
    // on one side and soft on the other, held along the stroke, so one pass
    // gives a crisp edge with a shadow fading off it — a jaw against the neck,
    // a cast shadow's edge. Pressure barely changes the width (size pressure
    // 0.3) and sets how dark it goes (flow pressure 0.5); a second stroke
    // builds on the first. Reverse the stroke to put the soft side on the
    // other side.
    id: 'lost-found-edge',
    name: 'Lost & Found Edge',
    category: 'Paint',
    size: 60,
    spacing: 0.05,
    hardness: 1,
    // Low flow on purpose: about 9 dabs overlap each pixel (measured), so at
    // 0.2 one pass builds to ~0.8 where the tip is solid and keeps the
    // wedge's fade where it is not. A high flow stacks the soft side back to
    // solid. (A preset cannot turn Wash on: that stays the user's.)
    flow: 0.2,
    opacity: 1,
    sizePressure: 0.3,
    flowPressure: 0.5,
    smoothing: 0.3,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'wedge',
    dynamics: { rotation: { source: 'angle' } },
  },
  {
    // Flat paint brush — square tip raked along the stroke; smears a little.
    // Mix 0.3 since v0.271.2: at 0.7 it was 70 % smear, so a new colour on a
    // painted layer barely showed (Sumedh, 2026-12-29: one white stroke over
    // grey moved it a quarter of the way, Acrylic half). Brushes saved by the
    // user and recorded strokes keep their own values.
    id: 'flat-brush',
    name: 'Flat Brush',
    category: 'Paint',
    size: 30,
    spacing: 0.05,
    hardness: 0.6,
    flow: 0.95,
    opacity: 1,
    sizePressure: 0.4,
    flowPressure: 0.3,
    smoothing: 0.2,
    wash: false,
    tiltStrength: 0.3,
    pressureCurve: 1.0,
    tipId: 'square',
    dynamics: { rotation: { source: 'angle' } },
    wet: { wetness: 0.75, load: 1, mix: 0.3, pigment: true },
  },
  {
    // Loose wet wash — very soft, low-flow watercolour that mixes underlying paint.
    id: 'wet-wash',
    name: 'Wet Wash',
    category: 'Watercolor',
    blendMode: 'multiply',
    size: 60,
    spacing: 0.05,
    hardness: 0.1,
    flow: 0.55,
    opacity: 0.6,
    sizePressure: 0.2,
    flowPressure: 0.5,
    smoothing: 0.3,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'round',
    grain: { id: 'paper', scale: 100, strength: 0.25 },
    // Strong wet pickup so it visibly drags and blends the underlying colour.
    wet: { wetness: 0.75, load: 1, mix: 0.3, pigment: true, dabSpacing: 0.1 },
  },
  {
    // Compressed charcoal — dark, dense, coarse grain; pressure on size & flow.
    id: 'compressed-charcoal',
    name: 'Compressed Charcoal',
    category: 'Charcoal & Chalk',
    size: 20,
    spacing: 0.07,
    hardness: 0.6,
    flow: 1,
    opacity: 1,
    sizePressure: 0.6,
    flowPressure: 0.4,
    smoothing: 0.15,
    wash: false,
    tiltStrength: 0.6,
    pressureCurve: 1.1,
    tipId: 'chalk',
    // Dense, dark stick — fills the most solid of the charcoals (light tooth only).
    grain: { id: 'grain', scale: 42, strength: 0.24 },
  },
  {
    // Krita f)_Charcoal_Rock_Soft: a soft, grainy charcoal whose tip is a
    // *randomised* chalk-chisel image hose (chalk_chisel_random_small.gih) — the
    // rocky tooth is the tip itself, not a canvas texture (Krita has Texture
    // off). Size barely tracks pressure (0.78→1); opacity is the main pressure
    // channel with a soft ease-in (full by ~0.76 pressure), so light passes stay
    // faint and build up. We map the hose to our chalk image tip + per-dab angle
    // jitter (the hose's random rotation) and a light coarse grain to stand in
    // for the chalk-chisel roughness.
    id: 'charcoal-rock-soft',
    name: 'Charcoal Rock Soft',
    category: 'Charcoal & Chalk',
    size: 38,
    spacing: 0.1,
    hardness: 0.5,
    flow: 1,
    opacity: 1,
    sizePressure: 0.22,
    flowPressure: 0.9,
    smoothing: 0.15,
    wash: false,
    tiltStrength: 0.3,
    pressureCurve: 1.0,
    tipId: 'chalk',
    // Coarse, rocky tooth but still fills solid (low cutoff) — the scale gives the
    // rock character, not deep gaps. Also drop the per-dab scatter that was
    // punching extra holes; the randomised tip already breaks up the mark.
    grain: { id: 'grain', scale: 60, strength: 0.3 },
    dynamics: {
      rotation: { source: 'none', jitter: 1 },
      size: [{ sensor: 'pressure', curve: [{ x: 0, y: 0.78 }, { x: 1, y: 1 }] }],
      flow: [{ sensor: 'pressure', curve: [{ x: 0, y: 0 }, { x: 0.1, y: 0.04 }, { x: 0.76, y: 1 }, { x: 1, y: 1 }] }],
    },
  },
  {
    // Soft glow — wide, fully-soft airbrush that builds up. Set the layer blend
    // mode to Add for a true light bloom.
    id: 'glow',
    name: 'Glow',
    category: 'Effects',
    blendMode: 'add',
    size: 56,
    spacing: 0.05,
    hardness: 0.0,
    flow: 0.22,
    opacity: 1,
    sizePressure: 0.25,
    flowPressure: 0.6,
    smoothing: 0.25,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 0.7,
    tipId: 'soft',
  },
  {
    // Fire — scattered warm flecks (use an orange/red colour); per-stamp hue,
    // saturation and value jitter give a flickering ember look.
    id: 'fire',
    name: 'Fire',
    category: 'Effects',
    blendMode: 'add',
    size: 46,
    spacing: 0.4,
    hardness: 0.4,
    flow: 0.9,
    opacity: 1,
    sizePressure: 0.3,
    flowPressure: 0,
    smoothing: 0.2,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'spatter',
    dynamics: {
      scatter: 0.6,
      rotation: { source: 'none', jitter: 1 },
      size: [{ sensor: 'pressure', curve: [{ x: 0, y: 0.5 }, { x: 1, y: 1 }] }],
      flow: [{ sensor: 'random', curve: [{ x: 0, y: 0.5 }, { x: 1, y: 1 }] }],
      color: { hue: 0.06, sat: 0.2, val: 0.25 },
    },
  },
  {
    // Flame — a continuous, soft glowing flame body (vs. Fire's scattered
    // flecks). Tapers with pressure and flickers via hue/value jitter; paint
    // upward with a warm colour, layer set to Add for a real flame glow.
    id: 'flame',
    name: 'Flame',
    category: 'Effects',
    blendMode: 'add',
    size: 40,
    spacing: 0.04,
    hardness: 0.1,
    flow: 0.5,
    opacity: 1,
    sizePressure: 0.7,
    flowPressure: 0.5,
    smoothing: 0.3,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 0.8,
    tipId: 'soft',
    dynamics: {
      scatter: 0.12,
      size: [{ sensor: 'pressure', curve: [{ x: 0, y: 0.25 }, { x: 1, y: 1 }] }],
      flow: [{ sensor: 'random', curve: [{ x: 0, y: 0.7 }, { x: 1, y: 1 }] }],
      color: { hue: 0.05, sat: 0.15, val: 0.2 },
    },
  },
  {
    // Sparkle — tiny scattered bright dots of varying size; great for stars/magic.
    id: 'sparkle',
    name: 'Sparkle',
    category: 'Effects',
    blendMode: 'add',
    size: 26,
    spacing: 0.6,
    hardness: 0.9,
    flow: 1,
    opacity: 1,
    sizePressure: 0.2,
    flowPressure: 0,
    smoothing: 0.2,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'round',
    dynamics: {
      scatter: 0.85,
      rotation: { source: 'none', jitter: 1 },
      size: [{ sensor: 'random', curve: [{ x: 0, y: 0.2 }, { x: 1, y: 1 }] }],
      flow: [{ sensor: 'random', curve: [{ x: 0, y: 0.5 }, { x: 1, y: 1 }] }],
      color: { hue: 0.02, sat: 0.1, val: 0.3 },
    },
  },
  {
    // Embers — soft scattered glowing specks drifting off the stroke.
    id: 'embers',
    name: 'Embers',
    category: 'Effects',
    blendMode: 'add',
    size: 32,
    spacing: 0.5,
    hardness: 0.2,
    flow: 0.85,
    opacity: 1,
    sizePressure: 0.3,
    flowPressure: 0,
    smoothing: 0.2,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'soft',
    dynamics: {
      scatter: 0.7,
      rotation: { source: 'none', jitter: 1 },
      size: [{ sensor: 'random', curve: [{ x: 0, y: 0.3 }, { x: 1, y: 1 }] }],
      flow: [{ sensor: 'random', curve: [{ x: 0, y: 0.4 }, { x: 1, y: 1 }] }],
      color: { hue: 0.05, sat: 0.2, val: 0.25 },
    },
  },
  {
    // Clouds — lumpy "cauliflower" cloud tip (per-dab rotation jitter so the
    // lobes never align), mottled grain, low-flow buildup, and airbrush dwell so
    // holding in place piles up density into volumetric cloud masses. Paint a
    // light colour on its own layer (normal blend).
    id: 'clouds',
    name: 'Clouds',
    category: 'Effects',
    size: 150,
    spacing: 0.05,
    hardness: 0.0,
    flow: 0.09,
    opacity: 1,
    sizePressure: 0.2,
    flowPressure: 0.5,
    smoothing: 0.3,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 0.8,
    tipId: 'cloud',
    grain: { id: 'grain', scale: 96, strength: 0.5, move: 0.15 },
    dynamics: {
      scatter: 0.22,
      rotation: { source: 'none', jitter: 1 },
      size: [{ sensor: 'random', curve: [{ x: 0, y: 0.65 }, { x: 1, y: 1 }] }],
    },
    opaqueLinearize: 0,
    airbrush: { rate: 22 },
  },
  {
    // Fog / Mist — very wide, very soft, very low flow: a near-featureless pale
    // haze for atmospheric depth (smoother than Clouds — faint, high-scale grain
    // only). Airbrush dwell builds the haze in place. Lower the layer opacity for
    // distance.
    id: 'fog',
    name: 'Fog',
    category: 'Effects',
    size: 240,
    spacing: 0.05,
    hardness: 0.0,
    flow: 0.045,
    opacity: 1,
    sizePressure: 0.15,
    flowPressure: 0.4,
    smoothing: 0.4,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 0.8,
    tipId: 'soft',
    grain: { id: 'grain', scale: 160, strength: 0.2, move: 0 },
    opaqueLinearize: 0,
    airbrush: { rate: 16 },
  },
  {
    // Smoke — soft plume that **thins with stroke speed** (fast flicks taper into
    // wisps) plus rotation jitter, scatter and grain for turbulence. Buildup so
    // overlapping drifts darken. Paint upward in curves.
    id: 'smoke',
    name: 'Smoke',
    category: 'Effects',
    size: 96,
    spacing: 0.04,
    hardness: 0.05,
    flow: 0.12,
    opacity: 1,
    sizePressure: 0.3,
    flowPressure: 0.5,
    smoothing: 0.3,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 0.85,
    tipId: 'soft',
    grain: { id: 'grain', scale: 64, strength: 0.5, move: 0.2 },
    dynamics: {
      scatter: 0.25,
      rotation: { source: 'none', jitter: 1 },
      // random base variation × speed thinning (faster → smaller → wisps).
      size: [
        { sensor: 'random', curve: [{ x: 0, y: 0.6 }, { x: 1, y: 1 }] },
        { sensor: 'speed', curve: [{ x: 0, y: 1 }, { x: 1, y: 0.4 }] },
      ],
      flow: [{ sensor: 'random', curve: [{ x: 0, y: 0.6 }, { x: 1, y: 1 }] }],
    },
    opaqueLinearize: 0,
  },
  {
    // Nebula — soft scattered cosmic gas on Add. Hue jitter is kept TIGHT (~⅛ of
    // the wheel) so it stays in a coherent family around your picked colour, with
    // strong value/sat jitter for glowing brightness variation. Pair with
    // Starfield on top over a dark layer.
    id: 'nebula',
    name: 'Nebula',
    category: 'Effects',
    blendMode: 'add',
    size: 110,
    spacing: 0.08,
    hardness: 0.0,
    flow: 0.14,
    opacity: 1,
    sizePressure: 0.25,
    flowPressure: 0.3,
    smoothing: 0.3,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 0.9,
    tipId: 'cloud',
    grain: { id: 'grain', scale: 80, strength: 0.45, move: 0.1 },
    dynamics: {
      scatter: 0.55,
      rotation: { source: 'none', jitter: 1 },
      size: [{ sensor: 'random', curve: [{ x: 0, y: 0.5 }, { x: 1, y: 1 }] }],
      flow: [{ sensor: 'random', curve: [{ x: 0, y: 0.5 }, { x: 1, y: 1 }] }],
      color: { hue: 0.13, sat: 0.35, val: 0.45 },
    },
  },
  {
    // Starfield — dense field of stars on the soft 4-point **star** tip. The size
    // distribution is power-law (concave curve): most dabs are near-points, a
    // rare few bloom into bright spiked stars. Scatter spreads them off the path.
    id: 'starfield',
    name: 'Starfield',
    category: 'Effects',
    blendMode: 'add',
    size: 18,
    spacing: 0.35,
    spacingJitter: 0.8,
    hardness: 0.85,
    flow: 1,
    opacity: 1,
    sizePressure: 0.15,
    flowPressure: 0,
    smoothing: 0.2,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'star',
    dynamics: {
      scatter: 0.92,
      rotation: { source: 'none', jitter: 1 },
      // Power-law: ~70% of the random range maps to tiny points (0.06..0.16),
      // the top ~30% ramps up to full-size bright stars.
      size: [{ sensor: 'random', curve: [{ x: 0, y: 0.06 }, { x: 0.7, y: 0.16 }, { x: 1, y: 1 }] }],
      flow: [{ sensor: 'random', curve: [{ x: 0, y: 0.4 }, { x: 1, y: 1 }] }],
      color: { hue: 0.05, sat: 0.15, val: 0.35 },
    },
  },
  {
    // Electric — a thin glowing energy line on Add: a crisp bright core (high
    // hardness) that blooms where the jittered path overlaps itself. Strong
    // scatter + spacing jitter make it crackle erratically like an arc. NOTE: a
    // brush can't *branch* — a true branching-bolt generator is still on the
    // roadmap; this is the freehand "energy/spark" tool. Pale blue-white on a
    // dark layer.
    id: 'lightning',
    name: 'Electric',
    category: 'Effects',
    blendMode: 'add',
    size: 6,
    spacing: 0.05,
    spacingJitter: 0.7,
    hardness: 0.8,
    flow: 0.95,
    opacity: 1,
    sizePressure: 0.5,
    flowPressure: 0.2,
    smoothing: 0.15,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'round',
    dynamics: {
      scatter: 0.5,
      size: [{ sensor: 'random', curve: [{ x: 0, y: 0.4 }, { x: 1, y: 1 }] }],
      flow: [{ sensor: 'random', curve: [{ x: 0, y: 0.7 }, { x: 1, y: 1 }] }],
    },
  },

  // ── Comics & illustration kit ──
  {
    // Crowquill (user request 2026-12-24): a fine, very flexible dip nib. Its
    // character is how hard you must press before it opens up: a firm curve
    // (2.8), so a light hand stays a hairline and only a hard press swells the
    // line. Size pressure 0.8 keeps the hairline at 20% of the size (2 px): at
    // 1.35 px a hard dab covers less than a pixel and the line reads grey. At
    // size 10, after the default pen curve: raw pressure 0.1 → 2.1 px,
    // 0.3 → 2.8 px, 0.6 → 4.9 px, 0.9 → 8.5 px, 1 → 10 px. A wider range than
    // the Maru pen (curve 1.5) and firmer. Fast
    // strokes thin a little (speedSize), as a nib skating over paper does.
    // A short entry and a sharp lift-off. Opaque, no build-up: ink.
    id: 'crowquill',
    name: 'Crowquill',
    category: 'Ink',
    size: 10,
    spacing: 0.04,
    hardness: 1,
    flow: 1,
    opacity: 1,
    sizePressure: 0.8,
    flowPressure: 0,
    speedSize: 0.2,
    smoothing: 0.3,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 2.8,
    tipId: 'round',
    paperResponse: 0,
    taper: { entry: 5, exit: 22 },
  },
  {
    // The workhorse comic inker: crisp opaque line, strong pressure→size, and
    // entry/exit taper for confident tapering strokes (the G-pen feel).
    id: 'comic-inker',
    name: 'Comic Inker',
    category: 'Ink',
    size: 12,
    spacing: 0.05,
    hardness: 0.97,
    flow: 1,
    opacity: 1,
    sizePressure: 0.85,
    flowPressure: 0,
    smoothing: 0.4,
    wash: false,
    tiltStrength: 0.2,
    pressureCurve: 1.1,
    tipId: 'round',
    paperResponse: 0,
    taper: { entry: 16, exit: 26 },
  },
  {
    // Hard chisel inker — square nib with crisp, fully-opaque edges. Under pen
    // tilt the nib elongates into an angled chisel (calligraphic thick/thin, like
    // Chisel Marker but harder + opaque); with mouse/finger it's a clean uniform
    // hard nib. wash:false keeps overlaps solid black; tapered ends for clean ink.
    id: 'chisel-inker',
    name: 'Chisel Inker',
    category: 'Ink',
    size: 18,
    spacing: 0.04,
    hardness: 1.0,
    flow: 1,
    opacity: 1,
    sizePressure: 0.7,
    flowPressure: 0,
    smoothing: 0.35,
    wash: false,
    tiltStrength: 1.0,
    pressureCurve: 1.1,
    tipId: 'square',
    paperResponse: 0,
    taper: { entry: 12, exit: 20 },
  },
  {
    // Flatting brush: hard-edged, fully opaque, no pressure variance — for
    // laying clean colour flats under line art. Wash (no buildup) so overlaps
    // stay a single even tone.
    id: 'flatting',
    name: 'Flatting',
    category: 'Marker',
    size: 40,
    spacing: 0.04,
    hardness: 0.99,
    flow: 1,
    opacity: 1,
    sizePressure: 0,
    flowPressure: 0,
    smoothing: 0.2,
    wash: true,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'round',
    paperResponse: 0,
  },
  {
    // Gouache: opaque matte body colour that covers and lightly mixes, over a
    // faint paper tooth (distinct from glossy oil).
    id: 'gouache',
    name: 'Gouache',
    category: 'Paint',
    size: 28,
    spacing: 0.05,
    hardness: 0.7,
    flow: 1,
    opacity: 1,
    sizePressure: 0.4,
    flowPressure: 0.2,
    smoothing: 0.25,
    wash: false,
    tiltStrength: 0.2,
    pressureCurve: 1.0,
    tipId: 'round',
    grain: { id: 'paper', scale: 80, strength: 0.15 },
    wet: { wetness: 0.75, load: 1, mix: 0.5, pigment: true },
  },
  {
    // Palette knife: hard square edge that smears existing paint with very
    // little deposit of its own; rakes along the stroke direction.
    id: 'palette-knife',
    name: 'Palette Knife',
    category: 'Paint',
    size: 36,
    spacing: 0.04,
    hardness: 0.85,
    flow: 0.7,
    opacity: 1,
    sizePressure: 0.3,
    flowPressure: 0,
    smoothing: 0.2,
    wash: false,
    tiltStrength: 0.4,
    pressureCurve: 1.0,
    tipId: 'square',
    dynamics: { rotation: { source: 'angle' } },
    wet: { wetness: 0.75, load: 1, mix: 0.2, pigment: true },
  },
  {
    // Stipple: scattered hard dots whose size rides pressure — for stippled
    // shading and organic texture (skin, foliage, grain).
    id: 'stipple',
    name: 'Stipple',
    category: 'Texture & FX',
    size: 24,
    spacing: 0.5,
    hardness: 0.85,
    flow: 1,
    opacity: 1,
    sizePressure: 0.4,
    flowPressure: 0,
    smoothing: 0.15,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'round',
    dynamics: {
      scatter: 0.6,
      size: [{ sensor: 'pressure', curve: [{ x: 0, y: 0.4 }, { x: 1, y: 1 }] }],
      flow: [{ sensor: 'random', curve: [{ x: 0, y: 0.6 }, { x: 1, y: 1 }] }],
    },
  },
  {
    // Screentone: lays down a regular halftone dot pattern wherever it passes —
    // manga/comic shading. Pick a grey/black; raise the brush size for big
    // fills. Grain `scale` controls dot frequency.
    id: 'screentone',
    name: 'Screentone',
    category: 'Marker',
    size: 50,
    spacing: 0.04,
    hardness: 0.95,
    flow: 1,
    opacity: 1,
    sizePressure: 0,
    flowPressure: 0,
    smoothing: 0.2,
    wash: true,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'round',
    paperResponse: 0,
    grain: { id: 'halftone', scale: 20, strength: 1 },
  },

  // ── Graphite pencil family (H→B grades + specialty) ──
  {
    // 6B: the softest, darkest graphite. Size, darkness AND edge are driven by
    // explicit pressure→response curves (the Size/Flow/Hardness curve editors in
    // the brush panel), not the scalar sizePressure/flowPressure/pressureCurve —
    // those are inert while these bindings exist. The curves give a wide,
    // shapeable range you can tune by eye: a faint, feathered, toothy touch that
    // presses up to a rich near-black with a crisper edge. Coarse grain keeps the
    // tooth; tilt broadens it for side-of-lead shading.
    id: 'pencil-6b',
    name: '6B Pencil',
    category: 'Sketching',
    size: 19,
    spacing: 0.07,
    hardness: 0.5,
    flow: 1,
    opacity: 1,
    sizePressure: 0.5,
    flowPressure: 0.9,
    smoothing: 0.15,
    wash: false,
    tiltStrength: 0.7,
    // Side-of-lead shading (v0.255.6): lean past a normal grip and the mark
    // grows up to 3× wider and 0.45× as dark — graphite laid on its side.
    tiltShade: TILT_SHADE_LEAD,
    pressureCurve: 1.0,
    tipId: 'round',
    dynamics: {
      // Flow→pressure: rises FAST so normal drawing pressure already lays dark
      // graphite, and a firm press is near-black (base flow 1.0). A light touch
      // still reads (0.22) for faint shading; the curve is convex (steep early,
      // levelling near the top) rather than the old concave ramp that stayed
      // light until you nearly maxed out the pen.
      flow: [
        {
          sensor: 'pressure',
          interp: 'smooth',
          curve: [{ x: 0, y: 0.22 }, { x: 0.25, y: 0.62 }, { x: 0.55, y: 0.9 }, { x: 1, y: 1 }],
        },
      ],
      // Size→pressure: a soft 6B lead has wide width range — a light touch is
      // skinny graphite, bearing down lays a broad dark stroke (stronger taper
      // to match the Sumi-e thick-thin feel).
      size: [{ sensor: 'pressure', curve: [{ x: 0, y: 0.3 }, { x: 1, y: 1 }] }],
      // Hardness→pressure: feathered at a light touch, crisper when pressed
      // (multiplies the base 0.5 hardness, so it never gets hard-edged).
      hardness: [{ sensor: 'pressure', curve: [{ x: 0, y: 0.6 }, { x: 1, y: 1 }] }],
    },
    // Lighter tooth so a firm press can reach near-black (the grain was capping
    // max darkness); still enough bite for a graphite texture.
    grain: { id: 'grain', scale: 30, strength: 0.28 },
  },
  {
    // Mechanical pencil: ultra-fine, near-constant width, precise. Barely any
    // size variance; a touch of stabilizer for clean technical strokes.
    id: 'mechanical-pencil',
    name: 'Mechanical Pencil',
    category: 'Sketching',
    size: 2.5,
    spacing: 0.08,
    hardness: 0.85,
    flow: 0.9,
    opacity: 1,
    sizePressure: 0.15,
    flowPressure: 0.3,
    smoothing: 0.3,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.2,
    tipId: 'round',
    grain: { id: 'grain', scale: 28, strength: 0.15 },
  },
  {
    // Colored pencil: waxy, semi-opaque buildup that layers over its own tooth
    // (Prismacolor feel). Buildup (not wash) so repeated passes deepen the tone;
    // paper grain for the characteristic broken edge.
    id: 'colored-pencil',
    name: 'Colored Pencil',
    category: 'Sketching',
    size: 8,
    spacing: 0.07,
    hardness: 0.5,
    flow: 0.6,
    opacity: 1,
    // Stronger pressure→width: a light touch lays a fine coloured line, pressing
    // broadens it for the same thick-thin range as the graphite pencils.
    sizePressure: 0.7,
    flowPressure: 0.7,
    smoothing: 0.15,
    wash: false,
    tiltStrength: 0.4,
    pressureCurve: 1.1,
    tipId: 'round',
    grain: { id: 'paper', scale: 50, strength: 0.4 },
  },

  // ── Transparent watercolor & more oils ──
  // Watercolors use blendMode 'multiply' — real watercolor pigment is
  // transparent, so overlapping washes deepen and the white paper (lower
  // layers) shows through, instead of an opaque cap. opacity < 1 keeps a single
  // pass light; layering does the darkening, like wet pigment glazes.
  {
    // Broad flat transparent wash. Wash mode keeps one pass even (no streaky
    // over-build within the stroke); the `pigment` glaze makes overlapping
    // washes mix subtractively (yellow over blue = green), like real pigment.
    id: 'watercolor-wash',
    name: 'Watercolor Wash',
    category: 'Watercolor',
    blendMode: 'pigment',
    size: 70,
    spacing: 0.05,
    hardness: 0.15,
    flow: 0.5,
    opacity: 0.5,
    sizePressure: 0.15,
    flowPressure: 0.4,
    smoothing: 0.3,
    wash: true,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'round',
    // Faint paper tooth → subtle granulation as pigment settles.
    grain: { id: 'paper', scale: 110, strength: 0.2 },
    // Dried rim + pigment settling into the paper on flatten (wet-engine P0).
    settle: { edgeDarken: 0.55, granulate: 0.35 },
  },
  {
    // Wet-on-wet: soft blooming edges that drag and mix the underlying colour
    // (wet pickup path). Transparent (multiply) with stronger granulation.
    id: 'watercolor-wet',
    name: 'Wet-on-Wet',
    category: 'Watercolor',
    blendMode: 'multiply',
    size: 56,
    spacing: 0.05,
    hardness: 0.05,
    flow: 0.45,
    opacity: 0.55,
    sizePressure: 0.2,
    flowPressure: 0.5,
    smoothing: 0.35,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'round',
    grain: { id: 'paper', scale: 90, strength: 0.3 },
    wet: { wetness: 0.7, load: 1, mix: 0.5, pigment: true, dabSpacing: 0.1 },
  },
  {
    // LIVE watercolor (wet engine): deposits into the drying simulation — the
    // wash keeps spreading after you lift, blooms into wet neighbours, and
    // dries with a darker rim. Balanced water/pigment for general painting.
    id: 'watercolor-live',
    name: 'Watercolor Live',
    category: 'Watercolor',
    size: 44,
    spacing: 0.12,
    hardness: 0.2,
    flow: 0.6,
    opacity: 0.8,
    sizePressure: 0.2,
    flowPressure: 0.4,
    smoothing: 0.3,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'round',
    fluid: { water: 1.0, pigment: 0.75 },
  },
  {
    // LIVE wet-on-wet: very watery — wide blooms, long drying, light pigment.
    id: 'watercolor-live-wet',
    name: 'Wet-on-Wet Live',
    category: 'Watercolor',
    size: 56,
    spacing: 0.12,
    hardness: 0.15,
    flow: 0.5,
    opacity: 0.7,
    sizePressure: 0.2,
    flowPressure: 0.4,
    smoothing: 0.35,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'round',
    // Halo (v0.199.2): its water reaches 1.5× past its colour, so a stroke
    // wets the paper around itself and feathers into it — the wet-on-wet
    // look that the old spread-into-dry-paper physics used to give it.
    fluid: { water: 1.6, pigment: 0.65, halo: 1.5 },
  },
  {
    // Pure water: no pigment — re-wets suspended paint so it blooms further,
    // AND (v0.135.0) lifts DRIED paint on the layer back into the sim, so old
    // washes bloom, run and edge-darken again — Rebelle's signature Water brush.
    id: 'water-brush',
    name: 'Water',
    category: 'Watercolor',
    size: 56,
    spacing: 0.12,
    hardness: 0.15,
    flow: 0.5,
    opacity: 0.5,
    sizePressure: 0.2,
    flowPressure: 0.3,
    smoothing: 0.35,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'round',
    fluid: { water: 1.6, pigment: 0, rewet: 0.9 },
  },
  {
    // Blow (v0.135.0): a directed air stream — shoves wet paint along the
    // stroke like blowing through a straw on wet ink. No water, no pigment;
    // does nothing unless something is currently wet.
    id: 'blow',
    name: 'Blow',
    category: 'Watercolor',
    size: 90,
    spacing: 0.1,
    hardness: 0.1,
    flow: 0.5,
    opacity: 1,
    sizePressure: 0,
    flowPressure: 0,
    smoothing: 0.3,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'round',
    fluid: { water: 0, pigment: 0, blow: 1 },
  },
  {
    // Dry brush: broken pigment skipping over rough paper tooth — chalk tip +
    // coarse grain for the characteristic ragged watercolour edge. Overlaps glaze
    // subtractively (`pigment`), so layered colours mix like real paint.
    id: 'watercolor-dry',
    name: 'Dry Brush',
    category: 'Watercolor',
    blendMode: 'pigment',
    size: 40,
    spacing: 0.06,
    hardness: 0.4,
    flow: 0.6,
    opacity: 0.6,
    sizePressure: 0.4,
    flowPressure: 0.5,
    smoothing: 0.2,
    wash: false,
    tiltStrength: 0.3,
    pressureCurve: 1.1,
    tipId: 'chalk',
    grain: { id: 'grain', scale: 40, strength: 0.45 },
    // Ragged edges darken as they dry; coarse granulation to match the tooth.
    settle: { edgeDarken: 0.45, granulate: 0.5 },
  },
  {
    // Impasto: thick, opaque oil with canvas tooth that smears the paint under
    // it as you drag (heavy load, moderate pickup). Rakes along the stroke.
    id: 'impasto',
    name: 'Impasto',
    category: 'Paint',
    size: 30,
    spacing: 0.04,
    hardness: 0.6,
    flow: 1,
    opacity: 1,
    sizePressure: 0.5,
    flowPressure: 0.2,
    smoothing: 0.2,
    wash: false,
    tiltStrength: 0.3,
    pressureCurve: 1.0,
    tipId: 'bristle',
    grain: { id: 'canvas', scale: 60, strength: 0.3 },
    dynamics: { rotation: { source: 'angle' } },
    wet: { wetness: 0.6, load: 1, mix: 0.6, pigment: true },
    // Now impasto in fact, not just name: builds relief the compositor lights.
    impasto: { depth: 1 },
  },
  {
    // Fan blender: soft bristle fan that pushes and blends wet oil with almost
    // no paint of its own (high mix = mostly canvas pickup). For softening edges.
    id: 'fan-blender',
    name: 'Fan Blender',
    category: 'Paint',
    size: 38,
    spacing: 0.04,
    hardness: 0.4,
    flow: 0.8,
    opacity: 1,
    sizePressure: 0.3,
    flowPressure: 0.2,
    smoothing: 0.25,
    wash: false,
    tiltStrength: 0.3,
    pressureCurve: 1.0,
    tipId: 'bristle',
    dynamics: { rotation: { source: 'angle' } },
    wet: { wetness: 0.85, load: 1, mix: 0.85, pigment: true },
  },

  // ── Painting workhorses (Phase-1 painterly additions) ──
  {
    // Soft Round — the all-purpose digital-painting brush for rendering and
    // modelling forms: a soft-medium edge where pressure drives BOTH size and
    // opacity, building up with overlap (buildup, not wash). Distinct from the
    // hard, flat-tone `hard-round` and the spray-style `soft-airbrush`. No grain
    // or wet — clean colour you layer to sculpt value.
    id: 'soft-round',
    name: 'Soft Round',
    category: 'Paint',
    size: 30,
    spacing: 0.06,
    hardness: 0.4,
    flow: 0.6,
    opacity: 1,
    sizePressure: 0.5,
    flowPressure: 0.8,
    smoothing: 0.25,
    wash: false,
    tiltStrength: 0.2,
    pressureCurve: 1.0,
    tipId: 'round',
  },
  {
    // Oil Pastel — waxy, vivid stick that lays thick, slightly smeary colour over
    // a paper tooth (light wet pickup blends the wax). Buildup so layered passes
    // deepen. Distinct from the dry chalk pastels: oilier, denser, glossier.
    id: 'oil-pastel',
    name: 'Oil Pastel',
    category: 'Charcoal & Chalk',
    size: 26,
    spacing: 0.05,
    hardness: 0.55,
    flow: 0.9,
    opacity: 1,
    sizePressure: 0.4,
    flowPressure: 0.5,
    smoothing: 0.18,
    wash: false,
    tiltStrength: 0.4,
    pressureCurve: 1.0,
    tipId: 'chalk',
    grain: { id: 'paper', scale: 55, strength: 0.28 },
    wet: { wetness: 0.4, load: 1, mix: 0.5, pigment: true },
  },
  {
    // Acrylic — matte, chunky body colour with a canvas tooth that rakes along
    // the stroke and lightly mixes underlying paint. The matte counterpart to the
    // glossy `oil-paint`; the canvas grain is the defining difference.
    id: 'acrylic',
    name: 'Acrylic',
    category: 'Paint',
    size: 30,
    spacing: 0.05,
    hardness: 0.7,
    flow: 1,
    opacity: 1,
    sizePressure: 0.4,
    flowPressure: 0.2,
    smoothing: 0.2,
    wash: false,
    tiltStrength: 0.3,
    pressureCurve: 1.0,
    tipId: 'square',
    grain: { id: 'canvas', scale: 34, strength: 0.22 },
    dynamics: { rotation: { source: 'angle' } },
    wet: { wetness: 0.5, load: 1, mix: 0.4, pigment: true },
  },
  {
    // Thick Paint — a colour (RGBA) tip: each dab is a loaded flat-brush daub of
    // oil paint (bristle ridges + picked-up value/hue variation). `useTipColor`
    // is off, so it *tints* to your colour — thick oil in any hue, with impasto
    // value ridges and a warm/cool break for broken-colour richness. Rakes along
    // the stroke like a real brush. Krita's RGBA thick-paint feel.
    id: 'thick-paint',
    name: 'Thick Paint',
    category: 'Paint',
    size: 40,
    spacing: 0.07,
    hardness: 0.7,
    flow: 1,
    opacity: 1,
    sizePressure: 0.4,
    flowPressure: 0.25,
    smoothing: 0.18,
    wash: false,
    tiltStrength: 0.3,
    pressureCurve: 1.0,
    tipId: 'oil-daub',
    // Body colour sits ON the canvas and fills its tooth — only a scumble skips
    // over the weave. At full response the paper cut the daub into white speckle,
    // which read as "light colours come out transparent" (artist report): the
    // pits stayed canvas-white and swallowed a pale blue or yellow. A light bite
    // still breaks the stroke's edge where the paint runs thin.
    paperResponse: 0.25,
    dynamics: { rotation: { source: 'angle' } },
    // Relief, not just painted-on ridges: the daub's own coverage builds the
    // height field, so the compositor lights the slab with real highlights AND
    // shadows (Rebelle's thick brush reads as shadow, ours only ever lightened).
    impasto: { depth: 0.7 },
  },
  {
    // RGBA Oil — a colour (RGBA) tip with a chunkier impasto daub and stronger
    // ridges. It paints the PICKED colour by default (tint mode), keeping the
    // tip's multi-tone streaks (user decision 2026-12-22, again 2026-12-24:
    // in baked mode a picked colour did nothing, which read as a bug). Tip
    // colour On in the toolbar paints the tip's own baked oil colours, the
    // literal Krita "RGBA" behaviour.
    id: 'rgba-oil',
    name: 'RGBA Oil',
    category: 'Paint',
    size: 46,
    spacing: 0.08,
    hardness: 0.7,
    flow: 1,
    opacity: 1,
    sizePressure: 0.35,
    flowPressure: 0.2,
    smoothing: 0.18,
    wash: false,
    tiltStrength: 0.3,
    pressureCurve: 1.0,
    tipId: 'impasto-daub',
    paperResponse: 0.25, // thick oil fills the tooth — see `thick-paint`
    dynamics: { rotation: { source: 'angle' } },
    impasto: { depth: 1 }, // palette-knife slab: the deepest relief we build
  },
  {
    // Oil Blender — the blending half of oil painting (v0.156.0). Runs through
    // the wet mixer like `fan-blender`, but its dab is shaped by the bristle
    // *tip* and raked along the stroke, so it pulls colour together while the
    // brush marks stay legible — and it levels the impasto it crosses instead
    // of piling more on. The smudge tool smears texture away; this keeps it.
    // Pigment (Load) 20% is the thin glaze an oil painter blends with; push it
    // up to lay more of your own colour in as you go.
    id: 'oil-blender',
    name: 'Oil Blender',
    category: 'Paint',
    size: 34,
    spacing: 0.04,
    hardness: 0.4,
    flow: 1,
    opacity: 0.9,
    sizePressure: 0.35,
    flowPressure: 0.5, // press harder = a stronger blend
    smoothing: 0.25,
    wash: false,
    tiltStrength: 0.3,
    pressureCurve: 1.0,
    tipId: 'bristle',
    dynamics: { rotation: { source: 'angle' } },
    wet: { wetness: 1, load: 0.2, mix: 0.8, pigment: true, tip: true, blend: 1 },
  },
  {
    // Dry Scumbler — a dry expressive bristle for scumbling and broken-colour
    // texture passes (the other Paint bristles, `oil-paint`/`impasto`, are wet).
    // Rakes along the stroke, thins as you flick it faster, and skips over a
    // rough tooth for the characteristic dry-scrub edge.
    id: 'scumble',
    name: 'Dry Scumbler',
    category: 'Paint',
    size: 28,
    spacing: 0.05,
    hardness: 0.5,
    flow: 0.85,
    opacity: 1,
    sizePressure: 0.5,
    flowPressure: 0.4,
    smoothing: 0.18,
    wash: false,
    tiltStrength: 0.2,
    pressureCurve: 1.0,
    tipId: 'bristle',
    grain: { id: 'rough', scale: 48, strength: 0.45 },
    dynamics: {
      rotation: { source: 'angle' },
      scatter: 0.12,
      size: [
        { sensor: 'pressure', curve: [{ x: 0, y: 0.4 }, { x: 1, y: 1 }] },
        { sensor: 'speed', curve: [{ x: 0, y: 1 }, { x: 1, y: 0.6 }] },
      ],
    },
  },
  {
    // Hair & Fur — fine multi-strand bristle for painting hair, fur and grass-like
    // strokes: the bristle tip rakes along the stroke direction, thins with speed,
    // and a touch of scatter spreads the strands. Use small for fine hair, larger
    // for fur masses.
    id: 'hair',
    name: 'Hair & Fur',
    category: 'Paint',
    size: 6,
    spacing: 0.04,
    hardness: 0.7,
    flow: 0.95,
    opacity: 1,
    sizePressure: 0.6,
    flowPressure: 0.2,
    smoothing: 0.2,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.1,
    tipId: 'bristle',
    dynamics: {
      rotation: { source: 'angle' },
      scatter: 0.1,
      size: [
        { sensor: 'pressure', curve: [{ x: 0, y: 0.3 }, { x: 1, y: 1 }] },
        { sensor: 'speed', curve: [{ x: 0, y: 1 }, { x: 1, y: 0.5 }] },
      ],
    },
  },
  {
    // Grunge Texture — a broad dry brush carved by a coarse concrete tooth, for
    // instant rock / rust / concrete texture overlays. Leans on the otherwise
    // unused `concrete` grain; unlike `textured-round` (which deposits smooth
    // paint), this is all broken texture.
    id: 'grunge',
    name: 'Grunge Texture',
    category: 'Texture & FX',
    size: 40,
    spacing: 0.06,
    hardness: 0.7,
    flow: 0.9,
    opacity: 1,
    sizePressure: 0.3,
    flowPressure: 0.4,
    smoothing: 0.15,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'round',
    grain: { id: 'concrete', scale: 50, strength: 0.6 },
  },
  {
    // Sponge — soft mottled dabbing for foliage masses, stippled texture and soft
    // grime. Per-dab size/flow/rotation jitter + scatter break up the cloud tip so
    // no two dabs match; distinct from the hard `stipple` dots and the `clouds`
    // FX brush. Dab it (or drag) to build organic texture.
    id: 'sponge',
    name: 'Sponge',
    category: 'Texture & FX',
    size: 36,
    spacing: 0.12,
    hardness: 0.4,
    flow: 0.5,
    opacity: 1,
    sizePressure: 0.3,
    flowPressure: 0.4,
    smoothing: 0.15,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'cloud',
    grain: { id: 'speckle', scale: 40, strength: 0.4 },
    dynamics: {
      scatter: 0.4,
      rotation: { source: 'none', jitter: 1 },
      size: [{ sensor: 'random', curve: [{ x: 0, y: 0.5 }, { x: 1, y: 1 }] }],
      flow: [{ sensor: 'random', curve: [{ x: 0, y: 0.5 }, { x: 1, y: 1 }] }],
    },
  },
  {
    // Block-in — a big, soft-edged square for laying values and blocking shapes
    // fast at the start of a painting. Minimal pressure variance (even coverage),
    // a slightly soft edge, and a light wet pickup so adjacent values melt into
    // each other. The broad block-in counterpart to the smaller `flat-brush`.
    id: 'block-in',
    name: 'Block-in',
    category: 'Paint',
    size: 48,
    spacing: 0.04,
    hardness: 0.5,
    flow: 1,
    opacity: 1,
    sizePressure: 0.15,
    flowPressure: 0.1,
    smoothing: 0.2,
    wash: false,
    tiltStrength: 0.2,
    pressureCurve: 1.0,
    tipId: 'square',
    wet: { wetness: 0.4, load: 1, mix: 0.5, pigment: true },
  },

  // ── Nature / environment (Phase-2: scatter-stamp brushes on new image tips) ──
  {
    // Foliage — one dab drops a clump of leaves; scatter spreads them off the
    // path, per-dab rotation tumbles each cluster, and hue/sat/val jitter gives
    // natural leaf-colour variation. Pick a green and dab/scrub to build trees
    // and bushes; press for bigger clumps.
    id: 'foliage',
    name: 'Foliage',
    category: 'Nature',
    size: 64,
    spacing: 0.38,
    spacingJitter: 0.4,
    hardness: 0.9,
    flow: 1,
    opacity: 1,
    sizePressure: 0.3,
    flowPressure: 0,
    smoothing: 0.2,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'leaf',
    dynamics: {
      scatter: 0.5,
      rotation: { source: 'none', jitter: 1 },
      size: [{ sensor: 'random', curve: [{ x: 0, y: 0.5 }, { x: 1, y: 1 }] }],
      color: { hue: 0.06, sat: 0.25, val: 0.3 },
    },
  },
  {
    // Grass — tufts of upright blades that tile into continuous turf as you drag
    // a horizontal stroke. Rotation stays OFF so blades always point up; light
    // scatter + random blade-height (size) jitter keep the baseline natural, and
    // hue/val jitter varies the green. Press for taller blades.
    id: 'grass',
    name: 'Grass',
    category: 'Nature',
    size: 50,
    spacing: 0.16,
    spacingJitter: 0.3,
    hardness: 0.9,
    flow: 1,
    opacity: 1,
    sizePressure: 0.4,
    flowPressure: 0,
    smoothing: 0.2,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'grass',
    dynamics: {
      scatter: 0.15,
      rotation: { source: 'none', jitter: 0 },
      size: [{ sensor: 'random', curve: [{ x: 0, y: 0.6 }, { x: 1, y: 1 }] }],
      color: { hue: 0.05, sat: 0.2, val: 0.25 },
    },
  },
  {
    // Marigold — a "paint a flower in one stroke" bristle fan (inspired by the
    // one-stroke Procreate marigold: a fan brush loaded yellow at the base, red
    // at the tips). The bristle tip rakes along the path so each arc splays into
    // a spray of fine petal streaks (fan-corners fill the curve); the new
    // directional `hueShift` sweeps the colour yellow→orange→red over the stroke
    // (driven by `fade`). Pick a warm yellow, then draw short outward arcs around
    // a centre — each arc is one petal fan. A green arc makes the stem/leaf.
    id: 'marigold',
    name: 'Marigold',
    category: 'Nature',
    size: 80,
    spacing: 0.03,
    hardness: 0.55,
    flow: 0.95,
    opacity: 1,
    sizePressure: 0.5,
    flowPressure: 0.2,
    smoothing: 0.35,
    wash: false,
    tiltStrength: 0,
    pressureCurve: 1.0,
    tipId: 'bristle',
    dynamics: {
      // Rake ALONG the stroke: the bristle tip's hairs sit 90° off local-X, so
      // offset = π/2 makes each hair streak in the drag direction (a vertical
      // drag → vertical petal streaks), not across it.
      rotation: { source: 'angle', offset: Math.PI / 2 },
      scatter: 0.05,
      size: [
        // Fan out: the stroke opens from a narrow base to a wide spray along its
        // length (fade 0→1), like a hand-fan / real fan brush. Pressure still
        // scales the whole thing. (Fan-corners add extra splay on curved arcs.)
        { sensor: 'fade', curve: [{ x: 0, y: 0.3 }, { x: 1, y: 1 }] },
        { sensor: 'pressure', curve: [{ x: 0, y: 0.6 }, { x: 1, y: 1 }] },
      ],
      // Warm base + a yellow→red sweep along the stroke (the marigold gradient).
      color: { hue: 0.03, sat: 0.1, val: 0.12, hueShift: -0.14, hueShiftSource: 'fade' },
    },
  },
];

// Native built-ins recreated from the bundled Procreate reference packs
// (Nature Outline, Portrait) — appended so they group into their own library
// categories. Baked by scripts/bake-procreate-brushes.mjs. (Fairy used to be
// built in too; it now ships as import-only samples in samples/brushes/fairy/.)
BRUSH_PRESETS.push(...PROCREATE_PRESETS);

export function getPreset(id: string): BrushPreset {
  return BRUSH_PRESETS.find((p) => p.id === id) ?? BRUSH_PRESETS[0];
}

/**
 * Built-in presets whose look changed after v0.241.26, as they were before.
 * A Brush path saved before v0.241.26 keeps no copy of its brush and is
 * frozen to its preset on opening (stroke/path-brush.ts); it was drawn with
 * the old settings, so it must freeze to those. Add an entry whenever a
 * preset's look changes (CLAUDE.md: an update never changes how an existing
 * drawing looks).
 */
const PRESETS_BEFORE: Record<string, Partial<BrushSettings>> = {
  // v0.253.9: Pencil moved to the Pencil Tooth grain with a fill.
  pencil: { grain: { id: 'paper', scale: 60, strength: 0.4 } },
};

/** `getPreset` as a Brush path saved before v0.241.26 was drawn with it. */
export function getPresetAsBefore(id: string): BrushPreset {
  const preset = getPreset(id);
  const before = PRESETS_BEFORE[preset.id];
  return before ? { ...preset, ...structuredClone(before) } : preset;
}

/**
 * The brush with its stroke-end taper off. A closed outline — a Shape-tool
 * circle or rectangle, a closed Pen path — starts and ends at one point, so a
 * tapering brush (G-pen) thinned it to a notch there. A loop has no ends.
 */
export function withoutTaper<T extends BrushSettings>(brush: T): T {
  return brush.taper && (brush.taper.entry > 0 || brush.taper.exit > 0) ? { ...brush, taper: { entry: 0, exit: 0 } } : brush;
}
