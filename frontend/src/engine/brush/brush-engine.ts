import type { BrushSettings } from './brush-presets';
import type { BrushTip } from './brush-tips';
import { getTip } from './brush-tips';
import type { DynamicsState } from './dynamics';
import { evalBindings } from './dynamics';
import type { GrainDraw } from './stamp-renderer';
import { getGrain } from './brush-grain';
import { pigmentBody } from './paint-medium';
import { applyTipRoundness, ellipseChordFactor, tipAngleRadOf, tipRoundnessOf } from './tip-form';
import type { SurfaceDraw } from './stamp-renderer';
import { FLOATS_PER_INSTANCE, StampRenderer } from './stamp-renderer';
import { buildTail, tailFactor, type Bounds, type DeferredDab, type Taper } from './taper-tail';
import type { Rgb } from '../color/color';
import { hsvToRgb01, rgb01ToHsv } from '../color/color';
import type { Smoother } from '../stroke/smoothing';
import { createSmoother } from '../stroke/smoothing';
import type { Stabilizer } from '../stroke/stabilizer';
import { createStabilizer } from '../stroke/stabilizer';
import type { StampPoint, StrokeSampler } from '../stroke/stroke';
import { createStrokeSampler } from '../stroke/stroke';
import { gaussian, mulberry32, randomSeed } from '../util/rng';
import { DryStreak, INK_DRY_FROM, inkFactors, inkUse, coercePerDip } from './dip-ink';
import { addTilesForBox } from '../history/tile-grid';

/**
 * BrushEngine — turns input points into brush stamps and renders them into
 * the active-stroke framebuffer. Composes the smoother (stabilizer), the
 * spacing resampler, and per-stamp pressure dynamics.
 */

/** Speed (doc px/ms) that maps to a full 1.0 on the speed sensor. */
const SPEED_REF = 5;

/**
 * Drawing-angle robustness. The stroke direction feeds the `angle` sensor and the
 * `angle` rotation source (flat / chisel / bristle rake). Two guards, matching
 * Krita's direction-history handling:
 *  - `DIR_MIN_DIST` — ignore sub-threshold segments (slow drift, a U-turn's pivot,
 *    airbrush spray at one point) instead of letting `atan2` of near-zero motion
 *    snap the angle to 0 (horizontal); hold the last good direction instead.
 *  - `DIR_FOLLOW` — EMA the *unit direction vector* (robust across the atan2 wrap)
 *    so the angle de-jitters yet still tracks real turns within a few dabs.
 */
const DIR_MIN_DIST = 0.25; // doc px
const DIR_FOLLOW = 0.5;
// Fan corners (Krita's paintFan): when an orientation-following anisotropic
// tip turns sharply between dabs, insert dabs sweeping the intermediate
// angles so the corner doesn't gap or under-cover. 30° per fan dab (Krita's
// default), bounded per corner (U-turn ≈ 6 dabs) and per emit batch.
const FAN_STEP = Math.PI / 6;
const FAN_MAX_PER_CORNER = 8;
const FAN_MAX_PER_EMIT = 128;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * A symmetry instance: a 2×2 linear map applied about a centre (cx, cy) in doc
 * px — `p' = c + M·(p − c)`. Reflections (det < 0) and rotations (radial) are
 * both expressed this way; each dab is replicated through every transform. The
 * canonical stroke is just the identity transform.
 */
export interface SymmetryTransform {
  m00: number;
  m01: number;
  m10: number;
  m11: number;
  cx: number;
  cy: number;
}

const IDENTITY: SymmetryTransform = { m00: 1, m01: 0, m10: 0, m11: 1, cx: 0, cy: 0 };

interface StrokeTarget {
  framebuffer: WebGLFramebuffer;
  width: number;
  height: number;
  /** Selection mask — stamps are clipped to it when present. */
  mask: WebGLTexture | null;
  /**
   * The paint ALREADY on the layer (pixels + impasto height), so the document
   * paper's tooth can back off where the surface is filled (v0.157.0). Absent =
   * the tooth bites at full strength everywhere, the pre-0.157 behaviour.
   */
  surface?: SurfaceDraw | null;
}

const NO_INK = { flow: 1, size: 1 } as const;

export class BrushEngine {
  private readonly stampRenderer: StampRenderer;
  private sampler: StrokeSampler | null = null;
  private smoother: Smoother | null = null;
  /** Opt-in pulled-string stabilizer (null = off, the default). */
  private stabilizer: Stabilizer | null = null;
  private brush: BrushSettings | null = null;
  private tip: BrushTip = getTip('round');
  private grain: GrainDraw | null = null;
  /** How much the grain follows the stroke (0 = canvas-fixed, 1 = locked to brush). */
  private grainMove = 0;
  /** Stroke origin for the rolling-grain offset (first dab's sample point). */
  private grainOrigin: { x: number; y: number } | null = null;
  /** Per-stroke random grain offset (doc px); 0 unless placement is random. */
  private grainShift = { x: 0, y: 0 };
  private maskTip: BrushTip | null = null;
  private maskStrength = 0;
  private color: Rgb = [0, 0, 0];
  private target: StrokeTarget | null = null;
  /** Running bounds of everything stamped this stroke (doc px), for history. */
  private bounds: { minX: number; minY: number; maxX: number; maxY: number } | null = null;
  /** Packed keys of the 256² tiles any dab touched this stroke (tile-based
   *  history snapshots only these instead of the whole `bounds`). */
  private tiles: Set<number> = new Set();
  /** Per-stroke state for dynamics sensors. */
  private cumDist = 0;
  private stampIndex = 0;
  private prevPos: { x: number; y: number } | null = null;
  private prevTime: number | null = null;
  /** Smoothed unit stroke-direction vector; null until the stroke first moves. */
  private dirVec: { x: number; y: number } | null = null;
  /** Drawing angle of the last dab drawn with an 'angle' rotation source —
   *  the reference the fan-corner sweep starts from (null until the first). */
  private prevFanAngle: number | null = null;
  /** Stamps held back until the stroke shows a direction (see
   *  {@link seedDirection}); drawn as they are if the stroke ends first. */
  private heldStart: StampPoint[] | null = null;
  /** Last input point fed to add(); where the airbrush sprays while held. */
  private lastInput: StampPoint | null = null;
  /** Low-pass-filtered stroke speed (doc px/ms) for the speed sensor. */
  private speedSmooth = 0;
  /** Symmetry transforms each dab is replicated through (identity = no symmetry). */
  private transforms: SymmetryTransform[] = [IDENTITY];
  /** Stroke-end taper lengths (doc px); 0 = off. */
  private taperEntry = 0;
  private taperExit = 0;
  /** Shrink the taper to fit a short stroke (`taper.fit`, v0.276.4). Needs an
   *  exit taper: only then are the stroke's dabs held back until its length is
   *  known. */
  private taperFit = false;
  /** The tip's static Roundness (1 = round) and Angle (radians); see tip-form. */
  private tipRoundness = 1;
  private tipAngle = 0;
  /**
   * Deferred tail: when exit taper is on, the most recent `taperExit` px of the
   * stroke are held here (not yet drawn) so they can be ramped to a point once
   * the stroke length is known. Each entry is one dab's instance block (all
   * symmetry copies) at its base, untapered radius, plus its cumulative
   * distance. Empty when exit taper is off.
   */
  private pending: DeferredDab[] = [];
  /**
   * Box drawn into the stroke target since the last `takeBodyDirty()` — only
   * tracked with exit taper on, where the paint engine mirrors the target into
   * its live-tail preview and needs to know what changed.
   */
  private bodyDirty: Bounds | null = null;
  /**
   * Impasto height dabs accrued since the last `takeHeightDabs()` — the paint
   * engine owns the height field, so the brush engine only records where thick
   * paint was laid and how much. Empty unless the brush has `impasto`.
   */
  private heightDabs: { x: number; y: number; radius: number; amount: number }[] = [];
  /** Per-stroke seeded RNG — all per-dab randomness draws from this so a stroke
   *  is reproducible from its seed (recording & replay). */
  private rng: () => number = Math.random;
  private seed = 0;
  /** Dip-ink mode: ink left on the nib (0..1), or null = endless ink. */
  private ink: number | null = null;
  private inkPerDip = 1;
  /** Dry-nib streak noise; made on the first dry dab (draws from the RNG only then). */
  private inkStreak: DryStreak | null = null;

  constructor(gl: WebGL2RenderingContext) {
    this.stampRenderer = new StampRenderer(gl);
  }

  /** Dry-streak noise at the current distance; 0.5 (unused) while the nib is wet. */
  private inkStreakAt(level: number): number {
    if (level >= INK_DRY_FROM) return 0.5;
    this.inkStreak ??= new DryStreak(this.rng);
    return this.inkStreak.at(this.cumDist);
  }

  /** Ink left on the nib (dip-ink mode), or null when the stroke has endless ink. */
  get inkLeft(): number | null {
    return this.ink;
  }

  get active(): boolean {
    return this.brush !== null;
  }

  /** The current stroke's RNG seed (recorded so replay reproduces it). */
  get strokeSeed(): number {
    return this.seed;
  }

  begin(
    brush: BrushSettings,
    color: Rgb,
    target: StrokeTarget,
    first: StampPoint,
    symmetry?: SymmetryTransform[],
    seed?: number,
  ): void {
    this.brush = brush;
    const dip = brush.dipInk;
    this.ink = dip ? Math.min(1, Math.max(0, Number.isFinite(dip.level) ? dip.level : 1)) : null;
    this.inkPerDip = dip ? coercePerDip(dip.perDip) : 1;
    this.inkStreak = null;
    // Seed the per-stroke RNG (fresh for live strokes; the recorded seed on replay).
    this.seed = seed ?? randomSeed();
    this.rng = mulberry32(this.seed);
    this.transforms = symmetry && symmetry.length > 0 ? symmetry : [IDENTITY];
    this.tip = getTip(brush.tipId);
    const gp = brush.grain && brush.grain.strength > 0 ? getGrain(brush.grain.id) : null;
    this.grain = gp ? { pattern: gp, scale: brush.grain!.scale, strength: brush.grain!.strength } : null;
    // Grain fill (v0.253.9): set only when the brush carries one, so a brush
    // without it draws exactly as before (GRAIN_FILL_DEFAULT in the shader).
    const fill = brush.grain?.fill;
    if (this.grain && typeof fill === 'number' && Number.isFinite(fill)) this.grain.fill = Math.min(1, Math.max(0, fill));
    this.grainMove = gp ? Math.min(1, Math.max(0, brush.grain!.move ?? 0)) : 0;
    this.grainOrigin = null;
    // Random grain placement. Draws from the stroke RNG only when it's on, so
    // strokes recorded without it replay exactly as before.
    this.grainShift = { x: 0, y: 0 };
    if (this.grain && brush.grain!.random) {
      const tile = Math.max(1, this.grain.scale);
      this.grainShift = { x: this.rng() * tile, y: this.rng() * tile };
      this.grain.rot = this.rng() * Math.PI * 2;
    }
    // Dual-brush mask: only image tips carve (auto shapes have no texture).
    const mt = brush.maskTip && brush.maskTip.strength > 0 ? getTip(brush.maskTip.id) : null;
    this.maskTip = mt && mt.kind === 'image' ? mt : null;
    this.maskStrength = brush.maskTip?.strength ?? 0;
    this.syncPaperDraw();
    this.color = color;
    this.target = target;
    this.bounds = null;
    this.tiles = new Set();
    this.heightDabs = [];
    this.cumDist = 0;
    this.stampIndex = 0;
    this.prevPos = null;
    this.prevTime = null;
    this.dirVec = null;
    this.prevFanAngle = null;
    this.heldStart = null;
    this.speedSmooth = 0;
    this.taperEntry = Math.max(0, brush.taper?.entry ?? 0);
    this.taperExit = Math.max(0, brush.taper?.exit ?? 0);
    this.taperFit = brush.taper?.fit === true && this.taperExit > 0;
    this.tipRoundness = tipRoundnessOf(brush);
    this.tipAngle = tipAngleRadOf(brush);
    this.pending = [];
    this.bodyDirty = null;
    this.smoother = createSmoother(brush.smoothing);
    // Opt-in pulled-string stabilizer, stacked before the EMA smoother. Off
    // unless the brush enables it with a positive strength.
    const stab = brush.stabilizer;
    this.stabilizer = stab && stab.enabled && stab.strength > 0
      ? createStabilizer(stab.strength, stab.viewScale)
      : null;
    // Spacing tracks the per-dab radius so density stays constant as pressure
    // tapers the stroke (the gap is `spacing` × the current dab diameter).
    const sj = brush.spacingJitter ?? 0;
    this.sampler = createStrokeSampler((sp, dir) => {
      let gap = brush.spacing * 2 * this.radiusForSpacing(sp);
      // A flattened nib spaces by its width along the travel direction.
      if (this.tipRoundness < 1) gap *= this.tipSpacingFactor(sp, dir);
      // Random gap factor for an irregular cadence; floored so dabs never stack.
      return sj > 0 ? gap * Math.max(0.15, 1 + (this.rng() * 2 - 1) * sj) : gap;
    });
    this.add([first]);
  }

  /** Dirty bounding box of the stroke so far (doc px), or null if nothing stamped. */
  get strokeBounds(): { minX: number; minY: number; maxX: number; maxY: number } | null {
    return this.bounds;
  }

  /** Packed keys of the 256² tiles this stroke painted into (see tile-grid). */
  get strokeTiles(): Set<number> {
    return this.tiles;
  }

  /** Drain the impasto height dabs stamped since the last call (see heightDabs). */
  takeHeightDabs(): { x: number; y: number; radius: number; amount: number }[] {
    if (this.heightDabs.length === 0) return this.heightDabs;
    const dabs = this.heightDabs;
    this.heightDabs = [];
    return dabs;
  }

  /** Feed raw input points (already in document space). */
  add(points: StampPoint[]): void {
    if (!this.brush || !this.sampler || !this.smoother || !this.target) return;
    const stamps: StampPoint[] = [];
    for (const p of points) {
      // Pulled-string stabilizer (if on) may suppress a point while the brush
      // is parked inside the leash; whatever it emits then feeds the EMA + sampler.
      const stabilized = this.stabilizer ? this.stabilizer.next(p) : [p];
      for (const sp of stabilized) {
        stamps.push(...this.sampler.add(this.smoother.next(sp)));
      }
    }
    if (points.length > 0) this.lastInput = points[points.length - 1];
    this.emitStamps(stamps);
  }

  /** Spray `n` dabs at the last input point — the airbrush path. Bypasses the
   *  distance sampler so coverage keeps building while the pointer is held. */
  spray(n: number): void {
    if (n <= 0 || !this.lastInput) return;
    this.emitStamps(new Array<StampPoint>(n).fill(this.lastInput));
  }

  /** Airbrush rate (dabs/second) of the current brush; 0 = not an airbrush. */
  get airbrushRate(): number {
    return this.brush?.airbrush?.rate ?? 0;
  }

  private dirHeldOff = false;

  /**
   * A tip turned to follow the stroke (rotation source `angle`, a non-round
   * tip) cannot know its angle at the stroke's first stamp. It used to draw
   * that stamp at 0° — a wrongly turned dab wherever a stroke did not start
   * rightward, plainly visible on the one-sided wedge tip (v0.255.6). Look
   * ahead in the batch for the first stamp that moved and take its direction;
   * if none has, hold the stamps (false = nothing to draw yet).
   */
  private seedDirection(stamps: StampPoint[]): boolean {
    const b = this.brush!;
    if (this.dirVec || this.dirHeldOff) return true;
    if (b.dynamics?.rotation?.source !== 'angle' || b.tipId === 'round' || (b.airbrush?.rate ?? 0) > 0) return true;
    const all = this.heldStart ? [...this.heldStart, ...stamps] : stamps;
    const o = this.prevPos ?? all[0];
    for (const s of all) {
      const dx = s.x - o.x;
      const dy = s.y - o.y;
      const d = Math.hypot(dx, dy);
      if (d > DIR_MIN_DIST) {
        this.dirVec = { x: dx / d, y: dy / d };
        return true;
      }
    }
    this.heldStart = all;
    return false;
  }

  /** Turn resampled stamp points into dabs (dynamics → instances → draw). */
  private emitStamps(stamps: StampPoint[]): void {
    if (stamps.length === 0 || !this.brush || !this.target) return;
    if (!this.seedDirection(stamps)) return;
    if (this.heldStart) {
      stamps = [...this.heldStart, ...stamps];
      this.heldStart = null;
    }

    const b = this.brush;
    const dyn = b.dynamics;
    const transforms = this.transforms;
    // Impasto is the brush's depth THINNED BY PIGMENT (v0.157.0): a glaze of
    // medium leaves no ridge, body colour stands off the canvas. Pigment
    // defaults to 100%, so every shipped brush keeps its own depth.
    const impasto = pigmentBody(b.impasto?.depth ?? 0, b.wet?.load ?? 1);
    // Headroom for fan-corner dabs (Krita's paintFan): sharp turns with an
    // orientation-following anisotropic tip insert extra swept dabs. Bounded
    // per emit so the worst case stays small.
    let fanBudget = FAN_MAX_PER_EMIT;
    const dabStrideAlloc = transforms.length * FLOATS_PER_INSTANCE;
    const data = new Float32Array((stamps.length + fanBudget) * dabStrideAlloc);
    let w = 0; // running write offset into `data`
    // Per-dab spans into `data` (offset + length) with the dab's distance along
    // the stroke — used to route dabs through the taper (entry scale / deferred
    // exit tail). `data` stores BASE (untapered) radius; taper scales at draw.
    const dabMetas: { cumDist: number; off: number; len: number }[] = [];
    for (let i = 0; i < stamps.length; i++) {
      const s = stamps[i];

      // Stroke direction, distance, and speed for the angle/distance/speed sensors.
      // Direction is held + EMA-smoothed (see DIR_MIN_DIST / DIR_FOLLOW): a stamp
      // that barely moved keeps the last good angle rather than snapping to 0.
      let dirAngle = this.dirVec ? Math.atan2(this.dirVec.y, this.dirVec.x) : 0;
      const distBefore = this.cumDist;
      if (this.prevPos) {
        const ddx = s.x - this.prevPos.x;
        const ddy = s.y - this.prevPos.y;
        const dlen = Math.hypot(ddx, ddy);
        if (dlen > DIR_MIN_DIST) {
          const ix = ddx / dlen;
          const iy = ddy / dlen;
          if (!this.dirVec) {
            this.dirVec = { x: ix, y: iy };
          } else {
            const nx = this.dirVec.x + (ix - this.dirVec.x) * DIR_FOLLOW;
            const ny = this.dirVec.y + (iy - this.dirVec.y) * DIR_FOLLOW;
            const nlen = Math.hypot(nx, ny) || 1;
            this.dirVec = { x: nx / nlen, y: ny / nlen };
          }
          dirAngle = Math.atan2(this.dirVec.y, this.dirVec.x);
        }
        this.cumDist += dlen;
        if (this.prevTime != null && s.t != null) {
          const dt = s.t - this.prevTime;
          if (dt > 0) {
            // Low-pass the raw segment speed: per-segment speed is noisy and
            // makes speed-driven dynamics twitch (MyPaint filters it too).
            this.speedSmooth += (dlen / dt - this.speedSmooth) * 0.3;
          }
        }
      }
      this.prevPos = { x: s.x, y: s.y };
      if (s.t != null) this.prevTime = s.t;
      const state: DynamicsState = {
        pressure: Math.min(1, Math.max(0, s.pressure)),
        speed: Math.min(1, this.speedSmooth / SPEED_REF),
        tilt: Math.min(1, Math.hypot(s.tiltX ?? 0, s.tiltY ?? 0)),
        twist: (((s.twist ?? 0) % 360) + 360) % 360 / 360,
        angle: dirAngle / (Math.PI * 2) + 0.5,
        distance: ((this.cumDist / (b.size * 4)) % 1 + 1) % 1,
        fade: Math.min(1, this.stampIndex / 50),
        random: this.rng(),
      };
      this.stampIndex++;

      const cp = this.curvedPressure(s.pressure);
      const shape = this.tiltShape(s);
      // Size/flow: a global force-pressure override wins (pen pressure fully
      // drives the parameter, path-independent), else dynamics bindings when
      // present, else the legacy scalar path.
      // Velocity sensitivity: faster strokes thin the line (speedSize) and/or
      // lighten the paint (speedFlow) — Krita's speed sensor as a simple scalar.
      // Applied as a path-agnostic multiplier so it composes with BOTH the scalar
      // and the dynamics size/flow paths, and (unlike pressure) works for a mouse.
      const tiltF = tiltShadeFactors(b.tiltShade, state.tilt);
      // Dip ink: a nib running dry pales, then scratches (dip-ink.ts).
      const inkF = this.ink !== null ? inkFactors(this.ink, this.inkStreakAt(this.ink)) : NO_INK;
      const speedSizeF = (1 - (b.speedSize ?? 0) * state.speed) * tiltF.size * inkF.size;
      const speedFlowF = (1 - (b.speedFlow ?? 0) * state.speed) * tiltF.flow * inkF.flow;
      const baseRadius = b.forceSizePressure
        ? (b.size * Math.max(0.15, cp)) / 2
        : dyn?.size?.length
          ? (b.size * Math.max(0.05, evalBindings(dyn.size, state, dyn.sizeCombine))) / 2
          : this.radiusFor(cp);
      const dynRadius = Math.max(0.5, baseRadius * speedSizeF);
      if (this.ink !== null) {
        this.ink = Math.max(0, this.ink - inkUse(this.cumDist - distBefore, dynRadius, b.size, this.inkPerDip));
      }
      const baseAlpha = b.forceFlowPressure
        ? b.flow * cp
        : dyn?.flow?.length
          ? b.flow * evalBindings(dyn.flow, state, dyn.flowCombine)
          : this.flowFor(cp);
      const alphaTarget = Math.min(1, Math.max(0, baseAlpha * speedFlowF));
      // Opacity linearization: with buildup compositing, a denser stroke darkens
      // more. Rescaling each dab's alpha by 1/dabsPerPixel makes a single pass
      // reach the target coverage regardless of spacing (MyPaint's
      // opaque_linearize) — and keeps per-dab-radius spacing from over-darkening
      // tapered ends. No-op in wash mode (MAX caps overlap already) and when
      // alphaTarget is 1 (opaque brushes).
      const alpha = this.linearizeAlpha(alphaTarget);
      // Hardness (softness) dynamics: scale the base hardness per dab.
      const hardnessVal = dyn?.hardness?.length
        ? Math.min(0.98, Math.max(0, b.hardness * evalBindings(dyn.hardness, state, dyn.hardnessCombine)))
        : b.hardness;
      // Ratio (squash) dynamics: multiply the tilt aspect per dab (thinner ellipse).
      const dynAspect = dyn?.ratio?.length
        ? Math.min(1, Math.max(0.15, shape.aspect * evalBindings(dyn.ratio, state, dyn.ratioCombine)))
        : shape.aspect;
      // Static tip Roundness flattens the dab on top, long side held at Size.
      const form = applyTipRoundness(dynRadius, dynAspect, this.tipRoundness);
      const radius = form.radius;
      const aspect = form.aspect;

      // Rotation source: tilt azimuth (default), stroke angle, or none; + the
      // tip's static Angle; + jitter.
      let rotation = this.orientation(shape.rotation, state.twist, dirAngle);
      if (dyn?.rotation?.jitter) rotation += (state.random * 2 - 1) * dyn.rotation.jitter * Math.PI;
      // Spin dynamics: a sensor adds rotation (combined 0..1 × a full turn).
      if (dyn?.spin?.length) rotation += evalBindings(dyn.spin, state, dyn.spinCombine) * Math.PI * 2;

      // Scatter the dab position (fraction of brush size). Gaussian per-axis
      // (natural spray: clustered with occasional outliers, vs a flat disc). σ is
      // set so the radial RMS matches the old uniform spread (≈0.577·amt), so
      // presets tuned for the previous scatter stay close; clamp the tail to 2·amt.
      let px = s.x;
      let py = s.y;
      if (dyn?.scatter) {
        const sigma = dyn.scatter * b.size * 0.41;
        const lim = dyn.scatter * b.size * 2;
        px += Math.max(-lim, Math.min(lim, gaussian(this.rng) * sigma));
        py += Math.max(-lim, Math.min(lim, gaussian(this.rng) * sigma));
      }

      // Per-dab colour, optionally HSV-jittered (colour dynamics).
      let cr = this.color[0];
      let cg = this.color[1];
      let cb = this.color[2];
      if (dyn?.color) {
        const j = dyn.color;
        const drive = j.hueShiftSource === 'pressure' ? state.pressure : state.fade;
        // Two-colour load: blend base → toColor along the stroke (the literal
        // "yellow base, red tip" paint load) before any jitter / hue sweep.
        if (j.toColor) {
          cr += (j.toColor[0] - cr) * drive;
          cg += (j.toColor[1] - cg) * drive;
          cb += (j.toColor[2] - cb) * drive;
        }
        const hsv = rgb01ToHsv(cr, cg, cb);
        // Random hue jitter + an optional deterministic directional sweep
        // (hueShift × the stroke driver) — the latter gives a single stroke a
        // yellow→red-style gradient (e.g. a marigold petal fan).
        let hue = hsv.h + (this.rng() * 2 - 1) * (j.hue ?? 0) * 360;
        if (j.hueShift) hue += j.hueShift * 360 * drive;
        const h = ((hue % 360) + 360) % 360;
        const sv = clamp01(hsv.s + (this.rng() * 2 - 1) * (j.sat ?? 0));
        // Random value jitter, then a deterministic pressure→darken (harder press
        // = deeper colour). `state.pressure` is the curved/clamped per-dab pressure.
        let vv = clamp01(hsv.v + (this.rng() * 2 - 1) * (j.val ?? 0));
        if (j.pressureDarken) vv *= 1 - j.pressureDarken * state.pressure;
        [cr, cg, cb] = hsvToRgb01(h, sv, vv);
      }

      // Bound by the major-axis radius (tilt elongates the ellipse), +1 for AA.
      const r = radius / Math.sqrt(aspect) + 1;

      // Rolling grain: offset the tooth by how far this dab has travelled from
      // the stroke origin (× move). 0 = canvas-fixed; 1 = the texture locks to
      // the brush and rolls along. Uses the pre-scatter sample point for travel.
      let gx = this.grainShift.x;
      let gy = this.grainShift.y;
      if (this.grainMove > 0) {
        if (!this.grainOrigin) this.grainOrigin = { x: s.x, y: s.y };
        gx += (s.x - this.grainOrigin.x) * this.grainMove;
        gy += (s.y - this.grainOrigin.y) * this.grainMove;
      }

      // Write one dab at `rot` through every symmetry transform (identity
      // included) — shared by the real dab and any fan-corner dabs.
      const writeDab = (rot: number) => {
        const cosD = Math.cos(rot);
        const sinD = Math.sin(rot);
        for (let t = 0; t < transforms.length; t++) {
          const tf = transforms[t];
          let tx = px;
          let ty = py;
          let trot = rot;
          if (tf !== IDENTITY) {
            const dx = px - tf.cx;
            const dy = py - tf.cy;
            tx = tf.cx + tf.m00 * dx + tf.m01 * dy;
            ty = tf.cy + tf.m10 * dx + tf.m11 * dy;
            // Rotate the dab orientation by the same linear map (handles mirror).
            trot = Math.atan2(tf.m10 * cosD + tf.m11 * sinD, tf.m00 * cosD + tf.m01 * sinD);
          }
          data[w] = tx;
          data[w + 1] = ty;
          data[w + 2] = radius;
          data[w + 3] = alpha;
          data[w + 4] = trot;
          data[w + 5] = aspect;
          data[w + 6] = cr;
          data[w + 7] = cg;
          data[w + 8] = cb;
          data[w + 9] = hardnessVal;
          data[w + 10] = gx;
          data[w + 11] = gy;
          w += FLOATS_PER_INSTANCE;
          if (!this.bounds) {
            this.bounds = { minX: tx - r, minY: ty - r, maxX: tx + r, maxY: ty + r };
          } else {
            this.bounds.minX = Math.min(this.bounds.minX, tx - r);
            this.bounds.minY = Math.min(this.bounds.minY, ty - r);
            this.bounds.maxX = Math.max(this.bounds.maxX, tx + r);
            this.bounds.maxY = Math.max(this.bounds.maxY, ty + r);
          }
          // Record the tiles this dab covers (base radius is a superset of the
          // tapered draw radius, so never misses a painted pixel).
          addTilesForBox(this.tiles, tx - r, ty - r, tx + r, ty + r);
          // Impasto: a dry stamp brush builds relief too (v0.156.0). Until now
          // only the wet/fluid paths stamped the height field, so `thick-paint`
          // and `rgba-oil` — the brushes whose whole point is thick oil — had
          // their texture painted INTO the pixels and never lit as a surface.
          // Amount rides the dab's alpha: a light, thin pass leaves a thin film.
          if (impasto > 0) {
            this.heightDabs.push({ x: tx, y: ty, radius, amount: impasto * 0.1 * alpha });
          }
        }
      };

      // Fan corners: only for angle-following tips that are visually
      // anisotropic (an image/captured tip, or an ellipse via tilt/squash) —
      // a plain round dab gains nothing from swept copies and would only
      // darken in buildup mode. The sweep replaces the dab's dir component,
      // keeping jitter/spin, and shares this dab's meta span so the taper
      // treats the corner cluster as one unit.
      const fanGate = dyn?.rotation?.source === 'angle' && (b.tipId !== 'round' || aspect < 0.999);
      const dabOff = w;
      if (fanGate && this.prevFanAngle != null && fanBudget > 0) {
        let dd = dirAngle - this.prevFanAngle;
        while (dd > Math.PI) dd -= 2 * Math.PI;
        while (dd < -Math.PI) dd += 2 * Math.PI;
        const n = Math.min(FAN_MAX_PER_CORNER, fanBudget, Math.floor(Math.abs(dd) / FAN_STEP));
        for (let k = 1; k <= n; k++) {
          writeDab(rotation - dirAngle + this.prevFanAngle + (dd * k) / (n + 1));
        }
        fanBudget -= n;
      }
      // Only a real direction seeds the sweep: before the stroke has moved,
      // `dirAngle` is a 0 guess, and fanning from it to a leftward stroke's π
      // drew a burst of turned dabs at the start (v0.255.6, seen with the
      // asymmetric wedge tip).
      this.prevFanAngle = fanGate && this.dirVec ? dirAngle : null;
      writeDab(rotation);
      dabMetas.push({ cumDist: this.cumDist, off: dabOff, len: w - dabOff });
    }

    if (this.taperExit > 0) {
      // Defer this batch; flush the dabs that are now safely in the stroke body.
      for (const m of dabMetas) {
        this.pending.push({ cumDist: m.cumDist, data: data.subarray(m.off, m.off + m.len) });
      }
      this.flushBody();
      return;
    }
    if (this.taperEntry > 0) {
      // Entry taper only — no deferral; scale each dab's radius in place.
      for (const m of dabMetas) this.scaleDabRadius(data, m.off, m.len, this.entryFactor(m.cumDist));
    }
    this.drawInstances(data, w / FLOATS_PER_INSTANCE);
  }

  end(): void {
    // Draw the stabilizer string out to where the pen actually lifted, so the
    // line reaches the final cursor instead of stopping a leash-length short.
    // The catch-up point goes straight to the sampler (the EMA would only crawl
    // part-way to it on a single pass); the sampler interpolates the gap.
    if (this.stabilizer && this.sampler) {
      const tail: StampPoint[] = [];
      for (const sp of this.stabilizer.finish()) tail.push(...this.sampler.add(sp));
      if (tail.length > 0) this.emitStamps(tail);
    }
    // A tap (the stroke never moved): draw what was held, at angle 0.
    if (this.heldStart) {
      const held = this.heldStart;
      this.heldStart = null;
      this.dirHeldOff = true;
      this.emitStamps(held);
      this.dirHeldOff = false;
    }
    this.finalizeTail();
    this.brush = null;
    this.sampler = null;
    this.smoother = null;
    this.stabilizer = null;
    this.target = null;
    this.pending = [];
  }

  dispose(): void {
    this.stampRenderer.dispose();
  }

  /**
   * GPU texture for a grain pattern id (stamp renderer's cache), or null if the
   * pattern is unknown. Used by the settle pass (wet-engine Phase 0) so
   * granulation samples the exact same paper as the brush's tooth.
   */
  grainTexture(id: string): WebGLTexture | null {
    const pattern = getGrain(id);
    return pattern ? this.stampRenderer.resolveGrain(pattern) : null;
  }

  /**
   * GPU texture for a brush tip id (stamp renderer's cache), or null for an
   * auto/procedural tip. Used by the wet mixer to shape its dab with the
   * brush's own tip — blending that keeps the mark's texture.
   */
  tipTexture(id: string): { texture: WebGLTexture; rgba: boolean } | null {
    return this.stampRenderer.tipTexture(getTip(id));
  }

  // ── Taper (stroke-end thinning) ──

  /** Entry ramp: 0 at the stroke start → 1 once `taperEntry` px have been drawn. */
  private entryFactor(cumDist: number): number {
    return this.taperEntry > 0 ? clamp01(cumDist / this.taperEntry) : 1;
  }

  /** Multiply a dab's radius (every symmetry copy) by `factor`, in place. */
  private scaleDabRadius(buf: Float32Array, off: number, len: number, factor: number): void {
    if (factor === 1) return;
    for (let k = off; k < off + len; k += FLOATS_PER_INSTANCE) buf[k + 2] *= factor;
  }

  /**
   * Draw the deferred dabs that are now `taperExit` px behind the stroke's
   * leading edge — they're permanently in the body, so only entry taper applies.
   * Called after every `add()` while exit taper is on.
   */
  private flushBody(): void {
    // Fit: until the stroke is as long as entry + exit nothing is final — if it
    // ends here, both ramps shrink and every dab so far changes size.
    if (this.taperFit && this.cumDist < this.taperEntry + this.taperExit) return;
    const threshold = this.cumDist - this.taperExit;
    let n = 0;
    while (n < this.pending.length && this.pending[n].cumDist <= threshold) n++;
    if (n === 0) return;
    const ready = this.pending.splice(0, n);
    this.drawPending(ready, (cumDist) => this.entryFactor(cumDist));
  }

  /** On stroke end, ramp and draw whatever tail is still deferred — through
   *  the same `tailFactor` the live tail used, so lifting changes nothing. */
  private finalizeTail(): void {
    if (this.pending.length === 0) return;
    const total = this.cumDist;
    this.drawPending(this.pending, (cumDist) => tailFactor(this.taperOf(), cumDist, total));
    this.pending = [];
  }

  private taperOf(): Taper {
    return { entry: this.taperEntry, exit: this.taperExit, fit: this.taperFit };
  }

  /** True while a stroke with exit taper is in progress (its tail is deferred). */
  get hasDeferredTail(): boolean {
    return this.taperExit > 0 && this.brush !== null;
  }

  /**
   * The deferred tail as it would be drawn if the pen lifted now: tapered to a
   * point at the current end. For the live preview only — nothing is drawn or
   * consumed. Null when there is no deferred tail.
   */
  liveTail(): { data: Float32Array; count: number; bounds: Bounds | null } | null {
    if (!this.hasDeferredTail || this.pending.length === 0) return null;
    const total = this.cumDist;
    return buildTail(this.pending, (cumDist) => tailFactor(this.taperOf(), cumDist, total));
  }

  /** Drain the box drawn into the stroke target since the last call. */
  takeBodyDirty(): Bounds | null {
    const b = this.bodyDirty;
    this.bodyDirty = null;
    return b;
  }

  /** Concatenate deferred dab blocks, apply a per-dab radius factor, and draw. */
  private drawPending(items: DeferredDab[], factorFor: (cumDist: number) => number): void {
    const { data, count, bounds } = buildTail(items, factorFor);
    if (count === 0) return;
    this.noteBodyDirty(bounds);
    this.drawInstances(data, count);
  }

  private noteBodyDirty(b: Bounds | null): void {
    if (!b || this.taperExit <= 0) return;
    const d = this.bodyDirty;
    this.bodyDirty = d
      ? {
          minX: Math.min(d.minX, b.minX),
          minY: Math.min(d.minY, b.minY),
          maxX: Math.max(d.maxX, b.maxX),
          maxY: Math.max(d.maxY, b.maxY),
        }
      : { ...b };
  }

  /** Render an instance buffer with the current brush/tip/grain into the target. */
  private drawInstances(data: Float32Array, count: number): void {
    if (this.target) this.drawInstancesInto(this.target.framebuffer, data, count);
  }

  /**
   * Render an instance buffer with the current brush/tip/grain/mask into
   * `framebuffer` (doc-sized, like the target). The live-tail preview uses it
   * to draw the deferred tail without touching the stroke itself.
   */
  drawInstancesInto(framebuffer: WebGLFramebuffer, data: Float32Array, count: number): void {
    if (count === 0 || !this.brush || !this.target) return;
    this.stampRenderer.draw(
      framebuffer,
      this.target.width,
      this.target.height,
      data,
      count,
      this.tip,
      this.target.mask,
      this.brush.wash,
      this.grain,
      this.maskTip,
      this.maskStrength,
      this.brush.useTipColor ?? false,
      this.brush.tipRecolor ?? null,
      this.paperActive ? this.paperDraw : null,
      // Only the paper pass reads the surface, so don't bind it otherwise.
      this.paperActive && this.paperDraw ? this.target.surface ?? null : null,
    );
  }

  /**
   * The document's paper, as a tooth every painting stamp is bitten by
   * (v0.153.0). Set by the paint engine from `setPaper`; null = smooth.
   *
   * Strength is scaled down from the paper's own value by the caller: the
   * paper's 0..1 is tuned for the wet sim's physics, and applied raw as a
   * coverage cutoff it would shred a dry stroke.
   */
  private docPaper: GrainDraw | null = null;
  /** `docPaper` × the current brush's `paperResponse`; null = no paper pass. */
  private paperDraw: GrainDraw | null = null;
  /** False while erasing — see `setPaperActive`. */
  private paperActive = true;

  setDocPaper(paper: GrainDraw | null): void {
    this.docPaper = paper;
    this.syncPaperDraw();
  }

  /**
   * Fold the brush's `paperResponse` into the document paper's strength. A
   * response of 0 nulls the paper out rather than passing strength 0 — the
   * shader's cutoff still nicks the darkest tile pixels at zero strength, which
   * is exactly the speckle an ink brush must not have.
   */
  private syncPaperDraw(): void {
    const response = Math.min(1, Math.max(0, this.brush?.paperResponse ?? 1));
    this.paperDraw =
      this.docPaper && response > 0
        ? { ...this.docPaper, strength: this.docPaper.strength * response }
        : null;
  }

  /**
   * Whether the document paper bites this stroke. The paint engine turns it OFF
   * for erase strokes, and that is not a detail: an eraser carved by the paper
   * tooth stops clearing in one pass, which is precisely the complaint fixed in
   * v0.151.0 ("you have to move the eraser 3-4 times"). Paper texture belongs
   * to *laying paint down*, not to taking it away.
   */
  setPaperActive(active: boolean): void {
    this.paperActive = active;
  }

  /**
   * The dab's deterministic orientation (radians): the rotation source's angle
   * — tilt azimuth (`tiltRotation`, the default source), stroke direction, barrel
   * twist (0..1), or none — plus its fixed offset and the tip's static Angle.
   * Random jitter/spin are added by the caller.
   */
  private orientation(tiltRotation: number, twist01: number, dirAngle: number): number {
    const r = this.brush!.dynamics?.rotation;
    let rot = tiltRotation;
    if (r) {
      if (r.source === 'angle') rot = dirAngle;
      // Barrel twist: map the 0..1 sensor (0..360°) onto a full turn.
      else if (r.source === 'twist') rot = twist01 * Math.PI * 2;
      else if (r.source === 'none') rot = 0;
      if (r.offset) rot += r.offset;
    }
    return rot + this.tipAngle;
  }

  /**
   * Spacing multiplier for a flattened tip: its half-width along the travel
   * direction over its long half-axis (Krita's anisotropic spacing), so dab
   * overlap — and so `linearizeAlpha`'s density — is the same whichever way the
   * stroke runs. Unknown orientation (the first stamp, or random jitter/spin)
   * assumes the thin side: denser, but a hairline never beads.
   */
  private tipSpacingFactor(s: StampPoint, dir?: { x: number; y: number }): number {
    const k = this.tipRoundness;
    const dyn = this.brush!.dynamics;
    if (!dir || dyn?.rotation?.jitter || dyn?.spin?.length) return k;
    const move = Math.atan2(dir.y, dir.x);
    const twist01 = ((((s.twist ?? 0) % 360) + 360) % 360) / 360;
    const rot = this.orientation(this.tiltShape(s).rotation, twist01, move);
    return ellipseChordFactor(k, rot - move);
  }

  /**
   * Radius (doc px) used to derive per-dab spacing. Uses the pressure (and tilt)
   * at the stamp; speed/distance/etc. aren't known until the dab loop, so this
   * is a pressure-driven estimate — the dominant term for size — matching how
   * MyPaint/Krita space dabs by the current radius.
   */
  private radiusForSpacing(s: StampPoint): number {
    const r = this.radiusForSpacingBase(s);
    const shade = this.brush!.tiltShade;
    // A leaned-over pencil's dab is bigger (tiltShade): space by that size, or
    // the dabs crowd and the tone builds darker than `flow` says.
    return shade ? r * tiltShadeFactors(shade, Math.min(1, Math.hypot(s.tiltX ?? 0, s.tiltY ?? 0))).size : r;
  }

  private radiusForSpacingBase(s: StampPoint): number {
    const b = this.brush!;
    const dyn = b.dynamics;
    // Mirror the dab loop: the global size-pressure override is path-independent.
    if (b.forceSizePressure) {
      return Math.max(0.5, (b.size * Math.max(0.15, this.curvedPressure(s.pressure))) / 2);
    }
    if (dyn?.size?.length) {
      const state: DynamicsState = {
        pressure: Math.min(1, Math.max(0, s.pressure)),
        speed: 0,
        tilt: Math.min(1, Math.hypot(s.tiltX ?? 0, s.tiltY ?? 0)),
        twist: (((s.twist ?? 0) % 360) + 360) % 360 / 360,
        angle: 0.5,
        distance: 0,
        fade: 0,
        random: 0.5,
      };
      return Math.max(0.5, (b.size * Math.max(0.05, evalBindings(dyn.size, state, dyn.sizeCombine))) / 2);
    }
    return this.radiusFor(this.curvedPressure(s.pressure));
  }

  /**
   * Opacity linearization (`opaqueLinearize`, default 0.9). Rescales a dab's
   * target alpha to `1 - (1-a)^(1/dabsPerPixel)` so that the dabs overlapping a
   * pixel build back up to `a`, independent of spacing. Skipped in wash mode and
   * for fully opaque dabs (a no-op there).
   */
  private linearizeAlpha(a: number): number {
    const b = this.brush!;
    const lin = b.opaqueLinearize ?? 0.9;
    // Skip for: wash (MAX already caps), opaque dabs, scatter brushes whose dabs
    // don't tile along the path, and IMAGE-TIP brushes (chalk/bristle/spatter) —
    // their tip texture carries its own coverage, so lowering per-dab alpha just
    // makes the texture sparse and the stroke read as beaded/faint.
    if (lin <= 0 || b.wash || a >= 0.999 || b.dynamics?.scatter || this.tip.kind === 'image') {
      return a;
    }
    const dabsPerPixel = Math.max(1, 1 / Math.max(0.02, b.spacing));
    const linearized = 1 - Math.pow(1 - a, 1 / dabsPerPixel);
    return a + (linearized - a) * lin;
  }

  /** Apply the brush's pressure response curve (exponent) to raw pressure. */
  private curvedPressure(pressure: number): number {
    const p = Math.min(1, Math.max(0, pressure));
    const curve = this.brush!.pressureCurve;
    return curve === 1 ? p : Math.pow(p, curve);
  }

  /** Pressure → stamp radius (sizePressure blends between fixed and linear). */
  private radiusFor(pressure: number): number {
    const b = this.brush!;
    return Math.max(0.5, (b.size * legacySizeFactor(b.sizePressure, pressure)) / 2);
  }

  /** Pressure → stamp alpha. */
  private flowFor(pressure: number): number {
    const b = this.brush!;
    const factor = 1 - b.flowPressure + b.flowPressure * pressure;
    return Math.min(1, Math.max(0, b.flow * factor));
  }

  /**
   * Pen tilt → an angled ellipse for the stamp. Tilt magnitude shrinks the
   * minor axis (area-preserving in the shader); tilt azimuth sets the rotation.
   * Returns the rotation (radians) and aspect (minor/major, 1 = round).
   */
  private tiltShape(s: StampPoint): { rotation: number; aspect: number } {
    const strength = this.brush!.tiltStrength;
    const tx = s.tiltX ?? 0;
    const ty = s.tiltY ?? 0;
    const mag = Math.min(1, Math.hypot(tx, ty));
    if (strength <= 0 || mag < 1e-4) return { rotation: 0, aspect: 1 };
    const MIN_ASPECT = 0.3; // hardest squash at full tilt (~3.3:1 ellipse)
    return {
      rotation: Math.atan2(ty, tx),
      aspect: 1 - mag * strength * (1 - MIN_ASPECT),
    };
  }
}

/**
 * Side-of-lead shading (`BrushSettings.tiltShade`): size and flow multipliers
 * for a pen tilt (0 upright … 1 flat). 1/1 below `from`; a smoothstep to
 * `size`/`flow` at fully flat.
 */
export function tiltShadeFactors(
  shade: { from: number; size: number; flow: number } | undefined,
  tilt: number,
): { size: number; flow: number } {
  if (!shade || tilt <= shade.from) return { size: 1, flow: 1 };
  const u = Math.min(1, (tilt - shade.from) / Math.max(1e-6, 1 - shade.from));
  const k = u * u * (3 - 2 * u);
  return { size: 1 + (shade.size - 1) * k, flow: 1 + (shade.flow - 1) * k };
}

/**
 * The legacy size response: `sizePressure` blends between a fixed size and one
 * linear in (curved) pressure. Floored at 15% of the brush size, so even the
 * lightest touch leaves a visible mark.
 */
export function legacySizeFactor(sizePressure: number, curvedPressure: number): number {
  return Math.max(0.15, 1 - sizePressure + sizePressure * curvedPressure);
}

/**
 * The dab diameter (doc px, before speed and tilt) a brush stamps at a raw
 * pen pressure — the same three paths as the dab loop: a forced size
 * pressure, the dynamics size bindings, or the legacy response. The hover
 * ring uses it so it matches the mark (v0.241.12); sensors a hover cannot
 * know take their mid-stroke values (speed 0, fade done, random ½).
 */
export function dabDiameterAt(b: BrushSettings, pressure: number): number {
  const p = Math.min(1, Math.max(0, pressure));
  const cp = b.pressureCurve === 1 ? p : Math.pow(p, b.pressureCurve);
  if (b.forceSizePressure) return b.size * Math.max(0.15, cp);
  const dyn = b.dynamics;
  if (dyn?.size?.length) {
    const state: DynamicsState = { pressure: p, speed: 0, tilt: 0, twist: 0, angle: 0.5, distance: 0, fade: 1, random: 0.5 };
    return b.size * Math.max(0.05, evalBindings(dyn.size, state, dyn.sizeCombine));
  }
  return b.size * legacySizeFactor(b.sizePressure, cp);
}
