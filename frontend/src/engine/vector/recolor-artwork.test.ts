import { describe, expect, it } from 'bun:test';
import type { PathSpec } from '../stroke/bezier-path';
import type { Rgb } from './global-swatches';
import { collectColors, colorKey, hslToRgb, plannedMap, remapColors, rgbToHsl, shiftColor } from './recolor-artwork';
import { expectWithinBudget } from '../../../test-support/timing-budget';

const RED: Rgb = [1, 0, 0];
const BLUE: Rgb = [0, 0, 1];
const GREY: Rgb = [0.5, 0.5, 0.5];
const sq: PathSpec['subpaths'] = [{ closed: true, anchors: [{ x: 0, y: 0, kind: 'corner' }, { x: 1, y: 0, kind: 'corner' }, { x: 1, y: 1, kind: 'corner' }] }];
const stroke = (color: Rgb, swatch?: string) => ({ kind: 'plain' as const, brushId: 'x', size: 2, color, opacity: 0.5, ...(swatch ? { swatch } : {}) });
const shape = (fill?: Rgb, st?: Rgb, fillSw?: string): PathSpec => ({
  subpaths: sq,
  ...(fill ? { fill: { color: fill, opacity: 0.8, ...(fillSw ? { swatch: fillSw } : {}) } } : {}),
  ...(st ? { stroke: stroke(st) } : {}),
});
const grad = (a: Rgb, b: Rgb): PathSpec => ({
  subpaths: sq,
  fill: { color: a, opacity: 1, gradient: { kind: 'linear', transform: [1, 0, 0, 1, 0, 0], stops: [{ offset: 0, color: a, opacity: 1 }, { offset: 1, color: b, opacity: 0.5 }] } },
} as unknown as PathSpec);

describe('collectColors', () => {
  it('groups fills, strokes and gradient stops by 8-bit colour, most used first', () => {
    const rows = collectColors([shape(RED, BLUE), shape(RED), shape([1, 1e-6, 0], GREY), grad(BLUE, RED)]);
    expect(rows.map((r) => [r.key, r.uses])).toEqual([['#ff0000', 4], ['#0000ff', 2], ['#808080', 1]]);
  });
  it('a gradient fill counts its stops, not its mirror colour', () => {
    expect(collectColors([grad(BLUE, BLUE)]).map((r) => r.uses)).toEqual([2]);
  });
  it('nothing for no shapes', () => {
    expect(collectColors([])).toEqual([]);
  });
});

describe('remapColors', () => {
  it('swaps fills and strokes, keeps opacity and the rest of the shape', () => {
    const [a] = remapColors([shape(RED, RED)], new Map([['#ff0000', BLUE]]));
    expect(a.fill).toEqual({ color: BLUE, opacity: 0.8 });
    expect(a.stroke).toEqual(stroke(BLUE));
    expect(a.subpaths).toBe(sq);
  });
  it('recolours gradient stops and keeps the fill colour on the first stop', () => {
    const [g] = remapColors([grad(RED, BLUE)], new Map([['#ff0000', GREY]]));
    expect(g.fill!.gradient!.stops.map((s) => s.color)).toEqual([GREY, BLUE]);
    expect(g.fill!.color).toEqual(GREY);
    expect(g.fill!.gradient!.stops[1].opacity).toBe(0.5);
  });
  it('a changed part leaves its global swatch; an unchanged one keeps it', () => {
    const [a, b] = remapColors([shape(RED, undefined, 'S'), shape(BLUE, undefined, 'S')], new Map([['#ff0000', GREY]]));
    expect(a.fill!.swatch).toBeUndefined();
    expect(b.fill!.swatch).toBe('S');
  });
  it('the same object when nothing matched', () => {
    const s = shape(RED);
    expect(remapColors([s], new Map([['#00ff00', BLUE]]))[0]).toBe(s);
    expect(remapColors([s], new Map([['#ff0000', RED]]))[0]).toBe(s);
  });
  it('2 000 shapes × 3 colours in well under a frame', () => {
    const specs = Array.from({ length: 2000 }, (_, i) => (i % 3 ? shape(RED, BLUE) : grad(RED, GREY)));
    const map = new Map<string, Rgb>([['#ff0000', BLUE], ['#0000ff', GREY], ['#808080', RED]]);
    let best = Infinity;
    for (let k = 0; k < 3; k++) {
      const t0 = performance.now();
      remapColors(specs, map);
      collectColors(specs);
      best = Math.min(best, performance.now() - t0);
    }
    expectWithinBudget('remapColors 2 000 shapes × 3 colours', best, 16);
  });
});

describe('HSL', () => {
  it('round-trips', () => {
    for (const c of [RED, BLUE, GREY, [0.2, 0.7, 0.4] as Rgb, [0.9, 0.85, 0.1] as Rgb]) {
      const [h, s, l] = rgbToHsl(c);
      const back = hslToRgb(h, s, l);
      expect(back[0]).toBeCloseTo(c[0], 6);
      expect(back[1]).toBeCloseTo(c[1], 6);
      expect(back[2]).toBeCloseTo(c[2], 6);
    }
  });
  it('a hue turn of 120° takes red to green; greys stay grey', () => {
    expect(colorKey(shiftColor(RED, { hue: 120, saturation: 0, lightness: 0 }))).toBe('#00ff00');
    expect(colorKey(shiftColor(GREY, { hue: 90, saturation: 0, lightness: 0 }))).toBe('#808080');
  });
  it('saturation −100 is grey; lightness +100 is white, −100 black, +50 halfway', () => {
    expect(colorKey(shiftColor(RED, { hue: 0, saturation: -100, lightness: 0 }))).toBe('#808080');
    expect(colorKey(shiftColor(RED, { hue: 0, saturation: 0, lightness: 100 }))).toBe('#ffffff');
    expect(colorKey(shiftColor(RED, { hue: 0, saturation: 0, lightness: -100 }))).toBe('#000000');
    // Red is l = 0.5; +50 → 0.75 → #ff8080.
    expect(colorKey(shiftColor(RED, { hue: 0, saturation: 0, lightness: 50 }))).toBe('#ff8080');
  });
});

describe('plannedMap', () => {
  it('a pick per row, the shift on top, unchanged rows left out', () => {
    const rows = collectColors([shape(RED, BLUE)]);
    const none = { hue: 0, saturation: 0, lightness: 0 };
    expect([...plannedMap(rows, new Map(), none)]).toEqual([]);
    const m = plannedMap(rows, new Map([['#ff0000', GREY]]), none);
    expect([...m.keys()]).toEqual(['#ff0000']);
    const turned = plannedMap(rows, new Map(), { hue: 120, saturation: 0, lightness: 0 });
    expect(colorKey(turned.get('#ff0000')!)).toBe('#00ff00');
    expect(colorKey(turned.get('#0000ff')!)).toBe('#ff0000');
  });
});
