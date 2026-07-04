import { evalLut, labToPcs, parseCmykProfile, pcsToLab, type CmykProfile } from './icc-cmyk';

/**
 * press-profile — drive the print pipeline through a loaded CMYK ICC profile
 * (colorimetric proofing/separation), replacing the built-in approximate
 * coated-press model when present.
 *
 * The profile's LUTs are evaluated per grid point ONCE into two baked tables:
 *   - separation: sRGB → CMYK   (export; SEP_GRID³ → 4ch)
 *   - proof:      sRGB → sRGB'  (soft-proof round trip RGB→Lab→CMYK→Lab→RGB;
 *                  PROOF_GRID³ → 3ch, uploaded as a 3D texture for the shader)
 *
 * Colour math: sRGB (D65) → XYZ → Bradford → D50 → Lab, matching the ICC PCS.
 */

export const PROOF_GRID = 33;
const SEP_GRID = 33;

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
  const X = fInv(fx) * WHITE[0];
  const Y = fInv(fy) * WHITE[1];
  const Z = fInv(fz) * WHITE[2];
  const lr = MI[0] * X + MI[1] * Y + MI[2] * Z;
  const lg = MI[3] * X + MI[4] * Y + MI[5] * Z;
  const lb = MI[6] * X + MI[7] * Y + MI[8] * Z;
  const cl = (v: number) => Math.min(1, Math.max(0, v));
  return [l2s(cl(lr)), l2s(cl(lg)), l2s(cl(lb))];
}

export interface PressProfile {
  name: string;
  bytes: Uint8Array;
  /** sRGB (0..1 per channel, SEP_GRID³ grid) → CMYK bytes (0..255 × 4). */
  sepLut: Uint8Array;
  /** sRGB → proofed sRGB, PROOF_GRID³ × RGB bytes (3D-texture payload). */
  proofLut: Uint8Array;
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
  const sepLut = new Uint8Array(SEP_GRID ** 3 * 4);
  const proofLut = new Uint8Array(PROOF_GRID ** 3 * 3);
  // ICC CLUT order in OUR baked tables: r varies fastest (matches the 3D
  // texture upload: x = r, y = g, z = b).
  let si = 0;
  for (let bi = 0; bi < SEP_GRID; bi++) {
    for (let gi = 0; gi < SEP_GRID; gi++) {
      for (let ri = 0; ri < SEP_GRID; ri++) {
        const cmyk = rgbToCmykProfile(profile, ri / (SEP_GRID - 1), gi / (SEP_GRID - 1), bi / (SEP_GRID - 1));
        sepLut[si++] = Math.round(cmyk[0] * 255);
        sepLut[si++] = Math.round(cmyk[1] * 255);
        sepLut[si++] = Math.round(cmyk[2] * 255);
        sepLut[si++] = Math.round(cmyk[3] * 255);
      }
    }
  }
  let pi = 0;
  for (let bi = 0; bi < PROOF_GRID; bi++) {
    for (let gi = 0; gi < PROOF_GRID; gi++) {
      for (let ri = 0; ri < PROOF_GRID; ri++) {
        const cmyk = rgbToCmykProfile(profile, ri / (PROOF_GRID - 1), gi / (PROOF_GRID - 1), bi / (PROOF_GRID - 1));
        const [pr, pg, pb] = cmykToRgbProfile(profile, cmyk);
        proofLut[pi++] = Math.round(pr * 255);
        proofLut[pi++] = Math.round(pg * 255);
        proofLut[pi++] = Math.round(pb * 255);
      }
    }
  }
  return { name: profile.description, bytes, sepLut, proofLut };
}

/** Separate an RGBA buffer through the baked profile LUT (trilinear). */
export function rgbaToCmykBytesProfile(p: PressProfile, rgba: Uint8ClampedArray): Uint8Array {
  const n = rgba.length / 4;
  const out = new Uint8Array(n * 4);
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
        acc += w * p.sepLut[idx];
      }
      out[i * 4 + ch] = Math.round(acc);
    }
  }
  return out;
}
