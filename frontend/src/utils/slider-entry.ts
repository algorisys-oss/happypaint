/**
 * slider-entry — typed values for the side Size / Opacity sliders (artist
 * round 29: inking needs exact settings, not slider guesses). Lenient on
 * input: the unit may be typed or not, a decimal comma counts, and an
 * out-of-range number is clamped rather than refused. Anything that is not a
 * plain number is no value, and the edit is dropped.
 */

export interface EntryRange {
  min: number;
  max: number;
  /** Digits kept after the point. */
  decimals: number;
}

const round = (v: number, decimals: number) => {
  const k = 10 ** decimals;
  return Math.round(v * k) / k;
};

/** Typed text → a value inside the range, or null when it isn't a number. */
export function parseEntry(text: string, r: EntryRange): number | null {
  const t = text.trim().replace(/\s*(px|%)$/i, '').replace(',', '.');
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  return Math.min(r.max, Math.max(r.min, round(Number(t), r.decimals)));
}

/** A value as the field shows it ("12", "2.5"). */
export function formatEntry(v: number, r: EntryRange): string {
  return String(round(v, r.decimals));
}
