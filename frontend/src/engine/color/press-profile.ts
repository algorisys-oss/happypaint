import { evalLut, labToPcs, parseCmykProfile, pcsToLab, type CmykProfile } from './icc-cmyk';

/**
 * press-profile — the machinery every press model is driven through: a loaded
 * CMYK ICC profile (colorimetric proofing/separation) or, when there is none,
 * the built-in coated-press model in `cmyk.ts`.
 *
 * A press is baked per grid point ONCE into two tables (`bakeProofLuts`):
 *   - separation: sRGB → CMYK   (export; PROOF_GRID³ → 4ch)
 *   - proof:      sRGB → sRGB' + gamut ΔE (soft-proof round trip; PROOF_GRID³
 *                 → 4ch, uploaded as a 3D texture for the shader)
 *
 * Colour math: sRGB (D65) → XYZ → Bradford → D50 → Lab, matching the ICC PCS.
 */

export const PROOF_GRID = 33;
/** Separation grid — same resolution, so one loop bakes both tables. */
const SEP_GRID = PROOF_GRID;

// sRGB D65 → XYZ D50 (Bradford-adapted), row-major.
const M = [
  0.4360747, 0.3850649, 0.1430804,
  0.2225045, 0.7168786, 0.0606169,
  0.0139322, 0.0971045, 0.7141733,
];
// XYZ D50 → sRGB D65 (inverse of the above).
const MI = [
  3.1338561, -1.6168667, -0.4906146,
  -0.9787684, 1.9161415, 0.033454,
  0.0719453, -0.2289914, 1.4052427,
];
const WHITE = [0.9642, 1.0, 0.8249]; // D50

const s2l = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const l2s = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
const fLab = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
const fInv = (t: number) => {
  const t3 = t * t * t;
  return t3 > 216 / 24389 ? t3 : (116 * t - 16) * (27 / 24389);
};

export function srgbToLab(r: number, g: number, b: number): [number, number, number] {
  const lr = s2l(r);
  const lg = s2l(g);
  const lb = s2l(b);
  const X = (M[0] * lr + M[1] * lg + M[2] * lb) / WHITE[0];
  const Y = (M[3] * lr + M[4] * lg + M[5] * lb) / WHITE[1];
  const Z = (M[6] * lr + M[7] * lg + M[8] * lb) / WHITE[2];
  const fx = fLab(X);
  const fy = fLab(Y);
  const fz = fLab(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function labToSrgb(L: number, a: number, b: number): [number, number, number] {
  const fy = (L + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  return xyzD50ToSrgb(fInv(fx) * WHITE[0], fInv(fy) * WHITE[1], fInv(fz) * WHITE[2]);
}

/** D50 XYZ (Y = 1 for white) → sRGB 0..1, clipped to the gamut. */
export function xyzD50ToSrgb(X: number, Y: number, Z: number): [number, number, number] {
  const lr = MI[0] * X + MI[1] * Y + MI[2] * Z;
  const lg = MI[3] * X + MI[4] * Y + MI[5] * Z;
  const lb = MI[6] * X + MI[7] * Y + MI[8] * Z;
  const cl = (v: number) => Math.min(1, Math.max(0, v));
  return [l2s(cl(lr)), l2s(cl(lg)), l2s(cl(lb))];
}

export interface PressProfile {
  name: string;
  /** Raw `.icc` bytes to embed in a CMYK TIFF; null for the built-in model. */
  bytes: Uint8Array | null;
  /** sRGB (0..1 per channel, SEP_GRID³ grid) → CMYK bytes (0..255 × 4). */
  sepLut: Uint8Array;
  /** sRGB → proofed sRGB + gamut error, PROOF_GRID³ × RGBA bytes (3D-texture
   *  payload). RGB is the *absolute* print (paper white included); A is the
   *  media-relative ΔE between the source colour and what the press can
   *  actually print it as, encoded ΔE × `DELTA_E_SCALE` (see `proofDeltaE`). */
  proofLut: Uint8Array;
  /** What the press prints for sRGB white / black, sRGB 0..1. The soft-proof
   *  normalises against these unless paper-white / black-ink simulation is on. */
  white: [number, number, number];
  black: [number, number, number];
}

/** ΔE is stored in a byte: 0..~32 ΔE at 1/8 precision covers every real case. */
export const DELTA_E_SCALE = 8;

/** Media-relative view of an absolute proof: white → display white, black →
 *  display black (the print equivalent of black-point compensation). Mirrors
 *  the compositor's shader so bake-time ΔE and on-screen pixels agree. */
export function normalizeProof(
  rgb: readonly number[],
  white: readonly number[],
  black: readonly number[],
): [number, number, number] {
  const out: number[] = [];
  for (let ch = 0; ch < 3; ch++) {
    const lo = s2l(black[ch]);
    const hi = s2l(white[ch]);
    const v = (s2l(rgb[ch]) - lo) / Math.max(hi - lo, 1e-4);
    out.push(l2s(Math.min(1, Math.max(0, v))));
  }
  return out as [number, number, number];
}

/** ΔE (CIE76, Lab) between a source colour and its media-relative proof —
 *  how far the press has to move a colour, i.e. how out-of-gamut it is. */
function proofDeltaE(src: readonly number[], proofed: readonly number[]): number {
  const a = srgbToLab(src[0], src[1], src[2]);
  const b = srgbToLab(proofed[0], proofed[1], proofed[2]);
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/**
 * Bake a separation + proof LUT pair from any press model: `sep` maps sRGB
 * (0..1) → CMYK coverages, `print` maps those coverages back to the sRGB the
 * press produces. Shared by the ICC path and the built-in model so both feed
 * the compositor and the TIFF export through identical tables.
 */
export function bakeProofLuts(
  sep: (r: number, g: number, b: number) => number[],
  print: (cmyk: number[]) => [number, number, number],
): Pick<PressProfile, 'sepLut' | 'proofLut' | 'white' | 'black'> {
  const sepLut = new Uint8Array(SEP_GRID ** 3 * 4);
  const proofLut = new Uint8Array(PROOF_GRID ** 3 * 4);
  const white = print(sep(1, 1, 1));
  const black = print(sep(0, 0, 0));
  // LUT order in OUR baked tables: r varies fastest (matches the 3D texture
  // upload: x = r, y = g, z = b).
  let si = 0;
  let pi = 0;
  for (let bi = 0; bi < SEP_GRID; bi++) {
    for (let gi = 0; gi < SEP_GRID; gi++) {
      for (let ri = 0; ri < SEP_GRID; ri++) {
        const src = [ri / (SEP_GRID - 1), gi / (SEP_GRID - 1), bi / (SEP_GRID - 1)];
        const cmyk = sep(src[0], src[1], src[2]);
        for (let ch = 0; ch < 4; ch++) sepLut[si++] = Math.round(cmyk[ch] * 255);
        const proofed = print(cmyk);
        for (let ch = 0; ch < 3; ch++) proofLut[pi++] = Math.round(proofed[ch] * 255);
        const dE = proofDeltaE(src, normalizeProof(proofed, white, black));
        proofLut[pi++] = Math.min(255, Math.round(dE * DELTA_E_SCALE));
      }
    }
  }
  return { sepLut, proofLut, white, black };
}

/** sRGB → CMYK through the profile's B2A (single colour; used by tests). */
export function rgbToCmykProfile(profile: CmykProfile, r: number, g: number, b: number): number[] {
  const [L, A, B] = srgbToLab(r, g, b);
  return evalLut(profile.b2a, labToPcs(profile.b2a, L, A, B));
}

/** CMYK → sRGB through the profile's A2B (single colour; used by tests). */
export function cmykToRgbProfile(profile: CmykProfile, cmyk: number[]): [number, number, number] {
  const lab = pcsToLab(profile.a2b, evalLut(profile.a2b, cmyk));
  return labToSrgb(lab[0], lab[1], lab[2]);
}

/** Parse + bake a press profile from `.icc` bytes. Throws on unusable files. */
export function buildPressProfile(bytes: Uint8Array): PressProfile {
  const profile = parseCmykProfile(bytes);
  const baked = bakeProofLuts(
    (r, g, b) => rgbToCmykProfile(profile, r, g, b),
    (cmyk) => cmykToRgbProfile(profile, cmyk),
  );
  return { name: profile.description, bytes, ...baked };
}

/** Run every pixel of `rgba` through a baked GRID³×4 table (trilinear),
 *  writing the 4 interpolated channels to `out`. Shared by separation and
 *  proofing so both read the tables the same way. */
function sampleLut(lut: Uint8Array, rgba: Uint8ClampedArray, out: Uint8Array | Uint8ClampedArray): void {
  const n = rgba.length / 4;
  const g = SEP_GRID;
  const g1 = g - 1;
  for (let i = 0; i < n; i++) {
    const r = (rgba[i * 4] / 255) * g1;
    const gg = (rgba[i * 4 + 1] / 255) * g1;
    const b = (rgba[i * 4 + 2] / 255) * g1;
    const r0 = Math.min(g - 2, Math.floor(r));
    const g0 = Math.min(g - 2, Math.floor(gg));
    const b0 = Math.min(g - 2, Math.floor(b));
    const fr = r - r0;
    const fg = gg - g0;
    const fb = b - b0;
    for (let ch = 0; ch < 4; ch++) {
      let acc = 0;
      for (let c = 0; c < 8; c++) {
        const dr = c & 1;
        const dg = (c >> 1) & 1;
        const db = (c >> 2) & 1;
        const w = (dr ? fr : 1 - fr) * (dg ? fg : 1 - fg) * (db ? fb : 1 - fb);
        if (w === 0) continue;
        const idx = (((b0 + db) * g + (g0 + dg)) * g + (r0 + dr)) * 4 + ch;
        acc += w * lut[idx];
      }
      out[i * 4 + ch] = Math.round(acc);
    }
  }
}

/** Separate an RGBA buffer through the baked profile LUT (trilinear). */
export function separateThroughLut(p: PressProfile, rgba: Uint8ClampedArray): Uint8Array {
  const out = new Uint8Array(rgba.length);
  sampleLut(p.sepLut, rgba, out);
  return out;
}

/**
 * Soft-proof an RGBA buffer in place: each pixel becomes what the press prints
 * for it, media-relative (paper white → display white) — the same view Print
 * preview shows, on the CPU. Alpha is left alone. Used by the export dialog's
 * CMYK TIFF preview.
 */
export function proofThroughLut(p: PressProfile, rgba: Uint8ClampedArray): void {
  const proofed = new Uint8ClampedArray(rgba.length);
  sampleLut(p.proofLut, rgba, proofed);
  for (let i = 0; i < rgba.length; i += 4) {
    const rgb = normalizeProof(
      [proofed[i] / 255, proofed[i + 1] / 255, proofed[i + 2] / 255],
      p.white,
      p.black,
    );
    rgba[i] = Math.round(rgb[0] * 255);
    rgba[i + 1] = Math.round(rgb[1] * 255);
    rgba[i + 2] = Math.round(rgb[2] * 255);
  }
}
