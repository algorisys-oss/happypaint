/**
 * patterns — the built-in fill patterns (v0.191.0, Pattern fill layers).
 *
 * Each pattern is a COVERAGE function over one seamless tile: 1 where colour A
 * goes, 0 where colour B goes. Two swatches recolour any pattern, nothing is
 * stored but the id, and `patternPixels` bakes a tile for the GPU (and for
 * thumbnails) with 4×4 supersampling so edges are smooth. Pure.
 *
 * Every function here is periodic with period PATTERN_TILE in x and y, which is
 * what makes the fill seamless (patterns.test.ts checks it).
 */

import type { Rgb } from '../engine/color/color';

export type PatternId = 'checker' | 'stripes' | 'dots' | 'grid' | 'brick' | 'crosshatch' | 'halftone' | 'weave';

/** Tile size in px at 100% scale. */
export const PATTERN_TILE = 32;

export const PATTERNS: readonly { id: PatternId; label: string }[] = [
  { id: 'checker', label: 'Checker' },
  { id: 'stripes', label: 'Stripes' },
  { id: 'dots', label: 'Dots' },
  { id: 'grid', label: 'Grid' },
  { id: 'brick', label: 'Brick' },
  { id: 'crosshatch', label: 'Crosshatch' },
  { id: 'halftone', label: 'Halftone' },
  { id: 'weave', label: 'Canvas weave' },
];

const S = PATTERN_TILE;
/** x mod m, always in [0, m). */
const wrap = (v: number, m: number) => ((v % m) + m) % m;

/** Coverage of colour A at (x, y), any real coordinates. */
export function patternCoverage(id: PatternId, x: number, y: number): number {
  const u = wrap(x, S);
  const v = wrap(y, S);
  switch (id) {
    case 'checker':
      return (Math.floor(u / (S / 2)) + Math.floor(v / (S / 2))) % 2 === 0 ? 1 : 0;
    case 'stripes':
      return v < S / 4 || (v >= S / 2 && v < (3 * S) / 4) ? 1 : 0;
    case 'dots':
      return Math.hypot(u - S / 2, v - S / 2) < S * 0.22 ? 1 : 0;
    case 'grid':
      return u < 2 || v < 2 ? 1 : 0;
    case 'brick': {
      // Two courses per tile, the second offset by half a brick; 2px mortar (A).
      const course = Math.floor(v / (S / 2));
      const bu = wrap(u + (course % 2) * (S / 2), S);
      return wrap(v, S / 2) < 2 || bu < 2 ? 1 : 0;
    }
    case 'crosshatch':
      return wrap(u + v, S / 2) < 2 || wrap(u - v, S / 2) < 2 ? 1 : 0;
    case 'halftone': {
      // A 45° dot lattice: the tile's corners and its centre.
      const corner = Math.min(Math.hypot(u, v), Math.hypot(S - u, v), Math.hypot(u, S - v), Math.hypot(S - u, S - v));
      const centre = Math.hypot(u - S / 2, v - S / 2);
      return Math.min(corner, centre) < S * 0.16 ? 1 : 0;
    }
    case 'weave': {
      // Basket weave: four blocks, strands alternating horizontal / vertical,
      // each strand 6 of every 8 px with a 2px gap (B) between.
      const bx = Math.floor(u / (S / 2));
      const by = Math.floor(v / (S / 2));
      const along = (bx + by) % 2 === 0 ? v : u;
      return wrap(along, 8) < 6 ? 1 : 0;
    }
    default:
      return 0;
  }
}

/** One RGBA tile (straight alpha, opaque), A where covered, B elsewhere. */
export function patternPixels(id: PatternId, a: Rgb, b: Rgb): { width: number; height: number; data: Uint8ClampedArray } {
  const pid = PATTERNS.some((p) => p.id === id) ? id : PATTERNS[0].id;
  const data = new Uint8ClampedArray(S * S * 4);
  const N = 4; // supersampling per axis
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let cov = 0;
      for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) cov += patternCoverage(pid, x + (i + 0.5) / N, y + (j + 0.5) / N);
      }
      cov /= N * N;
      const k = (y * S + x) * 4;
      data[k] = Math.round((b[0] + (a[0] - b[0]) * cov) * 255);
      data[k + 1] = Math.round((b[1] + (a[1] - b[1]) * cov) * 255);
      data[k + 2] = Math.round((b[2] + (a[2] - b[2]) * cov) * 255);
      data[k + 3] = 255;
    }
  }
  return { width: S, height: S, data };
}
