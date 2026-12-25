/**
 * brush-route — which engine path a brush stroke starts on, and with what.
 *
 * A brush is not always painted with `beginStroke`. A fluid brush (live
 * watercolour / oils / blow) deposits into the wet simulation through
 * `beginWetStroke`; a wet brush (and the Mixer tool, whatever brush it holds)
 * drags and reloads paint through `beginSmudge`. Everything else is a dry
 * stamp stroke. The pointer handler and the scripting API both start strokes,
 * so the decision and the parameter set-up live here, once (v0.211.1 — they
 * used to be inline in `paint-canvas.tsx`, and the API could only paint dry).
 *
 * Pure: no engine, no stores. The caller supplies anything tool-specific.
 */
import type { PaintEngine, WetStrokeTip } from '../paint-engine';
import type { BrushSettings } from './brush-presets';
import { pigmentBody } from './paint-medium';
import { smudgeMotionOf } from './smudge-motion';

/** The fluid parameters `beginWetStroke` takes. */
export type FluidParams = Parameters<PaintEngine['beginWetStroke']>[2];
/** The wet-smudge parameters `beginSmudge` takes. */
export type WetSmudgeParams = NonNullable<Parameters<PaintEngine['beginSmudge']>[5]>;

/** The Mixer tool's own options (Photoshop's Mixer Brush), over whatever brush is loaded. */
export interface MixerOptions {
  mix: number;
  load: number;
  wetness: number;
  keep: boolean;
  /** Seed for the brush's scatter / random size / rotation along the smear. */
  seed: number;
}

export type BrushRoute =
  | { kind: 'fluid'; fluid: FluidParams; tip: WetStrokeTip; impasto: number }
  | { kind: 'wet'; wet: WetSmudgeParams; strength: number; impasto: number }
  | { kind: 'dry' };

/**
 * Decide the path for `eb` (the effective brush, sizes already in doc px).
 * `fluid` is whether a fluid brush may take the wet-simulation path at all:
 * the Brush tool on a GPU that supports it. `mixer` is set only for the Mixer
 * tool.
 */
export function routeBrush(eb: BrushSettings, opts: { fluid: boolean; mixer?: MixerOptions | null }): BrushRoute {
  // Fluid brush (wet engine): deposits water + suspended pigment into the
  // drying simulation — the paint keeps blooming after pointer-up.
  if (opts.fluid && eb.fluid) {
    return {
      kind: 'fluid',
      // The brush Opacity slider scales the pigment load (water unchanged), so
      // lower opacity = a more transparent wash — same contract as the
      // mixer-wet path (v0.119.3). Without this, Opacity was ignored.
      fluid: {
        water: eb.fluid.water,
        pigment: eb.fluid.pigment * eb.opacity,
        // Re-wet scrubbing strength rides Opacity too (gentler lift at low
        // opacity); blow passes through unscaled.
        rewet: eb.fluid.rewet !== undefined ? eb.fluid.rewet * eb.opacity : undefined,
        blow: eb.fluid.blow,
        oil: eb.fluid.oil,
        halo: eb.fluid.halo,
      },
      // The brush's own tip shapes the live dabs (v0.195.3).
      tip: {
        tipId: eb.tipId,
        roundness: eb.tipRoundness,
        angleDeg: eb.tipAngleDeg,
        rotation: eb.dynamics?.rotation
          ? { source: eb.dynamics.rotation.source, offset: eb.dynamics.rotation.offset }
          : undefined,
        tiltStrength: eb.tiltStrength,
      },
      impasto: eb.impasto?.depth ?? 0,
    };
  }
  // Wet brush: route through the smudge pickup path, depositing fresh colour
  // at the wet rate while dragging the underlying colour. The Mixer tool
  // always takes this path, with the TOOL's Wet / Load / Mix over whatever
  // brush is loaded: its tip textures the dab, pigment mixing on, Keep colour
  // honoured.
  const mixer = opts.mixer ?? null;
  const bw = mixer
    ? { mix: mixer.mix, load: mixer.load, pigment: true, wetness: mixer.wetness, tip: true, blend: undefined }
    : eb.wet;
  if (!bw || !(mixer || bw.wetness > 0)) return { kind: 'dry' };
  const wet: WetSmudgeParams = {
    mix: bw.mix,
    load: bw.load,
    pigment: bw.pigment,
    wetness: bw.wetness,
    // Textured wet dab: the brush's own tip shapes the mixer stamp, so
    // blending keeps the mark's tooth instead of wiping it smooth.
    tipId: bw.tip ? eb.tipId : undefined,
    blend: bw.blend,
    keep: mixer ? mixer.keep : undefined,
    // Load from the Alt-click patch, when one is loaded (round 20).
    patch: mixer ? true : undefined,
    // The Mixer follows its brush's edge and spacing, as Smudge does; wet
    // presets keep their classic soft disc.
    hardness: mixer ? eb.hardness : undefined,
    spacing: mixer ? eb.spacing : undefined,
    // Watercolour presets: dense dabs, each scaled to its share (v0.256.3).
    dabSpacing: mixer ? undefined : bw.dabSpacing,
    // The colour it lays flattens the relief it covers (v0.256.5).
    coversRelief: true,
    // …and its scatter, random size and tip rotation (round 30), so a leaf
    // brush blends as leaves rather than one smooth smear.
    motion: mixer ? smudgeMotionOf(eb, mixer.seed) : undefined,
    // Carry the brush's pressure dynamics into the wet path, so a brush pen
    // keeps its taper when you wet it (the scalar knobs, plus the global
    // force-pressure overrides — the wet path has no dab loop to evaluate full
    // sensor→curve bindings against).
    sizePressure: eb.forceSizePressure ? 1 : eb.sizePressure,
    flowPressure: eb.forceFlowPressure ? 1 : eb.flowPressure,
  };
  return {
    kind: 'wet',
    wet,
    // The brush Opacity slider IS the wet mark's master coverage. Wetness no
    // longer scales it — it only controls how much canvas paint the brush
    // drags (see smudge-renderer's wet model).
    strength: eb.opacity,
    // Pigment thins the paint's BODY as well as its colour (v0.157.0), so a
    // wet oil brush at low Pigment glazes without piling up relief — the same
    // rule the dry stamp path applies.
    impasto: pigmentBody(eb.impasto?.depth ?? 0, bw.load),
  };
}
