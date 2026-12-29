import type { PathFillStyle, PathSpec, PathStrokeStyle } from '../stroke/bezier-path';
import { allFills, allStrokes, mapPaints } from './appearance';
import type { Rgb } from './global-swatches';

/**
 * recolor-artwork — the selection's colours as a list you can remap
 * (v0.246.0; Illustrator's Edit ▸ Edit Colors ▸ Recolor Artwork, the
 * "current → new" table plus a hue / saturation / lightness shift).
 *
 * Colours are grouped by their 8-bit value (`colorKey`), so a shape and its
 * duplicate are one row even after float round-off. A remap touches fills,
 * strokes and every gradient stop; opacity is kept. A part that changes
 * colour leaves its global swatch (the link no longer describes it), the
 * same rule as every other recolour.
 */

export interface ArtColor {
  /** "#rrggbb", the 8-bit value the row stands for. */
  key: string;
  color: Rgb;
  /** Fills, strokes and gradient stops in this colour. */
  uses: number;
}

const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
/** "00".."ff": a key is three lookups and two concatenations (called once
 *  per fill, stroke and stop, so string building dominated a remap). */
const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
export const colorKey = (c: readonly number[]): string => '#' + HEX[byte(c[0])] + HEX[byte(c[1])] + HEX[byte(c[2])];

/** Every colour in `specs`, most used first (ties: darkest first, so the order is stable). */
export function collectColors(specs: readonly PathSpec[]): ArtColor[] {
  const rows = new Map<string, ArtColor>();
  const add = (c: readonly number[]) => {
    const key = colorKey(c);
    const r = rows.get(key);
    if (r) r.uses++;
    else rows.set(key, { key, color: [c[0], c[1], c[2]], uses: 1 });
  };
  // The appearance stack's paints too (v0.250.0).
  for (const s of specs) {
    for (const f of allFills(s)) {
      if (f.gradient) for (const st of f.gradient.stops) add(st.color);
      else if (f.field) for (const p of f.field.points) add(p.color);
      else add(f.color);
    }
    for (const st of allStrokes(s)) add(st.color);
  }
  const lum = (c: Rgb) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return [...rows.values()].sort((a, b) => b.uses - a.uses || lum(a.color) - lum(b.color) || (a.key < b.key ? -1 : 1));
}

/** The specs with each colour whose key is in `map` replaced; the same object where nothing changed. */
export function remapColors(specs: readonly PathSpec[], map: ReadonlyMap<string, Rgb>): PathSpec[] {
  // Entries that change their colour, decided once rather than per part.
  const real = new Map<string, Rgb>();
  for (const [k, n] of map) if (colorKey(n) !== k) real.set(k, [n[0], n[1], n[2]]);
  if (!real.size) return [...specs];
  const to = (c: readonly number[]): Rgb | null => {
    const n = real.get(colorKey(c));
    return n ? [n[0], n[1], n[2]] : null;
  };
  const fill = (f: PathFillStyle): PathFillStyle => {
    // A freeform gradient's or mesh's points (v0.268.0), each on its own.
    if (f.field) {
      let hit = false;
      const points = f.field.points.map((p) => {
        const n = to(p.color);
        if (!n) return p;
        hit = true;
        return { ...p, color: n };
      });
      if (!hit) return f;
      const { swatch: _unlinked, ...rest } = f;
      return { ...rest, field: { ...f.field, points } };
    }
    if (f.gradient) {
      let hit = false;
      const stops = f.gradient.stops.map((st) => {
        const n = to(st.color);
        if (!n) return st;
        hit = true;
        return { ...st, color: n };
      });
      if (!hit) return f;
      const { swatch: _unlinked, ...rest } = f;
      return { ...rest, color: [...stops[0].color] as Rgb, gradient: { ...f.gradient, stops } };
    }
    const n = to(f.color);
    if (!n) return f;
    const { swatch: _unlinked, ...rest } = f;
    return { ...rest, color: n };
  };
  const stroke = (s: PathStrokeStyle): PathStrokeStyle => {
    const n = to(s.color);
    if (!n) return s;
    const { swatch: _unlinked, ...rest } = s;
    return { ...rest, color: n };
  };
  // Every paint, the appearance stack's included (v0.250.0).
  return specs.map((s) => mapPaints(s, fill, stroke));
}

/** RGB 0..1 → HSL (h 0..360, s and l 0..1). */
export function rgbToHsl([r, g, b]: readonly number[]): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d < 1e-12) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [(h * 60 + 360) % 360, Math.min(1, s), l];
}

/** HSL → RGB 0..1. */
export function hslToRgb(h: number, s: number, l: number): Rgb {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const [r, g, b] = hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
  const m = l - c / 2;
  return [r + m, g + m, b + m];
}

export interface HslShift {
  /** Degrees added to the hue. */
  hue: number;
  /** −100..100: −100 is grey, +100 doubles toward full saturation. */
  saturation: number;
  /** −100..100: toward black or white. */
  lightness: number;
}

/**
 * One colour shifted. Saturation and lightness move proportionally toward
 * their end (+50 lightness = halfway to white), so a shift never clips and
 * greys stay grey under a hue turn.
 */
export function shiftColor(c: Rgb, sh: HslShift): Rgb {
  if (!sh.hue && !sh.saturation && !sh.lightness) return c;
  let [h, s, l] = rgbToHsl(c);
  h += sh.hue;
  const ds = Math.max(-1, Math.min(1, sh.saturation / 100));
  s = ds < 0 ? s * (1 + ds) : s + (1 - s) * ds;
  const dl = Math.max(-1, Math.min(1, sh.lightness / 100));
  l = dl < 0 ? l * (1 + dl) : l + (1 - l) * dl;
  return hslToRgb(h, s, l);
}

/**
 * The colour each row becomes: its own pick if it has one (`picked`, by
 * key), else its colour, then the shift on top. Keys absent from the
 * result's change set map to themselves and are left out.
 */
export function plannedMap(rows: readonly ArtColor[], picked: ReadonlyMap<string, Rgb>, sh: HslShift): Map<string, Rgb> {
  const out = new Map<string, Rgb>();
  for (const r of rows) {
    const next = shiftColor(picked.get(r.key) ?? r.color, sh);
    if (colorKey(next) !== r.key) out.set(r.key, next);
  }
  return out;
}
