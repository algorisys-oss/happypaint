import { describe, expect, it } from 'bun:test';
import type { PathSpec } from '../stroke/bezier-path';
import { applySwatch, linkedSwatch, nextSwatchName, recolorLinked, sanitizeSwatches, swatchUsage, unlinkPart, type GlobalSwatch, type Rgb } from './global-swatches';
import { expectWithinBudget } from '../../../test-support/timing-budget';

const RED: Rgb = [1, 0, 0];
const BLUE: Rgb = [0, 0, 1];
const GREY: Rgb = [0.5, 0.5, 0.5];
const sq: PathSpec['subpaths'] = [{ closed: true, anchors: [{ x: 0, y: 0, kind: 'corner' }, { x: 10, y: 0, kind: 'corner' }, { x: 10, y: 10, kind: 'corner' }] }];
const stroke = (color: Rgb, swatch?: string) => ({ kind: 'plain' as const, brushId: 'x', size: 2, color, opacity: 1, ...(swatch ? { swatch } : {}) });
const shape = (fill?: Rgb, fillSw?: string, st?: Rgb, stSw?: string): PathSpec => ({
  subpaths: sq,
  ...(fill ? { fill: { color: fill, opacity: 1, ...(fillSw ? { swatch: fillSw } : {}) } } : {}),
  ...(st ? { stroke: stroke(st, stSw) } : {}),
});
const sw: GlobalSwatch = { id: 'S', name: 'Brand red', color: RED };

describe('sanitizeSwatches', () => {
  it('keeps well-formed entries, drops the rest, clamps colours', () => {
    const out = sanitizeSwatches([
      { id: 'a', name: ' Red ', color: [1, 0, 0] },
      { id: 'a', name: 'dupe', color: [0, 0, 0] },
      { id: '', name: 'no id', color: [0, 0, 0] },
      { id: 'b', color: [2, -1, 0.5] },
      { id: 'c', name: 'bad', color: [0, 'x', 0] },
      null,
    ]);
    expect(out).toEqual([
      { id: 'a', name: 'Red', color: [1, 0, 0] },
      { id: 'b', name: 'Swatch', color: [1, 0, 0.5] },
    ]);
    expect(sanitizeSwatches('nope')).toEqual([]);
  });
});

describe('applySwatch', () => {
  it('paints and links the fill, keeping its opacity; adds a fill when there is none', () => {
    const a = applySwatch({ ...shape(BLUE), fill: { color: BLUE, opacity: 0.5 } }, 'fill', sw);
    expect(a.fill).toEqual({ color: RED, opacity: 0.5, swatch: 'S' });
    const b = applySwatch(shape(undefined, undefined, BLUE), 'fill', sw);
    expect(b.fill).toEqual({ color: RED, opacity: 1, swatch: 'S' });
  });
  it('paints and links the stroke, keeping the rest of it; no stroke stays none', () => {
    const a = applySwatch(shape(BLUE, undefined, BLUE), 'stroke', sw);
    expect(a.stroke).toEqual(stroke(RED, 'S'));
    expect(a.fill).toEqual({ color: BLUE, opacity: 1 });
    const noStroke = shape(BLUE);
    expect(applySwatch(noStroke, 'stroke', sw)).toBe(noStroke);
  });
  it('a gradient fill becomes solid', () => {
    const g = { ...shape(BLUE), fill: { color: BLUE, opacity: 1, gradient: { kind: 'linear', stops: [] } } } as unknown as PathSpec;
    expect(applySwatch(g, 'fill', sw).fill).toEqual({ color: RED, opacity: 1, swatch: 'S' });
  });
  it('is the same object when already applied', () => {
    const a = applySwatch(shape(BLUE), 'fill', sw);
    expect(applySwatch(a, 'fill', sw)).toBe(a);
  });
});

describe('linkedSwatch', () => {
  it('only while the colour still matches', () => {
    expect(linkedSwatch(shape(RED, 'S'), 'fill', [sw])?.id).toBe('S');
    expect(linkedSwatch(shape(BLUE, 'S'), 'fill', [sw])).toBeNull();
    expect(linkedSwatch(shape(RED, 'gone'), 'fill', [sw])).toBeNull();
    expect(linkedSwatch(shape(undefined, undefined, RED, 'S'), 'stroke', [sw])?.id).toBe('S');
  });
});

describe('recolorLinked', () => {
  it('recolours linked fills and strokes, leaves others, keeps the link', () => {
    const specs = [shape(RED, 'S', RED, 'S'), shape(RED), shape(GREY, undefined, RED, 'S')];
    const out = recolorLinked(specs, 'S', RED, BLUE)!;
    expect(out[0].fill).toEqual({ color: BLUE, opacity: 1, swatch: 'S' });
    expect(out[0].stroke!.color).toEqual(BLUE);
    expect(out[1]).toBe(specs[1]); // unlinked red stays red
    expect(out[2].fill!.color).toEqual(GREY);
    expect(out[2].stroke).toEqual(stroke(BLUE, 'S'));
  });
  it('a part whose colour drifted from the swatch loses the link, keeps its colour', () => {
    const out = recolorLinked([shape(GREY, 'S')], 'S', RED, BLUE)!;
    expect(out[0].fill).toEqual({ color: GREY, opacity: 1 });
  });
  it('delete (to = null) unlinks and keeps every colour', () => {
    const out = recolorLinked([shape(RED, 'S', RED, 'S')], 'S', RED, null)!;
    expect(out[0].fill).toEqual({ color: RED, opacity: 1 });
    expect(out[0].stroke).toEqual(stroke(RED));
  });
  it('null when nothing is linked (no empty undo step)', () => {
    expect(recolorLinked([shape(RED), shape(RED, 'other')], 'S', RED, BLUE)).toBeNull();
  });
  it('20 000 shapes in well under a frame', () => {
    const specs = Array.from({ length: 20000 }, (_, i) => shape(RED, i % 2 ? 'S' : undefined, RED, 'S'));
    let best = Infinity;
    for (let k = 0; k < 3; k++) {
      const t0 = performance.now();
      recolorLinked(specs, 'S', RED, BLUE);
      best = Math.min(best, performance.now() - t0);
    }
    expectWithinBudget('global swatches', best, 30);
  });
});

describe('the rest', () => {
  it('unlinkPart drops only the link', () => {
    expect(unlinkPart(shape(RED, 'S'), 'fill').fill).toEqual({ color: RED, opacity: 1 });
    const plain = shape(RED);
    expect(unlinkPart(plain, 'fill')).toBe(plain);
  });
  it('swatchUsage counts live links per swatch', () => {
    const blue: GlobalSwatch = { id: 'B', name: 'Blue', color: BLUE };
    const n = swatchUsage([{ paths: [shape(RED, 'S', BLUE, 'B'), shape(RED, 'S'), shape(GREY, 'S')] }, {}], [sw, blue]);
    expect(n.get('S')).toBe(2);
    expect(n.get('B')).toBe(1);
  });
  it('nextSwatchName skips taken names', () => {
    expect(nextSwatchName([])).toBe('Swatch 1');
    expect(nextSwatchName([{ ...sw, name: 'Swatch 2' }])).toBe('Swatch 3');
    expect(nextSwatchName([{ ...sw, name: 'Swatch 2' }, { ...sw, id: 'T', name: 'Swatch 3' }])).toBe('Swatch 4');
  });
});
