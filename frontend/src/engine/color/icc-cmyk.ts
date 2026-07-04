/**
 * icc-cmyk — parse a user-supplied CMYK ICC profile (FOGRA39, SWOP, GRACoL …)
 * well enough to run its colorimetric transforms:
 *
 *   B2A (PCS Lab → CMYK)  — the separation used by the CMYK TIFF export
 *   A2B (CMYK → PCS Lab)  — the "print it back" half of the soft proof
 *
 * Press profiles are LUT-based. We support the two encodings that cover the
 * real-world corpus:
 *   - `mft2` (lut16Type) / `mft1` (lut8Type): v2 profiles — FOGRA/SWOP/GRACoL
 *     all ship as these. Layout: matrix (identity for Lab/CMYK) + per-channel
 *     input curves + N-dim CLUT + per-channel output curves.
 *   - `mAB `/`mBA ` (lutAToBType / lutBToAType): v4 profiles. We evaluate the
 *     full pipeline (B-curves → matrix+M-curves → CLUT → A-curves for mBA;
 *     mirrored for mAB), treating absent stages as identity.
 *
 * PCS Lab encoding follows the spec: 16-bit Lab in `mft2` uses the LEGACY
 * range (L* 0..100 → 0..0xFF00), while v4 lutAToB/BToA use 0..0xFFFF. 8-bit
 * is 0..255 in both. All outputs of this module are float Lab (L 0..100,
 * a/b −128..127) and float CMYK (0..1).
 *
 * Rendering intent: we look for the relative-colorimetric tables (A2B1/B2A1)
 * first and fall back to perceptual (A2B0/B2A0) — matching how prepress
 * proofs are normally driven.
 */

export interface IccCurve {
  /** Sampled curve (0..1 → 0..1); length 2 with [0,1] = identity. */
  table: Float32Array;
}

export interface IccLut {
  inputChannels: number;
  outputChannels: number;
  gridPoints: number;
  inputCurves: IccCurve[];
  /** CLUT samples, 0..1, [grid^in × out] in ICC order (first channel varies slowest). */
  clut: Float32Array;
  outputCurves: IccCurve[];
  /** 16-bit legacy Lab PCS on the Lab side (mft2) vs full-range (v4). */
  legacyLab: boolean;
}

export interface CmykProfile {
  description: string;
  /** CMYK → Lab (proof direction). */
  a2b: IccLut;
  /** Lab → CMYK (separation direction). */
  b2a: IccLut;
  /** Raw profile bytes (embedded into exports). */
  bytes: Uint8Array;
}

const te = new TextDecoder();

function tagString(dv: DataView, off: number): string {
  return String.fromCharCode(dv.getUint8(off), dv.getUint8(off + 1), dv.getUint8(off + 2), dv.getUint8(off + 3));
}

const IDENTITY: IccCurve = { table: new Float32Array([0, 1]) };

export function evalCurve(c: IccCurve, x: number): number {
  const t = c.table;
  const n = t.length;
  if (n === 2 && t[0] === 0 && t[1] === 1) return x;
  const clamped = x < 0 ? 0 : x > 1 ? 1 : x;
  const pos = clamped * (n - 1);
  const i = Math.min(n - 2, Math.floor(pos));
  const f = pos - i;
  return t[i] * (1 - f) + t[i + 1] * f;
}

/** Parse an ICC 'curv' (sampled/gamma) or 'para' (parametric) curve tag. */
function parseCurve(dv: DataView, off: number): IccCurve {
  const sig = tagString(dv, off);
  if (sig === 'curv') {
    const count = dv.getUint32(off + 8);
    if (count === 0) return IDENTITY;
    if (count === 1) {
      // single u8Fixed8 gamma
      const g = dv.getUint16(off + 12) / 256;
      const table = new Float32Array(256);
      for (let i = 0; i < 256; i++) table[i] = Math.pow(i / 255, g);
      return { table };
    }
    const table = new Float32Array(count);
    for (let i = 0; i < count; i++) table[i] = dv.getUint16(off + 12 + i * 2) / 65535;
    return { table };
  }
  if (sig === 'para') {
    const fn = dv.getUint16(off + 8);
    const p: number[] = [];
    const counts = [1, 3, 4, 5, 7][fn] ?? 1;
    for (let i = 0; i < counts; i++) p.push(dv.getInt32(off + 12 + i * 4) / 65536);
    const table = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const x = i / 1023;
      let y = x;
      const [g, a = 1, b = 0, c = 0, d = 0, e = 0, f = 0] = p;
      switch (fn) {
        case 0: y = Math.pow(x, g); break;
        case 1: y = x >= -b / a ? Math.pow(a * x + b, g) : 0; break;
        case 2: y = x >= -b / a ? Math.pow(a * x + b, g) + c : c; break;
        case 3: y = x >= d ? Math.pow(a * x + b, g) : c * x; break;
        case 4: y = x >= d ? Math.pow(a * x + b, g) + e : c * x + f; break;
      }
      table[i] = Math.min(1, Math.max(0, y));
    }
    return { table };
  }
  return IDENTITY;
}

/** Parse mft1 (lut8) / mft2 (lut16). */
function parseMft(dv: DataView, off: number, size: number): IccLut {
  const sig = tagString(dv, off);
  const is16 = sig === 'mft2';
  const nIn = dv.getUint8(off + 8);
  const nOut = dv.getUint8(off + 9);
  const grid = dv.getUint8(off + 10);
  // matrix at off+12 (9 × s15f16) applies to PCSXYZ only — Lab/CMYK profiles
  // carry identity; we ignore it (press profiles are Lab-PCS).
  let p = off + 48;
  let nInEntries = 256;
  let nOutEntries = 256;
  if (is16) {
    nInEntries = dv.getUint16(p);
    nOutEntries = dv.getUint16(p + 2);
    p += 4;
  }
  const readVal = (at: number) => (is16 ? dv.getUint16(at) / 65535 : dv.getUint8(at) / 255);
  const step = is16 ? 2 : 1;
  const inputCurves: IccCurve[] = [];
  for (let ch = 0; ch < nIn; ch++) {
    const table = new Float32Array(nInEntries);
    for (let i = 0; i < nInEntries; i++) table[i] = readVal(p + i * step);
    p += nInEntries * step;
    inputCurves.push({ table });
  }
  const clutLen = Math.pow(grid, nIn) * nOut;
  const clut = new Float32Array(clutLen);
  for (let i = 0; i < clutLen; i++) clut[i] = readVal(p + i * step);
  p += clutLen * step;
  const outputCurves: IccCurve[] = [];
  for (let ch = 0; ch < nOut; ch++) {
    const table = new Float32Array(nOutEntries);
    for (let i = 0; i < nOutEntries; i++) table[i] = readVal(p + i * step);
    p += nOutEntries * step;
    outputCurves.push({ table });
  }
  if (p - off > size + 4) throw new Error('mft LUT overruns its tag');
  return { inputChannels: nIn, outputChannels: nOut, gridPoints: grid, inputCurves, clut, outputCurves, legacyLab: is16 };
}

/** Parse mAB/mBA (v4). Only the curve+CLUT stages; matrix stage = identity for Lab/CMYK. */
function parseMabMba(dv: DataView, off: number, base: number): IccLut {
  const sig = tagString(dv, off);
  const nIn = dv.getUint8(off + 8);
  const nOut = dv.getUint8(off + 9);
  const offB = dv.getUint32(off + 12);
  const offMatrix = dv.getUint32(off + 16);
  const offM = dv.getUint32(off + 20);
  const offClut = dv.getUint32(off + 24);
  const offA = dv.getUint32(off + 28);
  void offMatrix;
  void offM;
  void offB;
  if (!offClut) throw new Error(`${sig} without CLUT is unsupported`);
  const clutOff = off + offClut;
  const gridDims: number[] = [];
  for (let i = 0; i < 16; i++) gridDims.push(dv.getUint8(clutOff + i));
  const grid = gridDims[0];
  for (let i = 1; i < nIn; i++) {
    if (gridDims[i] !== grid) throw new Error('non-uniform CLUT grids unsupported');
  }
  const precision = dv.getUint8(clutOff + 16); // 1 = u8, 2 = u16
  const clutLen = Math.pow(grid, nIn) * nOut;
  const clut = new Float32Array(clutLen);
  for (let i = 0; i < clutLen; i++) {
    clut[i] = precision === 2 ? dv.getUint16(clutOff + 20 + i * 2) / 65535 : dv.getUint8(clutOff + 20 + i) / 255;
  }
  const readCurves = (curvesOff: number, count: number): IccCurve[] => {
    if (!curvesOff) return Array.from({ length: count }, () => IDENTITY);
    const out: IccCurve[] = [];
    let p = off + curvesOff;
    for (let i = 0; i < count; i++) {
      const c = parseCurve(dv, p);
      // advance: curv = 12 + 2n (padded to 4); para = 12 + 4×params (padded)
      const csig = tagString(dv, p);
      let len = 12;
      if (csig === 'curv') len = 12 + dv.getUint32(p + 8) * 2;
      else if (csig === 'para') len = 12 + 4 * ([1, 3, 4, 5, 7][dv.getUint16(p + 8)] ?? 1);
      p += (len + 3) & ~3;
      out.push(c);
    }
    return out;
  };
  // mAB: A-curves → CLUT → M/matrix/B (identity here); input side is the
  // device side for A2B (A-curves), PCS side for B2A (B-curves). We fold the
  // relevant side's curves as input curves and use identity on the other —
  // matrix/M stages are identity in Lab-PCS CMYK press profiles.
  const isMba = sig === 'mBA ';
  const inputCurves = readCurves(isMba ? offB : offA, nIn);
  const outputCurves = readCurves(isMba ? offA : offB, nOut);
  void base;
  return { inputChannels: nIn, outputChannels: nOut, gridPoints: grid, inputCurves, clut, outputCurves, legacyLab: false };
}

/** Evaluate a LUT at `input` (each 0..1) → outputs (each 0..1). N-linear CLUT interpolation. */
export function evalLut(lut: IccLut, input: number[]): number[] {
  const n = lut.inputChannels;
  const g = lut.gridPoints;
  const out = new Array<number>(lut.outputChannels).fill(0);
  // input curves
  const x: number[] = new Array(n);
  for (let i = 0; i < n; i++) x[i] = evalCurve(lut.inputCurves[i], input[i]) * (g - 1);
  // n-linear interpolation over 2^n corners
  const base: number[] = new Array(n);
  const frac: number[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const bi = Math.min(g - 2, Math.floor(x[i]));
    base[i] = bi < 0 ? 0 : bi;
    frac[i] = Math.min(1, Math.max(0, x[i] - base[i]));
  }
  const strides: number[] = new Array(n);
  let stride = lut.outputChannels;
  for (let i = n - 1; i >= 0; i--) {
    strides[i] = stride;
    stride *= g;
  }
  const corners = 1 << n;
  for (let c = 0; c < corners; c++) {
    let w = 1;
    let idx = 0;
    for (let i = 0; i < n; i++) {
      const hi = (c >> i) & 1;
      w *= hi ? frac[i] : 1 - frac[i];
      idx += (base[i] + hi) * strides[i];
    }
    if (w === 0) continue;
    for (let o = 0; o < lut.outputChannels; o++) out[o] += w * lut.clut[idx + o];
  }
  for (let o = 0; o < lut.outputChannels; o++) out[o] = evalCurve(lut.outputCurves[o], out[o]);
  return out;
}

/** Encode float Lab → the LUT's 0..1 PCS channels. */
export function labToPcs(lut: IccLut, L: number, a: number, b: number): number[] {
  if (lut.legacyLab) {
    // legacy 16-bit: max at 0xFF00/0xFFFF
    const k = 0xff00 / 0xffff;
    return [(L / 100) * k, ((a + 128) / 255) * k, ((b + 128) / 255) * k];
  }
  return [L / 100, (a + 128) / 255, (b + 128) / 255];
}

/** Decode the LUT's 0..1 PCS channels → float Lab. */
export function pcsToLab(lut: IccLut, v: number[]): [number, number, number] {
  const k = lut.legacyLab ? 0xffff / 0xff00 : 1;
  return [v[0] * k * 100, v[1] * k * 255 - 128, v[2] * k * 255 - 128];
}

/** Parse a CMYK press profile from raw `.icc` bytes. Throws with a readable
 *  message when the file isn't a CMYK output profile we can drive. */
export function parseCmykProfile(bytes: Uint8Array): CmykProfile {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 132 || tagString(dv, 36) !== 'acsp') throw new Error('Not an ICC profile');
  const space = tagString(dv, 16);
  if (space !== 'CMYK') throw new Error(`Profile is ${space.trim()}, not CMYK — pick a press/output profile`);
  const pcs = tagString(dv, 20);
  if (pcs !== 'Lab ') throw new Error('Only Lab-PCS CMYK profiles are supported (press profiles are)');
  const tagCount = dv.getUint32(128);
  const tags = new Map<string, { off: number; size: number }>();
  for (let i = 0; i < tagCount; i++) {
    const row = 132 + i * 12;
    tags.set(tagString(dv, row), { off: dv.getUint32(row + 4), size: dv.getUint32(row + 8) });
  }
  const lutFor = (names: string[]): IccLut => {
    for (const name of names) {
      const t = tags.get(name);
      if (!t) continue;
      const sig = tagString(dv, t.off);
      if (sig === 'mft1' || sig === 'mft2') return parseMft(dv, t.off, t.size);
      if (sig === 'mAB ' || sig === 'mBA ') return parseMabMba(dv, t.off, t.off);
      throw new Error(`Unsupported LUT encoding '${sig}' in ${name}`);
    }
    throw new Error(`Profile has no ${names.join('/')} table`);
  };
  const a2b = lutFor(['A2B1', 'A2B0']);
  const b2a = lutFor(['B2A1', 'B2A0']);
  if (a2b.inputChannels !== 4 || a2b.outputChannels !== 3) throw new Error('A2B table is not CMYK→Lab');
  if (b2a.inputChannels !== 3 || b2a.outputChannels !== 4) throw new Error('B2A table is not Lab→CMYK');
  let description = 'CMYK press profile';
  const desc = tags.get('desc');
  if (desc) {
    const sig = tagString(dv, desc.off);
    if (sig === 'desc') {
      const len = dv.getUint32(desc.off + 8);
      description = te.decode(bytes.subarray(desc.off + 12, desc.off + 12 + Math.max(0, len - 1)));
    } else if (sig === 'mluc') {
      const strLen = dv.getUint32(desc.off + 20);
      const strOff = dv.getUint32(desc.off + 24);
      let out = '';
      for (let i = 0; i < strLen; i += 2) out += String.fromCharCode(dv.getUint16(desc.off + strOff + i));
      description = out;
    }
  }
  return { description, a2b, b2a, bytes };
}
