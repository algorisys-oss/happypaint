import { describe, expect, test } from 'bun:test';
import { PAPER_KINDS, TILE_UNITS, paperHeights, paperLooks, paperTile, period } from './paper-field';

// Small tiles keep the suite fast; the recipes are size-agnostic.
const T = 140;

describe('period', () => {
  test('rounds a feature size to a whole number of cells per tile, at least one', () => {
    expect(period(5.6, 560)).toBe(100);
    expect(period(140, 560)).toBe(4);
    expect(period(11, 560)).toBe(51);
    expect(period(5000, 560)).toBe(1);
  });
});

describe('paper tiles', () => {
  for (const kind of PAPER_KINDS) {
    test(`${kind}: seamless — the wrap edge looks like any interior edge`, () => {
      const h = paperHeights(kind, 0, 0, T, T, T);
      // Sampling one tile past the edge must continue the tile from its start.
      const past = paperHeights(kind, T, 0, 4, T, T);
      for (let y = 0; y < T; y++) {
        for (let x = 0; x < 4; x++) expect(past[y * 4 + x]).toBeCloseTo(h[y * T + x], 5);
      }
      let seam = 0;
      let inner = 0;
      for (let y = 0; y < T; y++) {
        seam += Math.abs(h[y * T + T - 1] - h[y * T]);
        inner += Math.abs(h[y * T + T / 2 - 1] - h[y * T + T / 2]);
      }
      expect(seam).toBeLessThan(inner * 2.5 + 0.5);
    });
  }

  test('deterministic: the same tile every time', () => {
    const a = paperTile('khadi', T).data;
    const b = paperTile('khadi', T).data;
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });

  test('heights stay in 0..1 with a mid-grey mean', () => {
    for (const kind of PAPER_KINDS) {
      const h = paperHeights(kind, 0, 0, T, T, T);
      let s = 0;
      for (const v of h) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
        s += v;
      }
      const mean = s / h.length;
      expect(mean).toBeGreaterThan(0.35);
      expect(mean).toBeLessThan(0.65);
    }
  });

  test('hot press is smoother than rough (relief spread)', () => {
    const spread = (kind: 'hot' | 'rough') => {
      const h = paperHeights(kind, 0, 0, T, T, T);
      const m = h.reduce((a, b) => a + b, 0) / h.length;
      return Math.sqrt(h.reduce((a, b) => a + (b - m) * (b - m), 0) / h.length);
    };
    expect(spread('hot')).toBeLessThan(spread('rough') * 0.5);
  });

  test('every paper is different', () => {
    const tiles = PAPER_KINDS.map((k) => paperHeights(k, 0, 0, 32, 32, T));
    for (let a = 0; a < tiles.length; a++) {
      for (let b = a + 1; b < tiles.length; b++) {
        let d = 0;
        for (let i = 0; i < tiles[a].length; i++) d += Math.abs(tiles[a][i] - tiles[b][i]);
        expect(d / tiles[a].length).toBeGreaterThan(0.01);
      }
    }
  });

  test('full tile is TILE_UNITS square R8', () => {
    const { size, data } = paperTile('laid');
    expect(size).toBe(TILE_UNITS);
    expect(data.length).toBe(TILE_UNITS * TILE_UNITS);
  });
});

describe('paper looks (mottle, fleck)', () => {
  test('seamless and in range for every paper', () => {
    for (const kind of PAPER_KINDS) {
      const l = paperLooks(kind, 0, 0, T, T, T);
      for (const v of l) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
      const past = paperLooks(kind, T, 0, 2, T, T);
      for (let y = 0; y < T; y++) {
        expect(past[(y * 2) * 2]).toBeCloseTo(l[(y * T) * 2], 5);
        expect(past[(y * 2) * 2 + 1]).toBeCloseTo(l[(y * T) * 2 + 1], 5);
      }
    }
  });

  test('papers with inclusions have dark flecks; plain ones none', () => {
    const minFleck = (k: 'khadi' | 'kraft' | 'cold') => {
      const l = paperLooks(k, 0, 0, T, T, T);
      let m = 1;
      for (let i = 1; i < l.length; i += 2) m = Math.min(m, l[i]);
      return m;
    };
    expect(minFleck('khadi')).toBeLessThan(0.4);
    expect(minFleck('kraft')).toBeLessThan(0.4);
    expect(minFleck('cold')).toBe(0.5);
  });
});
