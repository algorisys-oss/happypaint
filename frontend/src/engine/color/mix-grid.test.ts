import { describe, expect, test } from 'bun:test';
import { hexToOklab, MIX_LAYOUT, mixEdges, mixGrid, oklabToHex, type MixWells } from './mix-grid';

const close = (a: number, b: number, eps = 1e-4) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('OKLab', () => {
  test('white is L=1 with no chroma', () => {
    const [L, a, b] = hexToOklab('#ffffff');
    close(L, 1);
    close(a, 0);
    close(b, 0);
  });

  test('sRGB red matches the reference value', () => {
    // Ottosson's published OKLab for #ff0000.
    const [L, a, b] = hexToOklab('#ff0000');
    close(L, 0.62796, 1e-3);
    close(a, 0.22486, 1e-3);
    close(b, 0.12585, 1e-3);
  });

  test('round-trips every channel byte of a spread of colours', () => {
    for (const hex of ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#1b1b1b', '#c0392b', '#7fd3a2', '#123456']) {
      expect(oklabToHex(hexToOklab(hex))).toBe(hex);
    }
  });

  test('clamps out-of-gamut input instead of producing junk', () => {
    expect(oklabToHex([1.2, 0.4, -0.4])).toMatch(/^#[0-9a-f]{6}$/);
  });
});

const BW = [['#000000', '#ffffff'], ['#000000', '#ffffff']] as const;

describe('mixGrid', () => {
  test('has the requested shape', () => {
    const g = mixGrid(['#ff0000', '#00ff00'], ['#0000ff', '#ffffff'], 4, 6);
    expect(g.length).toBe(4);
    for (const row of g) expect(row.length).toBe(6);
  });

  test('corner cells are the corner colours exactly', () => {
    for (const space of ['oklab', 'rgb'] as const) {
      const g = mixGrid(['#C0392B', '#f4d03f'], ['#1f3a93', '#f5f5f5'], 5, 7, space);
      expect(g[0][0]).toBe('#c0392b');
      expect(g[0][6]).toBe('#f4d03f');
      expect(g[4][0]).toBe('#1f3a93');
      expect(g[4][6]).toBe('#f5f5f5');
    }
  });

  test('one row is the top edge alone', () => {
    const g = mixGrid(['#000000', '#ffffff'], ['#ff0000', '#ff0000'], 1, 3, 'rgb');
    expect(g).toEqual([['#000000', '#808080', '#ffffff']]);
  });

  test('RGB mixes the encoded channels (Clip Studio)', () => {
    expect(mixGrid(['#ff0000', '#0000ff'], ['#000000', '#000000'], 1, 3, 'rgb')[0][1]).toBe('#800080');
  });

  test('perceptual black→white midpoint is mid-grey in lightness, not in bytes', () => {
    // OKLab L = 0.5 → linear 0.125 → sRGB ≈ 99.
    expect(mixGrid(...BW, 1, 3, 'oklab')[0][1]).toBe('#636363');
  });

  test('perceptual steps rise evenly in lightness', () => {
    const row = mixGrid(...BW, 1, 9, 'oklab')[0].map((h) => hexToOklab(h)[0]);
    for (let i = 1; i < row.length; i++) close(row[i] - row[i - 1], 1 / 8, 0.01);
  });

  test('columns blend down the left and right edges', () => {
    const g = mixGrid(['#000000', '#000000'], ['#ffffff', '#ffffff'], 3, 2, 'rgb');
    expect(g.map((r) => r[0])).toEqual(['#000000', '#808080', '#ffffff']);
    expect(g.map((r) => r[1])).toEqual(['#000000', '#808080', '#ffffff']);
  });

  test('clamps rows and columns into range', () => {
    expect(mixGrid(...BW, 0, 1).length).toBe(1);
    expect(mixGrid(...BW, 0, 1)[0].length).toBe(2);
    expect(mixGrid(...BW, 99, 99).length).toBe(15);
    expect(mixGrid(...BW, 99, 99)[0].length).toBe(15);
    expect(mixGrid(...BW, Number.NaN, Number.NaN)[0].length).toBe(2);
  });

  test('a malformed corner falls back to black rather than throwing', () => {
    const g = mixGrid(['nope', '#ffffff'], ['#000000', '#ffffff'], 1, 3, 'rgb');
    expect(g[0][1]).toBe('#808080');
    expect(g[0][0]).toBe('#000000');
  });

  test('short hex corners come back in long form', () => {
    expect(mixGrid(['#f00', '#fff'], ['#000', '#fff'], 1, 2, 'rgb')[0]).toEqual(['#ff0000', '#ffffff']);
  });

  test('no bottom edge: a single-row ramp whatever the row count', () => {
    expect(mixGrid(['#000000', '#ffffff'], [], 6, 3, 'rgb')).toEqual([['#000000', '#808080', '#ffffff']]);
  });

  test('a three-stop edge passes exactly through its middle colour', () => {
    for (const cols of [3, 4, 5, 8, 15]) {
      const row = mixGrid(['#ff0000', '#00ff00', '#0000ff'], [], 1, cols, 'oklab')[0];
      expect(row[0]).toBe('#ff0000');
      expect(row[cols - 1]).toBe('#0000ff');
      expect(row).toContain('#00ff00');
    }
  });

  test('a three-stop edge ramps piecewise (RGB, odd width)', () => {
    expect(mixGrid(['#000000', '#ffffff', '#000000'], [], 1, 5, 'rgb')[0]).toEqual([
      '#000000', '#808080', '#ffffff', '#808080', '#000000',
    ]);
  });

  test('a single bottom colour is a flat bottom row, and rows blend toward it', () => {
    const g = mixGrid(['#000000', '#ffffff'], ['#ff0000'], 3, 3, 'rgb');
    expect(g[2]).toEqual(['#ff0000', '#ff0000', '#ff0000']);
    expect(g[1][0]).toBe('#800000');
    expect(g[1][2]).toBe('#ff8080');
  });

  test('columns widen to fit every stop on an edge', () => {
    expect(mixGrid(['#ff0000', '#00ff00', '#0000ff'], ['#000000', '#ffffff'], 2, 2, 'rgb')[0]).toEqual([
      '#ff0000', '#00ff00', '#0000ff',
    ]);
  });
});

const WELLS: MixWells = { tl: '#000001', tm: '#000002', tr: '#000003', bl: '#000004', bm: '#000005', br: '#000006' };

describe('mixEdges: how many colours, and which wells', () => {
  test('2 to 6 colours use that many wells', () => {
    for (let n = 2; n <= 6; n++) {
      const { top, bottom } = mixEdges(WELLS, n);
      expect(top.length + bottom.length).toBe(n);
    }
  });

  test('the layouts', () => {
    expect(mixEdges(WELLS, 2)).toEqual({ top: ['#000001', '#000003'], bottom: [] });
    expect(mixEdges(WELLS, 3)).toEqual({ top: ['#000001', '#000003'], bottom: ['#000005'] });
    expect(mixEdges(WELLS, 4)).toEqual({ top: ['#000001', '#000003'], bottom: ['#000004', '#000006'] });
    expect(mixEdges(WELLS, 5)).toEqual({ top: ['#000001', '#000002', '#000003'], bottom: ['#000004', '#000006'] });
    expect(mixEdges(WELLS, 6)).toEqual({ top: ['#000001', '#000002', '#000003'], bottom: ['#000004', '#000005', '#000006'] });
  });

  test('out-of-range counts clamp to 2..6', () => {
    expect(mixEdges(WELLS, 1)).toEqual(mixEdges(WELLS, 2));
    expect(mixEdges(WELLS, 9)).toEqual(mixEdges(WELLS, 6));
    expect(mixEdges(WELLS, Number.NaN)).toEqual(mixEdges(WELLS, 4));
  });

  test('every layout keeps the four corners of 4 in the same wells', () => {
    for (const n of [4, 5, 6]) {
      expect(MIX_LAYOUT[n].top[0]).toBe('tl');
      expect(MIX_LAYOUT[n].top.at(-1)).toBe('tr');
      expect(MIX_LAYOUT[n].bottom[0]).toBe('bl');
      expect(MIX_LAYOUT[n].bottom.at(-1)).toBe('br');
    }
  });
});
