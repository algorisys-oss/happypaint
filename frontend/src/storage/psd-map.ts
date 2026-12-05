/**
 * psd-map — happypaint's adjustment and fill layers ⇄ Photoshop's (v0.193.0).
 *
 * Before this, a PSD's adjustment / fill layers were flattened on import and
 * ours were written as empty layers on export, so a round trip through
 * Photoshop lost every one. These pure functions map the kinds whose meaning
 * lines up; anything else returns null and keeps the old behaviour.
 *
 * What is EXACT (same units, or ×255 / ×100 with rounding Photoshop's integer
 * fields force): Invert, Posterize, Threshold, Hue/Saturation (master),
 * Levels (RGB), Curves (RGB + channels), Gradient Map, colour fills, and a
 * gradient fill's stops / shape / Reverse.
 *
 * What is a CONVENTION we chose and could not check against Photoshop here:
 *  - Brightness/Contrast is rescaled to Photoshop's modern (non-legacy) ranges:
 *    brightness ±1 → ±150, contrast +1 → +100 and −1 → −50. The round trip is
 *    exact; Photoshop's own curve for those numbers may differ from ours.
 *  - A gradient midpoint sits on the stop to the RIGHT of its segment in
 *    Photoshop's list (ours keeps it on the left stop).
 *  - A gradient fill's geometry: Photoshop's centre is the document centre +
 *    `offset` (fractions of the canvas), and at scale 1 the gradient spans the
 *    document's extent along the angle (half of it for the centred shapes).
 *    Ours is two end points; this converts both ways exactly. ag-psd writes
 *    scale and offset as whole percents, so a saved file snaps to 1%.
 */

import type { AdjustmentLayer, Color, ColorStop, OpacityStop, VectorContent } from 'ag-psd';
import type { AdjustmentKind, AdjustmentParams, GradientStop } from '../engine/adjustments/adjustment-renderer';
import { BW_DEFAULT_WEIGHTS, parsedLut, SC_RANGES } from '../engine/adjustments/adjustment-renderer';
import { lutFormatOf } from '../engine/adjustments/lut3d';
import type { CurvePoint } from '../engine/brush/dynamics';
import type { Rgb } from '../engine/color/color';
import { sampleStops, type GradientShape, type ResolvedStop } from '../utils/gradient';
import { labToSrgb } from '../engine/color/press-profile';

type Size = { width: number; height: number };

/** The adjustment kinds that map to a Photoshop adjustment layer. */
export const PSD_ADJUSTMENT_KINDS: readonly AdjustmentKind[] = [
  'invert', 'posterize', 'threshold', 'brightness-contrast', 'levels', 'curves', 'hue-saturation', 'gradient-map',
  'exposure', 'vibrance', 'photo-filter', 'channel-mixer', 'black-white', 'color-balance', 'cmyk-selective-color',
  'color-lookup',
];

const pctOf = (v: number | undefined, d: number, lo: number, hi: number) => Math.round(clamp(v ?? d, lo, hi) * 100);
const cbOut = (cr: number | undefined, mg: number | undefined, yb: number | undefined) => ({
  cyanRed: pctOf(cr, 0, -1, 1),
  magentaGreen: pctOf(mg, 0, -1, 1),
  yellowBlue: pctOf(yb, 0, -1, 1),
});
const cbIn = (v: { cyanRed?: number; magentaGreen?: number; yellowBlue?: number } | undefined) =>
  [(v?.cyanRed ?? 0) / 100, (v?.magentaGreen ?? 0) / 100, (v?.yellowBlue ?? 0) / 100] as const;

const mixRow = (p: AdjustmentParams, r: number, g: number, b: number, c: number, row: 'R' | 'G' | 'B' | 'K') => {
  const k = (n: string) => p[`mix${row}${n}` as keyof AdjustmentParams] as number | undefined;
  return {
    red: Math.round(clamp(k('R') ?? r, -2, 2) * 100),
    green: Math.round(clamp(k('G') ?? g, -2, 2) * 100),
    blue: Math.round(clamp(k('B') ?? b, -2, 2) * 100),
    constant: Math.round(clamp(k('C') ?? c, -2, 2) * 100),
  };
};
const mixIn = (ch: { red: number; green: number; blue: number; constant: number } | undefined, row: string, d: [number, number, number, number]) => ({
  [`mix${row}R`]: (ch?.red ?? d[0] * 100) / 100,
  [`mix${row}G`]: (ch?.green ?? d[1] * 100) / 100,
  [`mix${row}B`]: (ch?.blue ?? d[2] * 100) / 100,
  [`mix${row}C`]: (ch?.constant ?? d[3] * 100) / 100,
});

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const to255 = (v: number | undefined, d = 0) => Math.round(clamp(v ?? d, 0, 1) * 255);
const from255 = (v: number | undefined, d = 0) => clamp((v ?? d * 255) / 255, 0, 1);
const pct = (v: number) => (v > 1 ? v / 100 : v);
export const rgbOut = (c: Rgb) => ({ r: to255(c[0]), g: to255(c[1]), b: to255(c[2]) });

/** A Photoshop colour → sRGB 0..1, or null for a model we can't convert faithfully. */
export function colorFromPsd(c: Color | undefined): Rgb | null {
  if (!c) return null;
  const o = c as Record<string, number>;
  if ('r' in o && 'g' in o && 'b' in o) return [o.r / 255, o.g / 255, o.b / 255];
  if ('fr' in o) return [o.fr, o.fg, o.fb];
  if ('h' in o && 's' in o && 'b' in o) {
    const h = ((o.h % 1) + 1) % 1;
    const s = pct(o.s);
    const v = pct(o.b);
    const f = (n: number) => {
      const k = (n + h * 6) % 6;
      return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
    };
    return [f(5), f(3), f(1)];
  }
  // Lab (D50, L 0..100) converts exactly; CMYK needs the document's profile.
  if ('l' in o && 'a' in o && 'b' in o) return labToSrgb(o.l, o.a, o.b);
  if ('c' in o) return null;
  if ('k' in o) {
    const g = 1 - pct(o.k); // grey is stored as ink
    return [g, g, g];
  }
  return null;
}

const curveOut = (pts: CurvePoint[] | undefined) =>
  pts && pts.length >= 2 ? pts.map((p) => ({ input: to255(p.x), output: to255(p.y) })) : undefined;
const curveIn = (pts: { input: number; output: number }[] | undefined): CurvePoint[] | undefined =>
  pts && pts.length >= 2 ? pts.map((p) => ({ x: from255(p.input), y: from255(p.output) })) : undefined;

/** Our adjustment layer → Photoshop's, or null when the kind has no mapping. */
export function adjustmentToPsd(kind: AdjustmentKind, p: AdjustmentParams): AdjustmentLayer | null {
  switch (kind) {
    case 'invert':
      return { type: 'invert' };
    case 'posterize':
      return { type: 'posterize', levels: Math.round(clamp(p.levels ?? 4, 2, 255)) };
    case 'threshold':
      return { type: 'threshold', level: Math.round(clamp((p.threshold ?? 0.5) * 255, 1, 255)) };
    case 'brightness-contrast': {
      const c = p.contrast ?? 0;
      return {
        type: 'brightness/contrast',
        brightness: Math.round(clamp(p.brightness ?? 0, -1, 1) * 150),
        contrast: Math.round(c >= 0 ? clamp(c, 0, 1) * 100 : clamp(c, -1, 0) * 50),
        useLegacy: false,
      };
    }
    case 'hue-saturation':
      return {
        type: 'hue/saturation',
        master: {
          a: 0, b: 0, c: 0, d: 0,
          hue: Math.round(clamp(p.hue ?? 0, -180, 180)),
          saturation: Math.round(clamp(p.saturation ?? 0, -1, 1) * 100),
          lightness: Math.round(clamp(p.brightness ?? 0, -1, 1) * 100),
        },
      };
    case 'levels':
      return {
        type: 'levels',
        rgb: {
          shadowInput: to255(p.inBlack, 0),
          highlightInput: to255(p.inWhite, 1),
          midtoneInput: Math.round(clamp(p.gamma ?? 1, 0.1, 9.99) * 100) / 100,
          shadowOutput: to255(p.outBlack, 0),
          highlightOutput: to255(p.outWhite, 1),
        },
      };
    case 'curves': {
      const out: AdjustmentLayer = { type: 'curves', rgb: curveOut(p.curve) ?? [{ input: 0, output: 0 }, { input: 255, output: 255 }] };
      const r = curveOut(p.curveR);
      const g = curveOut(p.curveG);
      const b = curveOut(p.curveB);
      if (r) out.red = r;
      if (g) out.green = g;
      if (b) out.blue = b;
      return out;
    }
    case 'color-lookup': {
      // The 3D LUT file itself. A table loaded here (or replaced) has no
      // companion profile: Photoshop's was compiled from the table it came
      // with, and an untouched layer is written from its original record.
      if (!p.lut) return { type: 'color lookup', lookupType: '3dlut' };
      return {
        type: 'color lookup',
        lookupType: '3dlut',
        name: p.lut.name,
        dither: p.lutPsd?.dither ?? true,
        lutFormat: p.lut.format,
        ...(p.lutPsd?.dataOrder ? { dataOrder: p.lutPsd.dataOrder } : {}),
        ...(p.lutPsd?.tableOrder ? { tableOrder: p.lutPsd.tableOrder } : {}),
        lut3DFileData: new TextEncoder().encode(p.lut.text),
        lut3DFileName: p.lut.name,
      };
    }
    case 'cmyk-selective-color': {
      const v = p.scCmyk ?? [];
      const out: AdjustmentLayer = { type: 'selective color', mode: p.scMethod === 'absolute' ? 'absolute' : 'relative' };
      SC_RANGES.forEach((r, i) => {
        const at = (j: number) => pctOf(v[i * 4 + j], 0, -1, 1);
        out[r] = { c: at(0), m: at(1), y: at(2), k: at(3) };
      });
      return out;
    }
    case 'black-white': {
      // Photoshop has no Amount: it is written at full strength (fade it with
      // the layer's opacity, which is exactly the same mix).
      const d = BW_DEFAULT_WEIGHTS;
      return {
        type: 'black & white',
        reds: pctOf(p.bwReds, d.bwReds, -2, 3),
        yellows: pctOf(p.bwYellows, d.bwYellows, -2, 3),
        greens: pctOf(p.bwGreens, d.bwGreens, -2, 3),
        cyans: pctOf(p.bwCyans, d.bwCyans, -2, 3),
        blues: pctOf(p.bwBlues, d.bwBlues, -2, 3),
        magentas: pctOf(p.bwMagentas, d.bwMagentas, -2, 3),
        useTint: !!p.bwTint,
        tintColor: rgbOut(p.bwTintColor ?? [225 / 255, 211 / 255, 179 / 255]),
      };
    }
    case 'color-balance':
      return {
        type: 'color balance',
        shadows: cbOut(p.cbShadowCR, p.cbShadowMG, p.cbShadowYB),
        midtones: cbOut(p.cyanRed, p.magentaGreen, p.yellowBlue),
        highlights: cbOut(p.cbHighCR, p.cbHighMG, p.cbHighYB),
        preserveLuminosity: p.preserveLum !== false,
      };
    case 'exposure':
      return {
        type: 'exposure',
        exposure: clamp(p.exposure ?? 0, -20, 20),
        offset: clamp(p.expOffset ?? 0, -0.5, 0.5),
        gamma: clamp(p.expGamma ?? 1, 0.01, 9.99),
      };
    case 'vibrance':
      return {
        type: 'vibrance',
        vibrance: Math.round(clamp(p.vibrance ?? 0, -1, 1) * 100),
        saturation: Math.round(clamp(p.vibSaturation ?? 0, -1, 1) * 100),
      };
    case 'photo-filter':
      return {
        type: 'photo filter',
        color: rgbOut(p.filterColor ?? [236 / 255, 138 / 255, 0]),
        density: Math.round(clamp(p.filterDensity ?? 0.25, 0, 1) * 100) / 100,
        preserveLuminosity: p.preserveLum !== false,
      };
    case 'channel-mixer':
      return {
        type: 'channel mixer',
        monochrome: !!p.mixMono,
        red: mixRow(p, 1, 0, 0, 0, 'R'),
        green: mixRow(p, 0, 1, 0, 0, 'G'),
        blue: mixRow(p, 0, 0, 1, 0, 'B'),
        gray: mixRow(p, 0.4, 0.4, 0.2, 0, 'K'),
      };
    case 'gradient-map': {
      const stops: GradientStop[] =
        p.gradientStops && p.gradientStops.length >= 2
          ? [...p.gradientStops].sort((a, b) => a.pos - b.pos)
          : [{ pos: 0, color: p.shadow ?? [0, 0, 0] }, { pos: 1, color: p.highlight ?? [1, 1, 1] }];
      return {
        type: 'gradient map',
        name: 'Custom',
        gradientType: 'solid',
        colorStops: stops.map((s) => ({ color: rgbOut(s.color), location: s.pos, midpoint: 0.5 })),
        opacityStops: [{ opacity: 1, location: 0, midpoint: 0.5 }, { opacity: 1, location: 1, midpoint: 0.5 }],
      };
    }
    default:
      return null;
  }
}

/** Photoshop's adjustment layer → ours, or null when it has no mapping. */
export function adjustmentFromPsd(a: AdjustmentLayer): { kind: AdjustmentKind; params: AdjustmentParams } | null {
  switch (a.type) {
    case 'invert':
      return { kind: 'invert', params: {} };
    case 'posterize':
      return { kind: 'posterize', params: { levels: Math.round(clamp(a.levels ?? 4, 2, 32)) } };
    case 'threshold':
      return { kind: 'threshold', params: { threshold: clamp((a.level ?? 128) / 255, 0, 1) } };
    case 'brightness/contrast': {
      const c = a.contrast ?? 0;
      return {
        kind: 'brightness-contrast',
        params: { brightness: clamp((a.brightness ?? 0) / 150, -1, 1), contrast: clamp(c >= 0 ? c / 100 : c / 50, -1, 1) },
      };
    }
    case 'hue/saturation': {
      const m = a.master;
      return {
        kind: 'hue-saturation',
        // Photoshop's Lightness: the new math (v0.241.12).
        params: { hue: m?.hue ?? 0, saturation: (m?.saturation ?? 0) / 100, brightness: (m?.lightness ?? 0) / 100, hsMixLight: true },
      };
    }
    case 'levels': {
      const c = a.rgb;
      if (!c) return { kind: 'levels', params: { inBlack: 0, inWhite: 1, gamma: 1, outBlack: 0, outWhite: 1 } };
      return {
        kind: 'levels',
        params: {
          inBlack: from255(c.shadowInput),
          inWhite: from255(c.highlightInput, 1),
          gamma: c.midtoneInput ?? 1,
          outBlack: from255(c.shadowOutput),
          outWhite: from255(c.highlightOutput, 1),
        },
      };
    }
    case 'curves': {
      const params: AdjustmentParams = { curve: curveIn(a.rgb) ?? [{ x: 0, y: 0 }, { x: 1, y: 1 }], curveMode: 'smooth' };
      const r = curveIn(a.red);
      const g = curveIn(a.green);
      const b = curveIn(a.blue);
      if (r) params.curveR = r;
      if (g) params.curveG = g;
      if (b) params.curveB = b;
      return { kind: 'curves', params };
    }
    case 'color lookup': {
      // Only a 3D LUT file we can read comes in live; an abstract or
      // device-link profile, a .look, or an unreadable table keeps the old
      // behaviour (its record still round-trips untouched).
      if ((a.lookupType ?? '3dlut') !== '3dlut' || !a.lut3DFileData) return null;
      const name = a.lut3DFileName || a.name || 'LUT';
      const format = a.lutFormat === 'cube' || a.lutFormat === '3dl' ? a.lutFormat : lutFormatOf(name);
      if (!format) return null;
      const lut = { format, name, text: new TextDecoder().decode(a.lut3DFileData) };
      if (!parsedLut(lut)) return null;
      const lutPsd = {
        ...(a.dither !== undefined ? { dither: a.dither } : {}),
        ...(a.dataOrder ? { dataOrder: a.dataOrder } : {}),
        ...(a.tableOrder ? { tableOrder: a.tableOrder } : {}),
      };
      return { kind: 'color-lookup', params: { lut, ...(Object.keys(lutPsd).length ? { lutPsd } : {}) } };
    }
    case 'selective color': {
      const scCmyk: number[] = [];
      for (const r of SC_RANGES) {
        const c = a[r];
        scCmyk.push((c?.c ?? 0) / 100, (c?.m ?? 0) / 100, (c?.y ?? 0) / 100, (c?.k ?? 0) / 100);
      }
      return { kind: 'cmyk-selective-color', params: { scCmyk, scMethod: a.mode === 'absolute' ? 'absolute' : 'relative' } };
    }
    case 'black & white': {
      const d = BW_DEFAULT_WEIGHTS;
      const w = (v: number | undefined, def: number) => (v ?? def * 100) / 100;
      return {
        kind: 'black-white',
        params: {
          amount: 1,
          bwReds: w(a.reds, d.bwReds),
          bwYellows: w(a.yellows, d.bwYellows),
          bwGreens: w(a.greens, d.bwGreens),
          bwCyans: w(a.cyans, d.bwCyans),
          bwBlues: w(a.blues, d.bwBlues),
          bwMagentas: w(a.magentas, d.bwMagentas),
          bwTint: !!a.useTint,
          bwTintColor: (a.tintColor && colorFromPsd(a.tintColor)) || [225 / 255, 211 / 255, 179 / 255],
        },
      };
    }
    case 'color balance': {
      const [sCR, sMG, sYB] = cbIn(a.shadows);
      const [mCR, mMG, mYB] = cbIn(a.midtones);
      const [hCR, hMG, hYB] = cbIn(a.highlights);
      return {
        kind: 'color-balance',
        params: {
          cbShadowCR: sCR, cbShadowMG: sMG, cbShadowYB: sYB,
          cyanRed: mCR, magentaGreen: mMG, yellowBlue: mYB,
          cbHighCR: hCR, cbHighMG: hMG, cbHighYB: hYB,
          preserveLum: !!a.preserveLuminosity,
        },
      };
    }
    case 'exposure':
      return {
        kind: 'exposure',
        params: { exposure: a.exposure ?? 0, expOffset: a.offset ?? 0, expGamma: a.gamma || 1 },
      };
    case 'vibrance':
      return { kind: 'vibrance', params: { vibrance: (a.vibrance ?? 0) / 100, vibSaturation: (a.saturation ?? 0) / 100 } };
    case 'photo filter': {
      const c = colorFromPsd(a.color);
      if (!c) return null;
      return {
        kind: 'photo-filter',
        params: { filterColor: c, filterDensity: clamp(a.density ?? 0.25, 0, 1), preserveLum: a.preserveLuminosity !== false },
      };
    }
    case 'channel mixer':
      return {
        kind: 'channel-mixer',
        params: {
          mixMono: !!a.monochrome,
          ...mixIn(a.red, 'R', [1, 0, 0, 0]),
          ...mixIn(a.green, 'G', [0, 1, 0, 0]),
          ...mixIn(a.blue, 'B', [0, 0, 1, 0]),
          ...mixIn(a.gray, 'K', [0.4, 0.4, 0.2, 0]),
        } as AdjustmentParams,
      };
    case 'gradient map': {
      if (a.gradientType !== 'solid' || !a.colorStops || a.colorStops.length < 2) return null;
      const stops: GradientStop[] = [];
      for (const s of a.colorStops) {
        const c = colorFromPsd(s.color);
        if (!c) return null;
        stops.push({ pos: clamp(s.location, 0, 1), color: c });
      }
      return { kind: 'gradient-map', params: { gradientStops: stops.sort((x, y) => x.pos - y.pos) } };
    }
    default:
      return null;
  }
}

// ── Fill layers ──

const CENTRED: readonly GradientShape[] = ['radial', 'angle', 'diamond', 'reflected'];

/** Half the document's extent along a direction at `deg` (Photoshop angle, y-up). */
const halfExtent = (deg: number, doc: Size) => {
  const t = (deg * Math.PI) / 180;
  return (Math.abs(doc.width * Math.cos(t)) + Math.abs(doc.height * Math.sin(t))) / 2;
};

/** Our stops → Photoshop's separate colour and opacity stops (gradient fills
 *  and the Gradient Overlay effect). */
export function stopsToPsd(stops: readonly ResolvedStop[]): { colorStops: ColorStop[]; opacityStops: OpacityStop[] } {
  const sorted = [...stops].sort((a, b) => a.pos - b.pos);
  // Midpoint convention: Photoshop keeps it on the stop RIGHT of the segment.
  const mids = sorted.map((_, i) => (i > 0 ? sorted[i - 1].mid ?? 0.5 : 0.5));
  return {
    colorStops: sorted.map((s, i) => ({ color: rgbOut(s.color), location: s.pos, midpoint: mids[i] })),
    opacityStops: sorted.map((s, i) => ({ opacity: s.opacity, location: s.pos, midpoint: mids[i] })),
  };
}

/**
 * Photoshop's colour + opacity stops → ours, or null when there are no colour
 * stops or a colour can't be converted. The two lists are separate in
 * Photoshop; ours carry both, so they merge at every position either list has,
 * sampling the other list there.
 */
export function stopsFromPsd(
  colorStops: readonly ColorStop[] | undefined,
  opacityStops: readonly OpacityStop[] | undefined,
): ResolvedStop[] | null {
  const cs = [...(colorStops ?? [])].sort((a, b) => a.location - b.location);
  const os = [...(opacityStops ?? [])].sort((a, b) => a.location - b.location);
  if (cs.length === 0) return null;
  const colorList: ResolvedStop[] = [];
  for (let i = 0; i < cs.length; i++) {
    const c = colorFromPsd(cs[i].color);
    if (!c) return null;
    const r: ResolvedStop = { pos: cs[i].location, color: c, opacity: 1 };
    const nextMid = cs[i + 1]?.midpoint;
    if (nextMid !== undefined && Math.abs(nextMid - 0.5) > 1e-6) r.mid = nextMid;
    colorList.push(r);
  }
  const opacityList: ResolvedStop[] = os.map((s, i) => {
    const r: ResolvedStop = { pos: s.location, color: [0, 0, 0], opacity: clamp(s.opacity, 0, 1) };
    const nextMid = os[i + 1]?.midpoint;
    if (nextMid !== undefined && Math.abs(nextMid - 0.5) > 1e-6) r.mid = nextMid;
    return r;
  });
  const positions = [...new Set([...colorList.map((s) => s.pos), ...opacityList.map((s) => s.pos)])].sort((a, b) => a - b);
  return positions.map((pos) => {
    const c = sampleStops(colorList, pos);
    const o = opacityList.length ? sampleStops(opacityList, pos)[3] : 1;
    const stop: ResolvedStop = { pos, color: [c[0], c[1], c[2]], opacity: o };
    const mid = colorList.find((s) => s.pos === pos)?.mid ?? opacityList.find((s) => s.pos === pos)?.mid;
    if (mid !== undefined) stop.mid = mid;
    return stop;
  });
}

/** Our fill layer → Photoshop's vector fill, or null (Pattern: exported as pixels). */
export function fillToPsd(kind: AdjustmentKind, p: AdjustmentParams, doc: Size): VectorContent | null {
  if (kind === 'solid-fill') return { type: 'color', color: rgbOut(p.fillColor ?? [0, 0, 0]) };
  if (kind !== 'gradient-fill') return null;
  const shape = p.gradShape ?? 'linear';
  const ax = (p.gradAX ?? 0.5) * doc.width;
  const ay = (p.gradAY ?? 0) * doc.height;
  const bx = (p.gradBX ?? 0.5) * doc.width;
  const by = (p.gradBY ?? 1) * doc.height;
  const centred = CENTRED.includes(shape);
  const cx = centred ? ax : (ax + bx) / 2;
  const cy = centred ? ay : (ay + by) / 2;
  const len = Math.hypot(bx - ax, by - ay) / (centred ? 1 : 2);
  const angle = (Math.atan2(-(by - ay), bx - ax) * 180) / Math.PI; // y-up, as Photoshop
  const h = halfExtent(angle, doc);
  const { colorStops, opacityStops } = stopsToPsd(p.fillStops ?? []);
  return {
    type: 'solid',
    name: 'Custom',
    colorStops,
    opacityStops,
    style: shape,
    angle,
    scale: h > 0 ? len / h : 1,
    reverse: !!p.gradReverse,
    align: false,
    offset: { x: cx / doc.width - 0.5, y: cy / doc.height - 0.5 },
  };
}

/** Photoshop's vector fill → our fill layer, or null (patterns, noise gradients,
 *  colours we can't convert): the caller then keeps the rendered pixels. */
export function fillFromPsd(v: VectorContent, doc: Size): { kind: AdjustmentKind; params: AdjustmentParams } | null {
  if (v.type === 'color') {
    const c = colorFromPsd(v.color);
    return c ? { kind: 'solid-fill', params: { fillColor: c } } : null;
  }
  if (v.type !== 'solid') return null;
  const shape: GradientShape = (['linear', 'radial', 'angle', 'reflected', 'diamond'] as const).includes(v.style as GradientShape)
    ? (v.style as GradientShape)
    : 'linear';
  const fillStops = stopsFromPsd(v.colorStops, v.opacityStops);
  if (!fillStops) return null;
  const angle = v.angle ?? 90;
  const len = (v.scale ?? 1) * halfExtent(angle, doc);
  const cx = ((v.offset?.x ?? 0) + 0.5) * doc.width;
  const cy = ((v.offset?.y ?? 0) + 0.5) * doc.height;
  const ux = Math.cos((angle * Math.PI) / 180);
  const uy = -Math.sin((angle * Math.PI) / 180); // y-down
  const centred = CENTRED.includes(shape);
  const a = centred ? { x: cx, y: cy } : { x: cx - ux * len, y: cy - uy * len };
  const b = { x: cx + ux * len, y: cy + uy * len };
  return {
    kind: 'gradient-fill',
    params: {
      gradShape: shape,
      fillStops,
      gradReverse: !!v.reverse,
      gradAX: a.x / doc.width,
      gradAY: a.y / doc.height,
      gradBX: b.x / doc.width,
      gradBY: b.y / doc.height,
    },
  };
}
