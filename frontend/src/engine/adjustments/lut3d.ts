/**
 * lut3d — parse the 3D colour lookup tables Photoshop's Color Lookup layer
 * carries (and artists load): `.cube` (Adobe / Resolve) and `.3dl` (Autodesk
 * Lustre). Either becomes one shape: an N×N×N RGB table with **red varying
 * fastest**, i.e. texel (r, g, b) at `r + N·(g + N·b)` — the layout a WebGL
 * 3D texture wants, so the renderer uploads it as is.
 *
 * Returns null for anything we can't apply faithfully (1D LUTs, malformed or
 * truncated tables) — the caller then keeps the layer's old behaviour.
 */

export type LutFormat = 'cube' | '3dl';

export interface Lut3D {
  size: number;
  /** RGB, size³ × 3, red fastest. */
  data: Float32Array;
  /** Input range the table spans (`.cube` DOMAIN_MIN / DOMAIN_MAX). */
  domainMin: [number, number, number];
  domainMax: [number, number, number];
}

/** The largest table we accept (a 256³ table is 200 MB of floats). */
export const LUT_MAX_SIZE = 129;

const numbers = (line: string) => line.trim().split(/\s+/).map(Number);

export function parseCube(text: string): Lut3D | null {
  let size = 0;
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  let data: Float32Array | null = null;
  let n = 0;
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const key = line.split(/\s+/, 1)[0].toUpperCase();
    if (key === 'LUT_1D_SIZE') return null; // a 1D (per-channel) table: not a Color Lookup we can apply as 3D
    if (key === 'LUT_3D_SIZE') {
      size = Number(line.split(/\s+/)[1]);
      if (!Number.isInteger(size) || size < 2 || size > LUT_MAX_SIZE) return null;
      data = new Float32Array(size ** 3 * 3);
      continue;
    }
    if (key === 'DOMAIN_MIN' || key === 'DOMAIN_MAX') {
      const v = numbers(line).slice(1);
      if (v.length !== 3 || v.some((x) => !Number.isFinite(x))) return null;
      if (key === 'DOMAIN_MIN') domainMin = v as [number, number, number];
      else domainMax = v as [number, number, number];
      continue;
    }
    if (/^[A-Z_]/.test(key)) continue; // TITLE, LUT_3D_INPUT_RANGE and other keywords
    if (!data) return null; // table rows before the size
    const v = numbers(line);
    if (v.length !== 3 || v.some((x) => !Number.isFinite(x))) return null;
    if (n >= size ** 3) return null;
    data.set(v, n * 3); // .cube rows run red fastest — already our layout
    n++;
  }
  if (!data || n !== size ** 3) return null;
  if (domainMax.some((x, i) => x <= domainMin[i])) return null;
  return { size, data, domainMin, domainMax };
}

export function parse3dl(text: string): Lut3D | null {
  let outBits = 0;
  let mesh: number[] | null = null;
  const rows: number[][] = [];
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (/^mesh\b/i.test(line)) {
      // "Mesh <input bits> <output bits>"
      const v = numbers(line.slice(4));
      if (v.length >= 2 && Number.isInteger(v[1])) outBits = v[1];
      continue;
    }
    if (/^[a-z]/i.test(line)) continue; // other keywords (LUT8, gamma …)
    const v = numbers(line);
    if (v.some((x) => !Number.isFinite(x))) return null;
    if (!mesh) {
      // The first numeric line is the input mesh: one entry per grid point.
      if (v.length < 2) return null;
      mesh = v;
      continue;
    }
    if (v.length !== 3) return null;
    rows.push(v);
  }
  if (!mesh) return null;
  const size = mesh.length;
  if (size > LUT_MAX_SIZE || rows.length !== size ** 3) return null;
  let max = 0;
  for (const r of rows) for (const x of r) if (x > max) max = x;
  // Output depth: from the Mesh line, else the smallest common depth that
  // holds the largest value (10, 12, 14 or 16 bits).
  if (!outBits) outBits = [10, 12, 14, 16].find((b) => max <= 2 ** b - 1) ?? 16;
  const scale = 1 / (2 ** outBits - 1);
  const data = new Float32Array(size ** 3 * 3);
  // .3dl rows run blue fastest (red slowest): row k is (r, g, b) =
  // (k / N², k / N mod N, k mod N). Re-lay them red fastest.
  for (let k = 0; k < rows.length; k++) {
    const r = Math.floor(k / (size * size));
    const g = Math.floor(k / size) % size;
    const b = k % size;
    const at = (r + size * (g + size * b)) * 3;
    data[at] = rows[k][0] * scale;
    data[at + 1] = rows[k][1] * scale;
    data[at + 2] = rows[k][2] * scale;
  }
  return { size, data, domainMin: [0, 0, 0], domainMax: [1, 1, 1] };
}

export function parseLut(format: LutFormat, text: string): Lut3D | null {
  try {
    return format === 'cube' ? parseCube(text) : parse3dl(text);
  } catch {
    return null;
  }
}

/** The format a file name implies, or null. */
export function lutFormatOf(fileName: string): LutFormat | null {
  const ext = fileName.toLowerCase().split('.').pop();
  return ext === 'cube' ? 'cube' : ext === '3dl' ? '3dl' : null;
}

/** Trilinear lookup on the CPU — the shader's maths, for tests and previews. */
export function sampleLut(lut: Lut3D, rgb: [number, number, number]): [number, number, number] {
  const n = lut.size;
  const p = rgb.map((v, i) => {
    const t = Math.min(1, Math.max(0, (v - lut.domainMin[i]) / (lut.domainMax[i] - lut.domainMin[i])));
    return t * (n - 1);
  });
  const i0 = p.map((x) => Math.min(n - 2, Math.floor(x)));
  const f = p.map((x, i) => x - i0[i]);
  const out: [number, number, number] = [0, 0, 0];
  for (let dz = 0; dz < 2; dz++)
    for (let dy = 0; dy < 2; dy++)
      for (let dx = 0; dx < 2; dx++) {
        const w = (dx ? f[0] : 1 - f[0]) * (dy ? f[1] : 1 - f[1]) * (dz ? f[2] : 1 - f[2]);
        const at = (i0[0] + dx + n * (i0[1] + dy + n * (i0[2] + dz))) * 3;
        for (let c = 0; c < 3; c++) out[c] += w * lut.data[at + c];
      }
  return out;
}
