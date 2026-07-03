import type { BrushSettings } from '../../engine/brush/brush-presets';
import type { BrushDynamics, CurvePoint, SensorBinding, SensorType } from '../../engine/brush/dynamics';

/**
 * ABR descriptor → BrushSettings mapping (brush-import spec Phase 2).
 *
 * Written against OBSERVED descriptors, not documentation: the key
 * vocabulary below was dumped from real packs (K.M. Alexander's Mercator &
 * Müller for the tip block, Krita's `brushes_by_mar_ka` test file for the
 * dynamics blocks — see docs/brush-import-spec.md for the mapping table).
 * Anything present-but-unmapped is reported in `unmapped` and dev-logged by
 * the caller, never silently dropped.
 */

/** Photoshop's control dropdown, in `bVTy` order. */
const CONTROLS = ['off', 'fade', 'pressure', 'tilt', 'wheel', 'rotation', 'initialDirection', 'direction'] as const;
type AbrControl = (typeof CONTROLS)[number];

/** Sensor a PS control maps onto (null = unsupported → caveat). */
const CONTROL_SENSOR: Record<AbrControl, SensorType | null> = {
  off: null,
  fade: 'fade',
  pressure: 'pressure',
  tilt: 'tilt',
  wheel: 'twist',
  rotation: 'twist',
  initialDirection: 'angle',
  direction: 'angle',
};

const LINEAR: CurvePoint[] = [
  { x: 0, y: 0 },
  { x: 1, y: 1 },
];

interface Unit {
  unit?: string;
  value?: number;
}

interface VarianceBlock {
  bVTy?: number;
  fStp?: number;
  jitter?: Unit;
}

const num = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;
const unitVal = (v: unknown, fallback: number): number =>
  num((v as Unit | undefined)?.value, fallback);
const control = (block: VarianceBlock | undefined): AbrControl =>
  CONTROLS[num(block?.bVTy, 0)] ?? 'off';
const jitterPct = (block: VarianceBlock | undefined): number =>
  Math.max(0, unitVal(block?.jitter, 0)) / 100;

/** A control's sensor binding scaled onto [min, 1], or null when off,
 *  unsupported, or degenerate (min ≥ 1 — e.g. minimumDiameter 100% means the
 *  control has no effect in Photoshop either). */
function controlBinding(block: VarianceBlock | undefined, min: number): SensorBinding | null {
  const sensor = CONTROL_SENSOR[control(block)];
  if (!sensor) return null;
  const lo = Math.min(Math.max(min, 0), 1);
  if (lo >= 1) return null;
  return { sensor, curve: LINEAR, min: lo, max: 1 };
}

/** Random-jitter binding: multiplies the parameter by [1−jitter, 1]. */
function jitterBinding(pct: number, floor = 0): SensorBinding | null {
  if (pct <= 0) return null;
  return { sensor: 'random', curve: LINEAR, min: Math.max(floor, 1 - pct), max: 1 };
}

export interface MappedAbr {
  /** Overrides merged onto the importer's defaults. */
  settings: Partial<BrushSettings>;
  /** One-time transform baked into the imported tip bitmap. */
  tipTransform?: { angleDeg: number; roundnessPct: number; flipX: boolean; flipY: boolean };
  /** `sampledData` UUID of the dual-brush tip (link to `maskTip` post-import). */
  dualTipUuid?: string;
  /** Present-but-unmapped features, for the dev console (never silent). */
  unmapped: string[];
}

/**
 * Map one preset descriptor (an entry of the desc block's `Brsh` list, as
 * attached to `AbrTip.desc`) onto our engine's settings.
 */
export function mapAbrDescriptor(desc: Record<string, unknown>): MappedAbr {
  const s: Partial<BrushSettings> = {};
  const dyn: BrushDynamics = {};
  const unmapped: string[] = [];
  let tipTransform: MappedAbr['tipTransform'];
  let dualTipUuid: string | undefined;

  // ── Tip block: size, spacing, one-time shape transform ──
  const tip = desc['Brsh'] as Record<string, unknown> | undefined;
  if (tip) {
    const dmtr = unitVal(tip['Dmtr'], 0);
    if (dmtr > 0) s.size = Math.min(512, Math.max(1, Math.round(dmtr)));
    const spacingOn = tip['Intr'] !== false;
    const spcn = unitVal(tip['Spcn'], 25);
    // Spacing % of diameter; spacing OFF in PS = paint at pointer-event rate
    // (very dense) — approximate with our floor.
    s.spacing = spacingOn ? Math.min(4, Math.max(0.02, spcn / 100)) : 0.05;
    const angleDeg = unitVal(tip['Angl'], 0);
    const roundnessPct = unitVal(tip['Rndn'], 100);
    const flipX = tip['flipX'] === true;
    const flipY = tip['flipY'] === true;
    if (angleDeg !== 0 || roundnessPct < 100 || flipX || flipY) {
      tipTransform = { angleDeg, roundnessPct, flipX, flipY };
    }
  }

  // ── Tip dynamics: size / angle / roundness variance ──
  if (desc['useTipDynamics'] === true) {
    const szVr = desc['szVr'] as VarianceBlock | undefined;
    const minDiam = unitVal(desc['minimumDiameter'], 0) / 100;
    const szControl = controlBinding(szVr, minDiam);
    const szJitter = jitterBinding(jitterPct(szVr), minDiam);
    const size: SensorBinding[] = [];
    if (szControl) size.push(szControl);
    if (szJitter) size.push(szJitter);
    if (size.length) dyn.size = size;
    if (control(szVr) === 'pressure') s.sizePressure = 1 - minDiam;
    if (szVr && control(szVr) === 'wheel') unmapped.push('szVr control: stylus wheel (mapped to twist)');

    const angleVr = desc['angleDynamics'] as VarianceBlock | undefined;
    const angleCtl = control(angleVr);
    const angleJit = jitterPct(angleVr);
    if (angleCtl === 'direction' || angleCtl === 'initialDirection') {
      dyn.rotation = { source: 'angle', jitter: angleJit };
    } else if (angleJit > 0) {
      dyn.rotation = { source: 'none', jitter: angleJit };
    }

    const roundVr = desc['roundnessDynamics'] as VarianceBlock | undefined;
    const roundJit = jitterPct(roundVr);
    const minRound = unitVal(desc['minimumRoundness'], 0) / 100;
    if (roundJit > 0) {
      const b = jitterBinding(roundJit, Math.max(0.05, minRound));
      if (b) dyn.ratio = [b];
    }

    const tiltScale = unitVal(desc['tiltScale'], 0);
    if (tiltScale > 0) s.tiltStrength = Math.min(1, tiltScale / 200);
  }

  // ── Paint dynamics (PS "Transfer"): opacity → flow, flow → flow ──
  if (desc['usePaintDynamics'] === true) {
    const flow: SensorBinding[] = [];
    for (const key of ['opVr', 'prVr'] as const) {
      const block = desc[key] as VarianceBlock | undefined;
      const b = controlBinding(block, 0.02);
      if (b && !flow.some((x) => x.sensor === b.sensor)) flow.push(b);
      const j = jitterBinding(jitterPct(block), 0.02);
      if (j && !flow.some((x) => x.sensor === 'random')) flow.push(j);
    }
    if (flow.length) {
      dyn.flow = flow;
      if (flow.some((b) => b.sensor === 'pressure')) s.flowPressure = 1;
    }
  }

  // ── Scatter ──
  if (desc['useScatter'] === true) {
    const sc = desc['scatterDynamics'] as VarianceBlock | undefined;
    // PS scatter is % of diameter (can exceed 100); our scatter is a Gaussian
    // fraction of size. 0.5× reads closest side-by-side (caveat in the table).
    const amount = jitterPct(sc) * 0.5;
    if (amount > 0) dyn.scatter = Math.min(2, amount);
    const count = num(desc['Cnt'], 1);
    if (count > 1 && typeof s.spacing === 'number') {
      // No per-stamp count in our engine — approximate density with tighter
      // spacing (caveat).
      s.spacing = Math.max(0.02, s.spacing / count);
    }
  }

  // ── Wet edges / airbrush / noise ──
  if (desc['Wtdg'] === true) s.settle = { edgeDarken: 0.6, granulate: 0 };
  if (desc['Rpt'] === true) {
    s.airbrush = { rate: 15 };
    s.wash = false;
  }
  if (desc['Nose'] === true) s.grain = { id: 'speckle', scale: 40, strength: 0.3, move: 1 };

  // ── Dual brush → maskTip (linked post-import via the samp UUID) ──
  const dual = desc['dualBrush'] as Record<string, unknown> | undefined;
  if (dual?.['useDualBrush'] === true) {
    const dualTip = dual['Brsh'] as Record<string, unknown> | undefined;
    const sd = typeof dualTip?.['sampledData'] === 'string' ? (dualTip['sampledData'] as string).trim() : '';
    if (sd) dualTipUuid = sd;
    else unmapped.push('dualBrush without sampledData');
  }

  // ── Known-but-unsupported blocks: report, never silently drop ──
  if (desc['useTexture'] === true) unmapped.push('useTexture (texture block unmapped — no observed corpus yet)');
  if (desc['useColorDynamics'] === true) unmapped.push('useColorDynamics');
  if (desc['useBrushPose'] === true) unmapped.push('useBrushPose');

  if (Object.keys(dyn).length) s.dynamics = dyn;
  return { settings: s, tipTransform, dualTipUuid, unmapped };
}
