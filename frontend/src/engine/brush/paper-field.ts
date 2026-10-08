/**
 * paper-field — procedural paper height fields in physical units (v0.197.0,
 * docs/procedural-papers-spec.md).
 *
 * Ported from the Watercolor Playground's `paperFieldFS` (MIT, (c) 2026 Maksim
 * Surguy, https://github.com/msurguy/watercolor-playground — notice in
 * THIRD_PARTY_NOTICES.md). Ten recipes: cold press, hot press, rough, khadi,
 * washi, laid, canvas, toned (Mi-Teintes honeycomb), kraft, student.
 *
 * Two changes from the original, both so the result is a SEAMLESS tile (the
 * paper is sampled with REPEAT by the compositor, the brush tooth and the wet
 * sim):
 *  - Every lattice wraps its integer cell coordinates on the tile period, and
 *    each feature size is rounded so a whole number of cells fits the tile
 *    (`period`). A few percent off the original sizes, never a seam.
 *  - fBm octaves double exactly and are shifted by a fractional offset instead
 *    of rotated (a rotated lattice can't tile).
 *
 * Units: 1 unit ≈ 0.18 mm (the original's "texel of a 1100-texel-tall sheet").
 * The tile is TILE_UNITS² with one texel per unit; the engine scales it to doc
 * px through the document DPI. CPU + integer hashing, so a tile is identical on
 * every device (replay-safe) and testable. Hashes come from per-salt lattice
 * tables, so the per-texel cost is table reads, not hashing.
 */

/** Tile side in units: a whole number of Laid's 5.6-unit lines and 140-unit chains. */
export const TILE_UNITS = 560;
/** Physical size of one unit (mm). */
export const PAPER_UNIT_MM = 0.18;

export type PaperKind =
  | 'cold' | 'hot' | 'rough' | 'khadi' | 'washi'
  | 'laid' | 'canvas' | 'toned' | 'kraft' | 'student';

// ── Hashing ──────────────────────────────────────────────────────────────

/** PCG-style integer hash (the original's `pcg`), uint32 in, uint32 out. */
function pcg(v: number): number {
  const s = (Math.imul(v >>> 0, 747796405) + 2891336453) >>> 0;
  const w = Math.imul(((s >>> ((s >>> 28) + 4)) ^ s) >>> 0, 277803737) >>> 0;
  return ((w >>> 22) ^ w) >>> 0;
}

/** hash(cell, salt) in [0, 1) — the original's `hash` with seed 0. */
function hash(ix: number, iy: number, salt: number): number {
  return pcg((ix + pcg((iy + pcg(salt)) >>> 0)) >>> 0) / 4294967296;
}

const mod = (a: number, n: number) => ((a % n) + n) % n;
const smooth = (t: number) => t * t * (3 - 2 * t);
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** Whole cells of size ~`cell` units that fit the tile (≥ 1). */
export function period(cell: number, tile = TILE_UNITS): number {
  return Math.max(1, Math.round(tile / cell));
}

/**
 * One generation run: lattice tables are memoised per (nx, ny, salt) for the
 * run only, so memory is freed with the tile.
 */
class Field {
  private tables = new Map<number, Float32Array>();
  constructor(readonly T: number) {}

  /** Hash values of an nx × ny wrapped lattice. */
  lattice(nx: number, ny: number, salt: number): Float32Array {
    // numeric key (exact in a double): this runs per texel, a string key
    // tripled the generation time
    const key = (salt * 8192 + nx) * 8192 + ny;
    let t = this.tables.get(key);
    if (!t) {
      t = new Float32Array(nx * ny);
      for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) t[y * nx + x] = hash(x, y, salt);
      this.tables.set(key, t);
    }
    return t;
  }

  /** Value noise on lattice coords (u, v) with integer periods (nx, ny). */
  vnoiseL(u: number, v: number, nx: number, ny: number, salt: number): number {
    return this.vnoiseT(this.lattice(nx, ny, salt), u, v, nx, ny);
  }

  /** Value noise over a given lattice table. */
  private vnoiseT(t: Float32Array, u: number, v: number, nx: number, ny: number): number {
    const i = Math.floor(u);
    const j = Math.floor(v);
    const fx = smooth(u - i);
    const fy = smooth(v - j);
    const x0 = mod(i, nx);
    const x1 = x0 + 1 === nx ? 0 : x0 + 1;
    const jy = mod(j, ny);
    const y0 = jy * nx;
    const y1 = (jy + 1 === ny ? 0 : jy + 1) * nx;
    const a = t[y0 + x0] + (t[y0 + x1] - t[y0 + x0]) * fx;
    const b = t[y1 + x0] + (t[y1 + x1] - t[y1 + x0]) * fx;
    return a + (b - a) * fy;
  }

  /** Value noise in units with a cell of ~`cx` × `cy` units. */
  vnoise(x: number, y: number, cx: number, cy: number, salt: number): number {
    const nx = period(cx, this.T);
    const ny = period(cy, this.T);
    return this.vnoiseL((x * nx) / this.T, (y * ny) / this.T, nx, ny, salt);
  }

  /** fBm, normalised 0..1; first octave cell `cx` × `cy` units, then halving. */
  fbm(x: number, y: number, cx: number, cy: number, oct: number, salt: number): number {
    const o = this.octaves(cx, cy, oct, salt);
    let v = 0;
    for (let k = 0; k < oct; k++) {
      const nx = o.nx[k];
      const ny = o.ny[k];
      // Fractional per-octave shift (lattice units) stands in for the
      // original's rotation: it decorrelates octaves and keeps the period.
      const off = 17.1 * k;
      v += o.amp[k] * this.vnoiseT(o.tables[k], (x * nx) / this.T + off, (y * ny) / this.T + off * 0.61, nx, ny);
    }
    return v;
  }

  private octaveSets = new Map<number, { nx: number[]; ny: number[]; amp: number[]; tables: Float32Array[] }>();

  /** An fBm's per-octave periods, normalised amplitudes and tables (cached). */
  private octaves(cx: number, cy: number, oct: number, salt: number) {
    const key = ((salt * 4096 + Math.round(cx * 16)) * 4096 + Math.round(cy * 16)) * 8 + oct;
    let o = this.octaveSets.get(key);
    if (o) return o;
    o = { nx: [], ny: [], amp: [], tables: [] };
    let nx = period(cx, this.T);
    let ny = period(cy, this.T);
    let a = 0.5;
    let sum = 0;
    for (let k = 0; k < oct; k++) {
      o.nx.push(nx);
      o.ny.push(ny);
      o.amp.push(a);
      o.tables.push(this.lattice(nx, ny, salt + k * 13));
      sum += a;
      a *= 0.5;
      nx *= 2;
      ny *= 2;
    }
    for (let k = 0; k < oct; k++) o.amp[k] /= sum;
    this.octaveSets.set(key, o);
    return o;
  }

  /** p + (fbm − 0.5)·amount on each axis (domain warp), frequency in 1/units. */
  warp(x: number, y: number, freq: number, amount: number, salt: number): [number, number] {
    const c = 1 / freq;
    return [
      x + (this.fbm(x, y, c, c, 3, salt) - 0.5) * amount,
      y + (this.fbm(x, y, c, c, 3, salt + 50) - 0.5) * amount,
    ];
  }

  /** Nearest / second-nearest distance (cell units) to a jittered point lattice. */
  cells(x: number, y: number, cell: number, jitter: number, salt: number): [number, number] {
    const n = period(cell, this.T);
    const hx = this.lattice(n, n, salt);
    const hy = this.lattice(n, n, salt + 1);
    const u = (x * n) / this.T;
    const v = (y * n) / this.T;
    const i = Math.floor(u);
    const j = Math.floor(v);
    const fx = u - i;
    const fy = v - j;
    let d1 = 9;
    let d2 = 9;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const k = mod(j + oy, n) * n + mod(i + ox, n);
        const dx = ox + 0.5 + (hx[k] - 0.5) * jitter - fx;
        const dy = oy + 0.5 + (hy[k] - 0.5) * jitter - fy;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < d1) {
          d2 = d1;
          d1 = d;
        } else if (d < d2) d2 = d;
      }
    }
    return [d1, d2];
  }

  /** Rounded hills of random size and height on a jittered grid (~0..1). */
  blobs(x: number, y: number, cell: number, salt: number): number {
    const n = period(cell, this.T);
    const rx = this.lattice(n, n, salt);
    const ry = this.lattice(n, n, salt + 1);
    const rz = this.lattice(n, n, salt + 2);
    const rw = this.lattice(n, n, salt + 3);
    const u = (x * n) / this.T;
    const v = (y * n) / this.T;
    const i = Math.floor(u);
    const j = Math.floor(v);
    const fx = u - i;
    const fy = v - j;
    let h = 0;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const k = mod(j + oy, n) * n + mod(i + ox, n);
        const dx = ox + rx[k] - fx;
        const dy = oy + ry[k] - fy;
        const rad = 0.35 + 0.4 * rz[k];
        h += (0.5 + 0.5 * rw[k]) * Math.exp(-(dx * dx + dy * dy) / (rad * rad));
      }
    }
    return h * 0.75;
  }

  /**
   * Thin strands on a grid of ~`cell` units, up to `len` cells long and
   * `width` units wide; coverage of the nearest. `along` lines them up with x
   * (machine direction); `density` is the share of slots holding one.
   */
  fibres(
    x: number, y: number, cell: number, len: number, width: number,
    density: number, along: number, salt: number,
  ): number {
    const g = this.fibreGrid(cell, len, density, along, salt);
    const { n, c, ax, ay, bx, by, shade } = g;
    const u = x / c;
    const v = y / c;
    const i = Math.floor(u);
    const j = Math.floor(v);
    const reach = width * 0.5 + 0.9;
    let cov = 0;
    for (let oy = -2; oy <= 2; oy++) {
      const row = mod(j + oy, n) * n;
      for (let ox = -2; ox <= 2; ox++) {
        const q = (row + mod(i + ox, n)) * 2;
        for (let k = q; k < q + 2; k++) {
          const w0 = shade[k];
          if (w0 === 0) continue; // empty slot
          // segment endpoints are stored relative to their own cell
          const sx = ax[k] + i + ox;
          const sy = ay[k] + j + oy;
          const pax = u - sx;
          const pay = v - sy;
          const bb = bx[k] * bx[k] + by[k] * by[k];
          const t = bb > 0 ? Math.min(1, Math.max(0, (pax * bx[k] + pay * by[k]) / bb)) : 0;
          const ex = pax - bx[k] * t;
          const ey = pay - by[k] * t;
          const dist = Math.sqrt(ex * ex + ey * ey) * c;
          if (dist > reach) continue;
          const w = (1 - smoothstep(width * 0.5, reach, dist)) * w0;
          if (w > cov) cov = w;
        }
      }
    }
    return cov;
  }

  private fibreGrids = new Map<number, {
    n: number; c: number;
    ax: Float32Array; ay: Float32Array; bx: Float32Array; by: Float32Array; shade: Float32Array;
  }>();

  /** Per-cell strand geometry (two slots per cell), built once per run. */
  private fibreGrid(cell: number, len: number, density: number, along: number, salt: number) {
    const key = salt * 1e6 + cell * 1e3 + len * 10 + density;
    let g = this.fibreGrids.get(key);
    if (g) return g;
    const n = period(cell, this.T);
    const m = n * n * 2;
    g = {
      n, c: this.T / n,
      ax: new Float32Array(m), ay: new Float32Array(m),
      bx: new Float32Array(m), by: new Float32Array(m), shade: new Float32Array(m),
    };
    for (let k = 0; k < 2; k++) {
      const s = salt + k * 31;
      const hx = this.lattice(n, n, s);
      const hy = this.lattice(n, n, s + 1);
      const hz = this.lattice(n, n, s + 2);
      const hw = this.lattice(n, n, s + 3);
      const hl = this.lattice(n, n, s + 4);
      const hs = this.lattice(n, n, s + 5);
      for (let q = 0; q < n * n; q++) {
        const o = q * 2 + k;
        if (hw[q] >= density) continue; // shade stays 0 = empty
        const a = (hz[q] - 0.5) * Math.PI * (1 - along);
        const l = len * (0.35 + 0.65 * hl[q]) * 0.5;
        const dx = Math.cos(a) * l;
        const dy = Math.sin(a) * l;
        g.ax[o] = hx[q] - dx;
        g.ay[o] = hy[q] - dy;
        g.bx[o] = 2 * dx;
        g.by[o] = 2 * dy;
        g.shade[o] = 0.55 + 0.45 * hs[q];
      }
    }
    this.fibreGrids.set(key, g);
    return g;
  }

  /** Small round specks; `density` of the slots hold one. */
  specks(x: number, y: number, cell: number, radius: number, density: number, salt: number): number {
    const n = period(cell, this.T);
    const c = this.T / n;
    const hx = this.lattice(n, n, salt);
    const hy = this.lattice(n, n, salt + 1);
    const hd = this.lattice(n, n, salt + 2);
    const hr = this.lattice(n, n, salt + 3);
    const u = x / c;
    const v = y / c;
    const i = Math.floor(u);
    const j = Math.floor(v);
    const fx = u - i;
    const fy = v - j;
    let cov = 0;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const q = mod(j + oy, n) * n + mod(i + ox, n);
        if (hd[q] >= density) continue;
        const r = radius * (0.4 + 0.6 * hr[q]);
        const dx = ox + hx[q] - fx;
        const dy = oy + hy[q] - fy;
        const d = Math.sqrt(dx * dx + dy * dy) * c;
        cov = Math.max(cov, 1 - smoothstep(r * 0.6, r + 0.6, d));
      }
    }
    return cov;
  }
}

/** Distance to the nearest centre of a hexagonal lattice with spacing 1. */
function hexDist(px: number, py: number): number {
  const sx = 1;
  const sy = 1.7320508;
  const ax = mod(px, sx) - sx * 0.5;
  const ay = mod(py, sy) - sy * 0.5;
  const bx = mod(px - sx * 0.5, sx) - sx * 0.5;
  const by = mod(py - sy * 0.5, sy) - sy * 0.5;
  return Math.min(Math.hypot(ax, ay), Math.hypot(bx, by));
}

type Recipe = (f: Field, x: number, y: number) => number;

// Recipes return the height 0..1 (mean ~0.5; high = ridge). Feature sizes
// are the original's, in units (its `fbm(p * 0.09)` is a cell of 1/0.09).
const RECIPES: Record<PaperKind, Recipe> = {
  // Cold press: rounded, irregular bumps of mixed size (~0.5-2 mm) over a fine felt.
  cold: (f, x, y) => {
    const [qx, qy] = f.warp(x, y, 0.02, 10, 100);
    const hills = f.blobs(qx, qy, 11, 110) * 0.6 + f.blobs(qx, qy, 5.5, 115) * 0.4;
    const h = hills * 0.5 + f.fbm(qx, qy, 1 / 0.09, 1 / 0.09, 5, 120) * 0.38 + f.vnoise(x, y, 2, 2, 130) * 0.12;
    return 0.5 + (h - 0.5) * 1.3;
  },
  // Hot press: pressed nearly flat; only a faint felt and the fibres show.
  hot: (f, x, y) => {
    const h = f.fbm(x, y, 1 / 0.06, 1 / 0.06, 4, 200) * 0.6 + f.vnoise(x, y, 2.5, 2.5, 210) * 0.25
      + f.fibres(x, y, 16, 2.5, 0.8, 0.3, 0, 220) * 0.05;
    return 0.5 + (h - 0.4) * 0.45;
  },
  // Rough: big knobbly hills (~2-4 mm) with deep valleys between them.
  rough: (f, x, y) => {
    const [qx, qy] = f.warp(x, y, 0.01, 40, 300);
    const big = smoothstep(0.3, 0.7, f.fbm(x, y, 1 / 0.006, 1 / 0.006, 3, 305));
    const hills = f.blobs(qx, qy, 26, 310) * (0.35 + 0.4 * big) + f.blobs(qx, qy, 12, 315) * (0.45 - 0.25 * big);
    const h = hills * 0.65 + f.fbm(qx, qy, 1 / 0.06, 1 / 0.06, 5, 320) * 0.25 + f.vnoise(x, y, 1 / 0.45, 1 / 0.45, 325) * 0.1;
    return 0.5 + (h - 0.52) * 1.5;
  },
  // Khadi: handmade, lumpy at every scale, with raised fibres.
  khadi: (f, x, y) => {
    const [qx, qy] = f.warp(x, y, 0.008, 60, 400);
    const lumps = f.fbm(qx, qy, 1 / 0.035, 1 / 0.035, 5, 410);
    const knobs = 1 - smoothstep(0, 0.9, f.cells(qx, qy, 13, 1, 420)[0]);
    const [wx, wy] = f.warp(x, y, 0.05, 8, 430);
    const fib = f.fibres(wx, wy, 9, 3, 1.1, 0.6, 0, 440);
    const h = lumps * 0.5 + knobs * 0.3 + f.fbm(x, y, 5, 5, 3, 450) * 0.16 + fib * 0.03;
    return 0.5 + (h - 0.5) * 1.6;
  },
  // Washi: smooth and cloudy, a web of long kozo fibres lying on top.
  washi: (f, x, y) => {
    const [qx, qy] = f.warp(x, y, 0.025, 28, 500);
    const longF = f.fibres(qx, qy, 42, 3.4, 1.3, 0.4, 0, 510) * (0.6 + 0.4 * f.vnoise(x, y, 20, 20, 512));
    const [wx, wy] = f.warp(x, y, 0.05, 10, 515);
    const fineF = f.fibres(wx, wy, 14, 3, 0.6, 0.45, 0, 520);
    const h = f.fbm(x, y, 20, 20, 4, 530) * 0.8 + longF * 0.08 + fineF * 0.03;
    return 0.5 + (h - 0.42) * 0.7;
  },
  // Laid: close laid lines (~1 mm) crossed by chain lines (~25 mm), over a soft felt.
  laid: (f, x, y) => {
    const wob = (f.fbm(x, y, 250, 50, 3, 600) - 0.5) * 6;
    const lineP = f.T / period(5.6, f.T);
    const lines = Math.pow(0.5 + 0.5 * Math.cos((2 * Math.PI * (y + wob)) / lineP), 2);
    const cx = x + (f.fbm(x, y, 50, 250, 3, 610) - 0.5) * 8;
    const chainP = f.T / period(140, f.T);
    const dc = Math.abs(mod(cx / chainP, 1) - 0.5) * chainP; // distance to the nearest chain line
    const chain = 1 - smoothstep(1, 3.5, dc);
    const h = lines * 0.1 + chain * 0.05 + f.fbm(x, y, 12.5, 12.5, 4, 620) * 0.6;
    return 0.5 + (h - 0.36) * 1.1;
  },
  // Canvas: a plain weave of slightly uneven threads under a coat of gesso.
  canvas: (f, x, y) => {
    const n = period(8, f.T); // threads per tile (70)
    const T = f.T / n;
    const px = x + (f.vnoise(x, y, 50, 50, 700) - 0.5) * T * 1.2;
    const py = y + (f.vnoise(x, y, 50, 50, 701) - 0.5) * T * 1.2;
    const cx = px / T;
    const cy = py / T;
    const ix = mod(Math.floor(cx), n);
    const iy = mod(Math.floor(cy), n);
    const fx = cx - Math.floor(cx);
    const fy = cy - Math.floor(cy);
    // thread wobble along its length: the original's c * 0.35 rounded to a
    // whole number of cells per tile
    const k = Math.max(1, Math.round(n * 0.35));
    const tx = 0.8 + 0.2 * f.lattice(n, 1, 702)[ix]
      + 0.3 * (f.vnoiseL(ix * 5, (cy * k) / n, n * 5, k, 703) - 0.5);
    const ty = 0.8 + 0.2 * f.lattice(1, n, 704)[iy]
      + 0.3 * (f.vnoiseL((cx * k) / n, iy * 5, k, n * 5, 705) - 0.5);
    // where a thread crosses over it shows as a rice-grain bump; over and under
    // alternate, so the grains make a checkerboard
    const warpUp = (ix + iy) % 2 === 1;
    const dx = (fx - 0.5) * (warpUp ? 2.3 : 1.15);
    const dy = (fy - 0.5) * (warpUp ? 1.15 : 2.3);
    const grain = Math.max(0, 1 - (dx * dx + dy * dy)) * (warpUp ? tx : ty);
    const h = Math.sqrt(grain) * 0.75 + f.fbm(px, py, 1 / 0.15, 1 / 0.15, 3, 706) * 0.25;
    return 0.5 + (h - 0.55) * 1.1;
  },
  // Toned (Mi-Teintes honeycomb): a regular mesh of shallow pits ~1.5 mm across.
  toned: (f, x, y) => {
    const [qx, qy] = f.warp(x, y, 0.05, 7, 800);
    // hex spacing 9 units, stretched a hair per axis so whole rows/columns tile
    const sx = f.T / period(9, f.T);
    const sy = f.T / (period(9 * 1.7320508, f.T) * 1.7320508);
    const d = hexDist(qx / sx, qy / sy) * (0.8 + 0.4 * f.vnoise(qx, qy, 4.5, 4.5, 805));
    const rims = smoothstep(0.1, 0.55, d);
    const h = rims * 0.28 + f.fbm(x, y, 1 / 0.09, 1 / 0.09, 4, 810) * 0.6 + f.fibres(x, y, 12, 2, 0.9, 0.35, 0, 820) * 0.04;
    return 0.5 + (h - 0.42) * 1.2;
  },
  // Kraft: smooth, streaky along the machine direction.
  kraft: (f, x, y) => {
    const h = f.fbm(x, y, 1 / 0.07, 1 / 0.07, 4, 900) * 0.6 + f.vnoise(x, y, 1 / 0.35, 1 / 0.35, 910) * 0.32
      + f.fibres(x, y, 10, 2.5, 0.9, 0.6, 0.7, 920) * 0.04;
    return 0.5 + (h - 0.45) * 0.7;
  },
  // Student (cellulose): felt-pressed small bumps all of one size, evenly spread.
  student: (f, x, y) => {
    const [qx, qy] = f.warp(x, y, 0.03, 3, 995);
    const bumps = 1 - smoothstep(0, 0.7, f.cells(qx, qy, 7, 0.7, 1000)[0]);
    const h = bumps * 0.6 + f.fbm(x, y, 1 / 0.12, 1 / 0.12, 3, 1010) * 0.4;
    return 0.5 + (h - 0.48) * 1.1;
  },
};

export const PAPER_KINDS = Object.keys(RECIPES) as PaperKind[];

/**
 * The sheet's LOOK beside its height (v0.198.2): `out[0]` = mottle 0..1 (0.5
 * neutral; cloudy fibre formation, felt marks), `out[1]` = fleck 0..1 (0.5
 * none; below = dark speck or inclusion, above = light fibre). The original's
 * paperFieldFS y/z channels. Kept apart from RECIPES so the height tiles —
 * and everything v0.197.0 papers already do — stay byte-identical.
 */
type Look = (f: Field, x: number, y: number, out: Float64Array) => void;

const LOOKS: Record<PaperKind, Look> = {
  cold: (f, x, y, o) => { o[0] = f.fbm(x, y, 1 / 0.012, 1 / 0.012, 4, 140); o[1] = 0.5; },
  hot: (f, x, y, o) => { o[0] = f.fbm(x, y, 100, 100, 4, 230); o[1] = 0.5; },
  rough: (f, x, y, o) => { o[0] = f.fbm(x, y, 100, 100, 4, 330); o[1] = 0.5; },
  khadi: (f, x, y, o) => {
    const [wx, wy] = f.warp(x, y, 0.05, 8, 430);
    const fib = f.fibres(wx, wy, 9, 3, 1.1, 0.6, 0, 440);
    const [vx, vy] = f.warp(x, y, 0.06, 10, 465);
    const dark = Math.max(f.specks(x, y, 60, 2, 0.3, 460), f.fibres(vx, vy, 110, 0.4, 0.9, 0.3, 0, 470) * 0.6);
    o[0] = f.fbm(x, y, 1 / 0.006, 1 / 0.006, 4, 480) * 0.7 + fib * 0.25;
    o[1] = 0.5 - dark * 0.35 + fib * 0.06;
  },
  washi: (f, x, y, o) => {
    const [qx, qy] = f.warp(x, y, 0.025, 28, 500);
    const longF = f.fibres(qx, qy, 42, 3.4, 1.3, 0.4, 0, 510) * (0.6 + 0.4 * f.vnoise(x, y, 20, 20, 512));
    const [wx, wy] = f.warp(x, y, 0.05, 10, 515);
    const fineF = f.fibres(wx, wy, 14, 3, 0.6, 0.45, 0, 520);
    const cloud = f.fbm(x, y, 200, 200, 5, 540);
    const bark = f.specks(x, y, 70, 1.6, 0.18, 550);
    o[0] = cloud * 0.85 + longF * 0.15;
    o[1] = 0.5 + longF * 0.16 + fineF * 0.05 - bark * 0.4;
  },
  laid: (f, x, y, o) => {
    const wob = (f.fbm(x, y, 250, 50, 3, 600) - 0.5) * 6;
    const lineP = f.T / period(5.6, f.T);
    const lines = Math.pow(0.5 + 0.5 * Math.cos((2 * Math.PI * (y + wob)) / lineP), 2);
    const cx = x + (f.fbm(x, y, 50, 250, 3, 610) - 0.5) * 8;
    const chainP = f.T / period(140, f.T);
    const dc = Math.abs(mod(cx / chainP, 1) - 0.5) * chainP;
    // the sheet runs a touch thicker beside each chain line, and the laid
    // lines read faintly in the tone
    o[0] = 0.5 - 0.12 * Math.exp(-dc / 12) - 0.06 * lines + (f.fbm(x, y, 100, 100, 3, 630) - 0.5) * 0.6;
    o[1] = 0.5;
  },
  canvas: (f, x, y, o) => { o[0] = f.fbm(x, y, 100, 100, 3, 707); o[1] = 0.5; },
  toned: (f, x, y, o) => {
    o[0] = f.fbm(x, y, 1 / 0.012, 1 / 0.012, 4, 830);
    o[1] = 0.5 - f.specks(x, y, 60, 1.2, 0.2, 840) * 0.3;
  },
  kraft: (f, x, y, o) => {
    const streak = f.fbm(x, y, 250, 1 / 0.03, 5, 930);
    const [ax, ay] = f.warp(x, y, 0.08, 10, 935);
    const dark = Math.max(f.fibres(ax, ay, 60, 0.35, 0.7, 0.2, 0.6, 940) * 0.6, f.specks(x, y, 40, 1.3, 0.35, 950));
    const [bx, by] = f.warp(x, y, 0.08, 10, 955);
    const light = f.fibres(bx, by, 70, 0.4, 1.0, 0.25, 0.5, 960);
    o[0] = streak * 0.8 + f.fbm(x, y, 100, 100, 3, 970) * 0.2;
    o[1] = 0.5 - dark * 0.28 + light * 0.12;
  },
  student: (f, x, y, o) => { o[0] = f.fbm(x, y, 1 / 0.015, 1 / 0.015, 3, 1020); o[1] = 0.5; },
};

/** Look samples (mottle, fleck interleaved) over a window of the tile. */
export function paperLooks(
  kind: PaperKind, x0 = 0, y0 = 0, w = TILE_UNITS, h = TILE_UNITS, tile = TILE_UNITS,
): Float32Array {
  const f = new Field(tile);
  const look = LOOKS[kind];
  const o = new Float64Array(2);
  const out = new Float32Array(w * h * 2);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      look(f, x0 + x + 0.5, y0 + y + 0.5, o);
      const i = (y * w + x) * 2;
      out[i] = Math.min(1, Math.max(0, o[0]));
      out[i + 1] = Math.min(1, Math.max(0, o[1]));
    }
  }
  return out;
}

/** The whole seamless look tile as RG8 bytes (mottle, fleck). */
export function paperLookTile(kind: PaperKind, tile = TILE_UNITS): { size: number; data: Uint8Array } {
  const v = paperLooks(kind, 0, 0, tile, tile, tile);
  const data = new Uint8Array(v.length);
  for (let i = 0; i < v.length; i++) data[i] = Math.round(v[i] * 255);
  return { size: tile, data };
}

/**
 * Height samples of a paper over a `w` × `h` window of the tile starting at
 * (x0, y0) units, one sample per unit (wraps). Float 0..1.
 */
export function paperHeights(
  kind: PaperKind, x0 = 0, y0 = 0, w = TILE_UNITS, h = TILE_UNITS, tile = TILE_UNITS,
): Float32Array {
  const f = new Field(tile);
  const recipe = RECIPES[kind];
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // sample at texel centres, like the original's vUv
      const v = recipe(f, x0 + x + 0.5, y0 + y + 0.5);
      out[y * w + x] = v < 0 ? 0 : v > 1 ? 1 : v;
    }
  }
  return out;
}

/** The whole seamless tile as R8 bytes (what the grain cache uploads). */
export function paperTile(kind: PaperKind, tile = TILE_UNITS): { size: number; data: Uint8Array } {
  const hts = paperHeights(kind, 0, 0, tile, tile, tile);
  const data = new Uint8Array(hts.length);
  for (let i = 0; i < hts.length; i++) data[i] = Math.round(hts[i] * 255);
  return { size: tile, data };
}
