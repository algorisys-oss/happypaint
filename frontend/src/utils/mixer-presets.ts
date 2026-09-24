/**
 * mixer-presets — Photoshop's Mixer Brush combination menu (artist feedback
 * round 20): Dry / Moist / Wet / Very Wet, each with a light and heavy
 * variant, setting the tool's Wet / Load / Mix in one pick.
 *
 * Names follow Photoshop (the artist's vocabulary); the numbers are tuned for
 * OUR mixer rather than copied. The knobs mean the same things
 * (`smudge-renderer.ts`: Wet = canvas pickup, Load = paint on the brush, Mix =
 * canvas share of the colour), but Load drains over `load × 120` dabs here, so
 * Photoshop's 5% Moist load would run dry in a few dabs.
 *   Dry      — no pickup, pure brush colour; the variants change Load.
 *   Moist+   — each family is wetter and carries less paint, so it drags more
 *              canvas; the variants change Mix (Light Mix = mostly brush
 *              colour, Heavy Mix = mostly canvas).
 * Tuned by eye on red/blue bands (round 20). Heavy Mix stays at or below 0.75
 * in the Wet family: at 0.85 a Wet 60 stroke faded out partway down the bands.
 */

export interface MixerPreset {
  id: string;
  label: string;
  /** 0..1, as the tool store holds them. */
  wet: number;
  load: number;
  mix: number;
}

const family = (
  name: string,
  wet: number,
  load: number,
  variants: [suffix: string, load: number, mix: number][],
): MixerPreset[] =>
  variants.map(([suffix, l, mix]) => ({
    id: [name, suffix].filter(Boolean).join(' ').toLowerCase().replace(/,?\s+/g, '-'),
    label: suffix ? `${name}, ${suffix}` : name,
    wet,
    load: l || load,
    mix,
  }));

export const MIXER_PRESET_GROUPS: { label: string; presets: MixerPreset[] }[] = [
  {
    label: 'Dry',
    presets: family('Dry', 0, 0.5, [
      ['', 0, 0],
      ['Light Load', 0.15, 0],
      ['Heavy Load', 1, 0],
    ]),
  },
  {
    label: 'Moist',
    presets: family('Moist', 0.25, 0.4, [
      ['', 0, 0.3],
      ['Light Mix', 0, 0.1],
      ['Heavy Mix', 0, 0.6],
    ]),
  },
  {
    label: 'Wet',
    presets: family('Wet', 0.6, 0.3, [
      ['', 0, 0.5],
      ['Light Mix', 0, 0.25],
      ['Heavy Mix', 0, 0.75],
    ]),
  },
  {
    label: 'Very Wet',
    presets: family('Very Wet', 1, 0.15, [
      ['', 0, 0.6],
      ['Light Mix', 0, 0.35],
      ['Heavy Mix', 0, 0.85],
    ]),
  },
];

export const MIXER_PRESETS: MixerPreset[] = MIXER_PRESET_GROUPS.flatMap((g) => g.presets);

/** The preset the three knobs currently match, or 'custom'. Compared at the
 *  sliders' 1% resolution, so a /100 round trip still matches. */
export function mixerPresetId(wet: number, load: number, mix: number): string {
  const pct = (v: number) => Math.round(v * 100);
  const hit = MIXER_PRESETS.find(
    (p) => pct(p.wet) === pct(wet) && pct(p.load) === pct(load) && pct(p.mix) === pct(mix),
  );
  return hit ? hit.id : 'custom';
}
