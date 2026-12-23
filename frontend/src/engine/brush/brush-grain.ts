/**
 * brush-grain — Krita-style texture/grain. A tileable grayscale pattern is
 * multiplied into the stroke's coverage in *document* space, so the grain stays
 * fixed to the canvas as you paint (like real paper tooth). Patterns are
 * generated lazily (tileable, no binary assets) and cached by the renderer.
 */

export interface GrainPattern {
  id: string;
  name: string;
  generate: () => { size: number; data: Uint8Array };
  /**
   * Physical size of one tile texel (mm). Set on the procedural papers
   * (paper-field.ts): the engine sizes the tile through the document DPI, so
   * the tooth is the same size in millimetres at any resolution, and the GL
   * texture gets mipmaps (a low-DPI document minifies it). Absent = a classic
   * grain, sized in doc px and sampled exactly as before.
   */
  unitMm?: number;
  /**
   * A procedural paper's sheet look (v0.198.2): mottle and fleck tile (RG8,
   * same size as the height tile), how strongly the sheet mottles, and the
   * colour of its dark specks relative to the sheet colour (per channel, ≤ 1).
   */
  look?: { generate: () => { size: number; data: Uint8Array }; mottle: number; fleck: [number, number, number] };
}

import { mulberry32 } from '../util/rng';
import { PAPER_UNIT_MM, paperLookTile, paperTile, type PaperKind } from './paper-field';

const SIZE = 256;

/**
 * The share of a dab that still reaches the grain's valleys when a brush sets
 * no `grain.fill` (BrushSettings): the relative floor every grain had before
 * v0.253.9. Absent = this, so saved brushes and Brush paths keep their look.
 */
export const GRAIN_FILL_DEFAULT = 0.12;

/** Tileable value noise: a wrapped lattice, smoothstep-interpolated. Seeded by
 *  `grid` so every generation is identical (deterministic for replay). */
function valueNoise(grid: number, size = SIZE): Float32Array {
  const rng = mulberry32((Math.imul(grid, 0x9e3779b1) ^ 0x85ebca6b) >>> 0);
  const rnd = new Float32Array(grid * grid);
  for (let i = 0; i < rnd.length; i++) rnd[i] = rng();
  const at = (gx: number, gy: number) =>
    rnd[((gy % grid) + grid) % grid * grid + (((gx % grid) + grid) % grid)];
  const out = new Float32Array(size * size);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * grid;
      const fy = (y / size) * grid;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const sx = smooth(fx - x0);
      const sy = smooth(fy - y0);
      const v00 = at(x0, y0);
      const v10 = at(x0 + 1, y0);
      const v01 = at(x0, y0 + 1);
      const v11 = at(x0 + 1, y0 + 1);
      const top = v00 + (v10 - v00) * sx;
      const bot = v01 + (v11 - v01) * sx;
      out[y * size + x] = top + (bot - top) * sy;
    }
  }
  return out;
}

// Grain is a height/tooth map (0 = valley, 1 = peak) the shader thresholds
// against coverage, so spread values across the full 0..1 range for real bite.
function noiseTip(grid: number, size = SIZE): { size: number; data: Uint8Array } {
  const n = valueNoise(grid, size);
  const data = new Uint8Array(size * size);
  for (let i = 0; i < data.length; i++) {
    const c = Math.min(1, Math.max(0, (n[i] - 0.5) * 1.4 + 0.5)); // a little contrast
    data[i] = Math.round(c * 255);
  }
  return { size, data };
}

/**
 * Pencil tooth (v0.253.9): the `paper` grain's pores (one noise cell per 4
 * texels) on a tile four times wider, 1024². At four times the tile scale
 * the pores are the same size on the canvas, and the pattern repeats every
 * 240 doc px instead of every 60, so a big pencil no longer shows the same
 * patch side by side (artist report, round 48). A new id, not a retuned
 * `paper`: brushes and Brush paths saved with `paper` keep their look.
 */
const PENCIL_TOOTH_SIZE = 1024;
function pencilTooth(): { size: number; data: Uint8Array } {
  return noiseTip(PENCIL_TOOTH_SIZE / 4, PENCIL_TOOTH_SIZE);
}

function canvasWeave(): { size: number; data: Uint8Array } {
  const data = new Uint8Array(SIZE * SIZE);
  const threads = 40;
  const jitter = valueNoise(48); // slight irregularity so it doesn't look digital
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const sx = 0.5 + 0.5 * Math.sin((x / SIZE) * Math.PI * 2 * threads);
      const sy = 0.5 + 0.5 * Math.sin((y / SIZE) * Math.PI * 2 * threads);
      const weave = Math.max(sx, sy); // crosshatched over/under
      const g = weave * 0.9 + 0.1 * jitter[y * SIZE + x];
      data[y * SIZE + x] = Math.round(Math.min(1, g) * 255);
    }
  }
  return { size: SIZE, data };
}

/**
 * Halftone / screentone — a regular grid of round dots (peaks) on empty valleys.
 * Thresholded against coverage it deposits crisp tone dots wherever the brush
 * passes (manga/comic shading). The grain `scale` (tile size in doc px) sets the
 * dot frequency; 8 dots span one tile.
 */
function halftoneDots(): { size: number; data: Uint8Array } {
  const data = new Uint8Array(SIZE * SIZE);
  const cells = 8; // dots per tile edge (SIZE divisible → tiles seamlessly)
  const cell = SIZE / cells;
  const r = cell * 0.42; // dot radius (< cell/2 → dots stay separated)
  const edge = 1.2; // anti-alias width (px) so dots aren't jagged
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const cx = (Math.floor(x / cell) + 0.5) * cell;
      const cy = (Math.floor(y / cell) + 0.5) * cell;
      const d = Math.hypot(x - cx, y - cy);
      const t = Math.min(1, Math.max(0, (r - d) / edge + 0.5));
      data[y * SIZE + x] = Math.round(t * t * (3 - 2 * t) * 255);
    }
  }
  return { size: SIZE, data };
}

/** Sum several tileable value-noise octaves into one fractal (fBm) field 0..1. */
function fractalNoise(grids: number[], amps: number[]): Float32Array {
  const out = new Float32Array(SIZE * SIZE);
  let total = 0;
  for (let k = 0; k < grids.length; k++) {
    const n = valueNoise(grids[k]);
    const a = amps[k];
    for (let i = 0; i < out.length; i++) out[i] += n[i] * a;
    total += a;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total || 1;
  return out;
}

/** Turn a 0..1 field into bytes, pushing values out from the mid for more bite. */
function fieldToBytes(field: Float32Array, contrast: number): { size: number; data: Uint8Array } {
  const data = new Uint8Array(SIZE * SIZE);
  for (let i = 0; i < data.length; i++) {
    const c = Math.min(1, Math.max(0, (field[i] - 0.5) * contrast + 0.5));
    data[i] = Math.round(c * 255);
  }
  return { size: SIZE, data };
}

/** Rough cold-press paper: chunky fractal tooth (coarse octaves, high contrast). */
function roughPaper(): { size: number; data: Uint8Array } {
  return fieldToBytes(fractalNoise([12, 24, 48], [1, 0.55, 0.28]), 1.7);
}

/**
 * Cold-press tooth as a *document paper*: the same character as `rough` but
 * built from high-frequency octaves, so the blocked valleys come out as dense
 * grain rather than blobs.
 *
 * `rough`'s lowest octave is a 12-cell grid — 21 texels, which at any tile scale
 * big enough not to visibly repeat lands ~30-75 doc px. Shading over that with a
 * pencil reads as white *patches*, not as paper (artist report). Real cold-press
 * tooth is sub-millimetre. Kept as its own id rather than retuning `rough`, so
 * the existing Rough brush grain and every document already painted on it are
 * bit-identical.
 */
function roughTooth(): { size: number; data: Uint8Array } {
  return fieldToBytes(fractalNoise([40, 80, 160], [1, 0.5, 0.25]), 1.55);
}

/** Concrete / stucco: broad fractal mottle, gentle contrast. */
function concrete(): { size: number; data: Uint8Array } {
  return fieldToBytes(fractalNoise([6, 12, 24, 48, 96], [1, 0.7, 0.5, 0.32, 0.2]), 1.25);
}

/** Fine speckle: high-frequency noise for a sandy, even tooth. */
function speckle(): { size: number; data: Uint8Array } {
  return fieldToBytes(fractalNoise([96, 160], [1, 0.5]), 1.9);
}

/** Linen: a fine over/under weave (more threads than Canvas) over light noise. */
function linen(): { size: number; data: Uint8Array } {
  const data = new Uint8Array(SIZE * SIZE);
  const threads = 88;
  const jitter = fractalNoise([32, 64], [1, 0.5]);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const sx = 0.5 + 0.5 * Math.sin((x / SIZE) * Math.PI * 2 * threads);
      const sy = 0.5 + 0.5 * Math.sin((y / SIZE) * Math.PI * 2 * threads);
      const weave = Math.max(sx, sy);
      const g = weave * 0.82 + 0.18 * jitter[y * SIZE + x];
      data[y * SIZE + x] = Math.round(Math.min(1, g) * 255);
    }
  }
  return { size: SIZE, data };
}

/** Cross-hatch: two sets of diagonal ridges (a peaks-on-valleys hatch tooth). */
function crossHatch(): { size: number; data: Uint8Array } {
  const data = new Uint8Array(SIZE * SIZE);
  const lines = 18; // ridges per diagonal per tile (integer → tiles seamlessly)
  const k = (Math.PI * 2 * lines) / SIZE;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const a = 0.5 + 0.5 * Math.sin((x + y) * k);
      const b = 0.5 + 0.5 * Math.sin((x - y) * k);
      data[y * SIZE + x] = Math.round(Math.max(a, b) * 255);
    }
  }
  return { size: SIZE, data };
}

export const BRUSH_GRAINS: GrainPattern[] = [
  { id: 'canvas', name: 'Canvas', generate: canvasWeave },
  { id: 'paper', name: 'Paper', generate: () => noiseTip(64) },
  { id: 'pencil-tooth', name: 'Pencil Tooth', generate: pencilTooth },
  { id: 'grain', name: 'Grain', generate: () => noiseTip(24) },
  { id: 'rough', name: 'Rough', generate: roughPaper },
  { id: 'rough-tooth', name: 'Cold Press', generate: roughTooth },
  { id: 'concrete', name: 'Concrete', generate: concrete },
  { id: 'speckle', name: 'Speckle', generate: speckle },
  { id: 'linen', name: 'Linen', generate: linen },
  { id: 'hatch', name: 'Hatch', generate: crossHatch },
  { id: 'halftone', name: 'Halftone', generate: halftoneDots },
];

/**
 * The procedural papers (v0.197.0, docs/procedural-papers-spec.md): document
 * paper only — kept out of BRUSH_GRAINS so they don't crowd the brush Texture
 * picker. Ids are `paper-<kind>` so they never collide with a brush grain.
 */
const hex = (h: string): [number, number, number] => {
  const n = parseInt(h.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
/** Fleck colour as a ratio of the sheet colour (the composite multiplies). */
const fleckRatio = (fleck: string, tint: string): [number, number, number] => {
  const f = hex(fleck);
  const t = hex(tint);
  return [Math.min(1, f[0] / t[0]), Math.min(1, f[1] / t[1]), Math.min(1, f[2] / t[2])];
};
// Sheet tint, fleck colour and mottle after the Watercolor Playground's paper
// list (MIT); the tints match utils/paper-presets.ts.
const paperGrain = (kind: PaperKind, name: string, tint: string, fleck: string, mottle: number): GrainPattern => ({
  id: `paper-${kind}`,
  name,
  generate: () => paperTile(kind),
  unitMm: PAPER_UNIT_MM,
  look: { generate: () => paperLookTile(kind), mottle, fleck: fleckRatio(fleck, tint) },
});

export const PAPER_GRAINS: GrainPattern[] = [
  paperGrain('cold', 'Cold Press', '#f6f3ec', '#8a8070', 0.05),
  paperGrain('hot', 'Hot Press', '#f8f7f3', '#8a8478', 0.04),
  paperGrain('rough', 'Rough', '#f5f1e8', '#857a68', 0.06),
  paperGrain('khadi', 'Khadi', '#efe7d6', '#6d5f4a', 0.12),
  paperGrain('washi', 'Washi', '#f1ece0', '#7a6a52', 0.14),
  paperGrain('laid', 'Laid', '#f2ebdb', '#8a7c64', 0.05),
  paperGrain('canvas', 'Canvas', '#f3efe6', '#8a8070', 0.04),
  paperGrain('toned', 'Toned Sand', '#d9c8a6', '#6e5f45', 0.06),
  paperGrain('kraft', 'Kraft', '#b99872', '#4e3b28', 0.12),
  paperGrain('student', 'Student', '#f7f7f4', '#8a8a84', 0.03),
];

const lookCache = new Map<string, { size: number; data: Uint8Array }>();

/** A procedural paper's look tile (mottle, fleck), generated once per id. */
export function paperLook(pattern: GrainPattern): { size: number; data: Uint8Array } | null {
  if (!pattern.look) return null;
  let t = lookCache.get(pattern.id);
  if (!t) {
    t = pattern.look.generate();
    lookCache.set(pattern.id, t);
  }
  return t;
}

// ── Custom (imported) grain textures ──────────────────────────────────────
// Registered at runtime from an imported image, mirroring custom image tips:
// the SIZE² grayscale bytes are stored as base64 and decoded lazily on first
// use (the renderer caches the GL texture by id). The custom-grains store
// persists them and re-registers on load.
const customGrains = new Map<string, GrainPattern>();
/** Each custom grain's bytes as registered (base64), for drawings that carry it (R5). */
const customGrainBase64 = new Map<string, string>();

/** Base64 of a SIZE² grayscale grain's raw bytes. */
export function grainToBase64(data: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < data.length; i += chunk) {
    bin += String.fromCharCode(...data.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToGrain(base64: string): { size: number; data: Uint8Array } {
  const bin = atob(base64);
  const data = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
  return { size: Math.round(Math.sqrt(data.length)), data };
}

/** Register a custom grain by id (decoded lazily, then memoised). */
export function registerGrain(id: string, base64: string, name: string): void {
  let cached: { size: number; data: Uint8Array } | null = null;
  customGrainBase64.set(id, base64);
  customGrains.set(id, { id, name, generate: () => (cached ??= base64ToGrain(base64)) });
}

/**
 * Sample an image into a SIZE² grayscale grain (luminance = tooth height), cover-
 * fitting so the whole tile is filled. Returns raw SIZE² bytes (base64 via
 * `grainToBase64`). Tiles via REPEAT in the shader (cover-fit may seam — fine for
 * a tooth map).
 */
export function imageToGrain(src: CanvasImageSource, w: number, h: number): Uint8Array | null {
  const c = document.createElement('canvas');
  c.width = SIZE;
  c.height = SIZE;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const scale = Math.max(SIZE / w, SIZE / h); // cover
  const dw = w * scale;
  const dh = h * scale;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, w, h, (SIZE - dw) / 2, (SIZE - dh) / 2, dw, dh);
  const px = ctx.getImageData(0, 0, SIZE, SIZE).data;
  const data = new Uint8Array(SIZE * SIZE);
  for (let i = 0; i < data.length; i++) {
    data[i] = Math.round(0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]);
  }
  return data;
}

/** True for a grain the app provides (brush or paper), not an imported one. */
export function isBuiltinGrain(id: string): boolean {
  return BRUSH_GRAINS.some((g) => g.id === id) || PAPER_GRAINS.some((g) => g.id === id);
}

/** A registered custom grain's name and bytes (base64), or null when it is not here. */
export function customGrainData(id: string): { name: string; data: string } | null {
  const data = customGrainBase64.get(id);
  return data ? { name: customGrains.get(id)?.name ?? id, data } : null;
}

export function getGrain(id: string): GrainPattern | null {
  return BRUSH_GRAINS.find((g) => g.id === id) ?? PAPER_GRAINS.find((g) => g.id === id) ?? customGrains.get(id) ?? null;
}

const tileCache = new Map<string, { size: number; data: Uint8Array }>();

/**
 * The pattern's tile, generated once per id. `generate()` is a full SIZE² fBm /
 * weave synthesis, so callers that only want the tile *size* (e.g. converting
 * doc px → uv when the paper scale changes) must not call it per frame.
 */
export function grainTile(pattern: GrainPattern): { size: number; data: Uint8Array } {
  let tile = tileCache.get(pattern.id);
  if (!tile) {
    tile = pattern.generate();
    tileCache.set(pattern.id, tile);
  }
  return tile;
}
