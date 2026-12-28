import { describe, expect, test } from 'bun:test';
import { affinePathSpec, flattenSubpath, type PathSpec, type PathStrokeStyle, type Pt } from '../stroke/bezier-path';
import { artFromShapes, artParts, artShapes, hasArt, isArtPart, MAX_ART_COPIES, sanitizeArt, sanitizeArtList, type StrokeArt } from './art-brush';
import { canExpand, expandAppearance, paintsOf } from './appearance';
import { paintGroups } from './arrowheads';
import { vectorSpecBounds } from './vector-paths';

type Rgb = [number, number, number];
const rect = (x: number, y: number, w: number, h: number, rgb: Rgb = [0, 0, 0]): PathSpec => ({
  subpaths: [{ closed: true, anchors: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([a, b]) => ({ x: a, y: b, kind: 'corner' as const })) }],
  fill: { color: rgb, opacity: 1 },
});
/** A 20×10 bar in brush space (x 0..20, y −5..5). */
const bar = (kind: StrokeArt['kind'], extra: Partial<StrokeArt> = {}): StrokeArt => ({ id: 'b', name: 'Bar', kind, shapes: [rect(0, -5, 20, 10)], w: 20, h: 10, ...extra });
const line = (pts: [number, number][], closed = false): PathSpec['subpaths'][number] => ({ closed, anchors: pts.map(([x, y]) => ({ x, y, kind: 'corner' as const })) });
const stroke = (art: StrokeArt, size = 10, extra: Partial<PathStrokeStyle> = {}): PathStrokeStyle & { art: StrokeArt } => ({
  kind: 'plain', brushId: 'plain', size, color: [1, 0, 0], opacity: 1, seed: 7, art, ...extra,
});
const pts = (specs: PathSpec[]): Pt[] => specs.flatMap((s) => s.subpaths.flatMap((sp) => flattenSubpath(sp, 1)));
const box = (specs: PathSpec[]) => {
  const p = pts(specs);
  const r = (v: number) => Math.round(v * 100) / 100;
  return { x0: r(Math.min(...p.map((q) => q.x))), y0: r(Math.min(...p.map((q) => q.y))), x1: r(Math.max(...p.map((q) => q.x))), y1: r(Math.max(...p.map((q) => q.y))) };
};
const distToPoly = (p: Pt, poly: Pt[]) => {
  let best = Infinity;
  for (let i = 0; i + 1 < poly.length; i++) {
    const a = poly[i];
    const b = poly[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
    best = Math.min(best, Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t));
  }
  return best;
};

describe('sanitizeArt', () => {
  test('cleans what a file holds', () => {
    expect(sanitizeArt(null)).toBeNull();
    expect(sanitizeArt({ kind: 'weird', shapes: [rect(0, 0, 1, 1)], w: 1, h: 1 })).toBeNull();
    expect(sanitizeArt({ kind: 'art', shapes: [], w: 1, h: 1 })).toBeNull();
    expect(sanitizeArt({ kind: 'art', shapes: [rect(0, 0, 1, 1)], w: 0, h: 1 })).toBeNull();
    const a = sanitizeArt({ id: 'x', name: '  Leaf ', kind: 'scatter', shapes: [rect(0, 0, 1, 1)], w: 1, h: 1, spacing: 99, scatter: -3, sizeJitter: 4, turn: 900, upright: 'yes', colorize: 'tint' })!;
    expect(a.name).toBe('Leaf');
    expect(a.spacing).toBe(10);
    expect(a.scatter).toBeUndefined();
    expect(a.sizeJitter).toBe(1);
    expect(a.turn).toBe(180);
    expect(a.upright).toBeUndefined();
    expect(a.colorize).toBe('tint');
  });
  test('art shapes are plain: no nested brush, heads or links', () => {
    const inner = { ...rect(0, 0, 1, 1), id: 'keep-not', stroke: { kind: 'brush' as const, brushId: 'ink', size: 1, color: [0, 0, 0] as Rgb, opacity: 1, art: bar('art'), swatch: 's1' } };
    const a = sanitizeArt({ kind: 'art', shapes: [inner], w: 1, h: 1 })!;
    expect(a.shapes[0].id).toBeUndefined();
    expect(a.shapes[0].stroke?.kind).toBe('plain');
    expect(a.shapes[0].stroke?.art).toBeUndefined();
    expect(a.shapes[0].stroke?.swatch).toBeUndefined();
  });
  test('a list keeps the first of each id', () => {
    const list = sanitizeArtList([bar('art'), { ...bar('pattern') }, { ...bar('scatter'), id: 'c' }, 5]);
    expect(list.map((b) => `${b.id}:${b.kind}`)).toEqual(['b:art', 'c:scatter']);
  });
});

describe('artFromShapes', () => {
  test('moves the shapes to brush space: x from 0, centred across', () => {
    const a = artFromShapes([rect(100, 50, 40, 20), rect(120, 60, 30, 20, [1, 1, 1])], 'art', 'Two', 'n1')!;
    expect(a.w).toBe(50);
    expect(a.h).toBe(30);
    expect(box(a.shapes)).toEqual({ x0: 0, y0: -15, x1: 50, y1: 15 });
    expect(a.shapes[1].fill?.color).toEqual([1, 1, 1]);
  });
  test('a stroke counts half its width; nothing with an area gives null', () => {
    const ln: PathSpec = { subpaths: [line([[0, 0], [10, 0]])], stroke: { kind: 'plain', brushId: 'p', size: 4, color: [0, 0, 0], opacity: 1 } };
    const a = artFromShapes([ln], 'pattern', 'L', 'n')!;
    expect([a.w, a.h]).toEqual([14, 4]);
    expect(artFromShapes([{ subpaths: [line([[0, 0], [10, 0]])] }], 'art', 'x', 'n')).toBeNull();
  });
});

describe('art brush (stretched once)', () => {
  test('a straight line: the art spans it, as wide as the stroke', () => {
    const out = artShapes([line([[0, 0], [200, 0]])], stroke(bar('art'), 10));
    expect(out).toHaveLength(1);
    expect(box(out)).toEqual({ x0: 0, y0: -5, x1: 200, y1: 5 });
  });
  test('bent round a corner, the art stays on the path', () => {
    const path = [[0, 0], [100, 0], [100, 100]] as [number, number][];
    const out = artShapes([line(path)], stroke(bar('art'), 10));
    const poly = path.map(([x, y]) => ({ x, y }));
    // Inside the ribbon (miter corner ≤ √2 · half width), never far off.
    for (const p of pts(out)) expect(distToPoly(p, poly)).toBeLessThan(5 * 1.5);
  });
  test('flip mirrors it across the path', () => {
    const tri: StrokeArt = { id: 't', name: 'T', kind: 'art', shapes: [{ subpaths: [line([[0, -5], [20, -5], [0, 5]], true)], fill: { color: [0, 0, 0], opacity: 1 } }], w: 20, h: 10 };
    const up = artShapes([line([[0, 0], [100, 0]])], stroke(tri, 10));
    const down = artShapes([line([[0, 0], [100, 0]])], stroke({ ...tri, flip: true }, 10));
    const yAtEnd = (s: PathSpec[]) => pts(s).filter((p) => p.x > 99).map((p) => Math.round(p.y));
    expect(yAtEnd(up)).toEqual([-5]);
    expect(yAtEnd(down)).toEqual([5]);
  });
  test('the width profile thins it', () => {
    const out = artShapes([line([[0, 0], [100, 0]])], stroke(bar('art'), 10, { widths: [{ t: 0, w: 1 }, { t: 1, w: 0.2 }] }));
    const end = pts(out).filter((p) => p.x > 99.5);
    expect(Math.max(...end.map((p) => Math.abs(p.y)))).toBeCloseTo(1, 1);
  });
});

describe('pattern brush (tiles)', () => {
  test('a whole number of tiles, each stretched to fit', () => {
    // Tile 20 × (10/10) = 20 long; 205 / 20 = 10.25 → 10 tiles of 20.5.
    const out = artShapes([line([[0, 0], [205, 0]])], stroke(bar('pattern'), 10));
    expect(out).toHaveLength(10);
    expect(box([out[3]])).toEqual({ x0: 61.5, y0: -5, x1: 82, y1: 5 });
  });
  test('a closed path wraps round with no gap', () => {
    const out = artShapes([line([[0, 0], [100, 0], [100, 100], [0, 100]], true)], stroke(bar('pattern'), 10));
    expect(out).toHaveLength(20);
  });
});

describe('scatter brush (copies)', () => {
  test('copies along the path, rigid, one at each end of an open path', () => {
    const out = artShapes([line([[0, 0], [100, 0]])], stroke(bar('scatter', { spacing: 2.5 }), 10));
    // Step 20 × 2.5 = 50 → copies at 0, 50, 100.
    expect(out).toHaveLength(3);
    expect(box([out[1]])).toEqual({ x0: 40, y0: -5, x1: 60, y1: 5 });
  });
  test('the same seed draws the same; scatter moves copies off the path', () => {
    const s = stroke(bar('scatter', { spacing: 2, scatter: 2, sizeJitter: 0.5, turn: 45 }), 10);
    const a = artShapes([line([[0, 0], [400, 0]])], s);
    const b = artShapes([line([[0, 0], [400, 0]])], s);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const c = artShapes([line([[0, 0], [400, 0]])], { ...s, seed: 8 });
    expect(JSON.stringify(c)).not.toBe(JSON.stringify(a));
    expect(Math.max(...pts(a).map((p) => Math.abs(p.y)))).toBeGreaterThan(6);
  });
  test('upright copies do not turn with the path', () => {
    const out = artShapes([line([[0, 0], [0, 100]])], stroke(bar('scatter', { upright: true, spacing: 5 }), 10));
    expect(box([out[0]])).toEqual({ x0: -10, y0: -5, x1: 10, y1: 5 });
    const turned = artShapes([line([[0, 0], [0, 100]])], stroke(bar('scatter', { spacing: 5 }), 10));
    expect(box([turned[0]])).toEqual({ x0: -5, y0: -10, x1: 5, y1: 10 });
  });
  test('a very long path is capped', () => {
    const out = artShapes([line([[0, 0], [1e6, 0]])], stroke(bar('scatter', { spacing: 0.1 }), 10));
    expect(out.length).toBe(MAX_ART_COPIES);
  });
});

describe('colour', () => {
  test('Tints: black becomes the stroke colour, white stays white', () => {
    const art: StrokeArt = { ...bar('art'), shapes: [rect(0, -5, 10, 10, [0, 0, 0]), rect(10, -5, 10, 10, [1, 1, 1])], colorize: 'tint' };
    const out = artShapes([line([[0, 0], [100, 0]])], stroke(art, 10, { color: [0, 0, 1] }));
    expect(out[0].fill?.color).toEqual([0, 0, 1]);
    expect(out[1].fill?.color).toEqual([1, 1, 1]);
    const own = artShapes([line([[0, 0], [100, 0]])], stroke({ ...art, colorize: undefined }, 10, { color: [0, 0, 1] }));
    expect(own[0].fill?.color).toEqual([0, 0, 0]);
  });
});

describe('drawing a shape with a brush stroke', () => {
  const shape = (art: StrokeArt, extra: Partial<PathStrokeStyle> = {}): PathSpec => ({ subpaths: [line([[0, 0], [200, 0]])], stroke: stroke(art, 10, extra) });

  test('paintsOf gives the art, not a line; a plain stroke is untouched', () => {
    const s = shape(bar('pattern'));
    const parts = paintsOf(s);
    expect(parts).toHaveLength(10);
    expect(parts.every((p) => isArtPart(p) && !p.stroke)).toBe(true);
    const plain: PathSpec = { subpaths: [line([[0, 0], [10, 0]])], stroke: { kind: 'plain', brushId: 'p', size: 2, color: [0, 0, 0], opacity: 1 } };
    expect(paintsOf(plain)[0]).toBe(plain);
  });
  test('a Brush (textured) stroke ignores art', () => {
    expect(hasArt({ ...stroke(bar('art')), kind: 'brush' })).toBe(false);
  });
  test('a fill stays under the art', () => {
    const s: PathSpec = { subpaths: [line([[0, 0], [100, 0], [100, 100]], true)], fill: { color: [0, 1, 0], opacity: 1 }, stroke: stroke(bar('art')) };
    const parts = paintsOf(s);
    expect(parts[0].fill?.color).toEqual([0, 1, 0]);
    expect(isArtPart(parts[0])).toBe(false);
    expect(isArtPart(parts[1])).toBe(true);
  });
  test('a translucent stroke draws its art as one group', () => {
    const groups = paintGroups(paintsOf(shape(bar('pattern'), { opacity: 0.5 })));
    expect(groups).toHaveLength(1);
    const g = groups[0] as { group: PathSpec[]; opacity: number };
    expect(g.group).toHaveLength(10);
    expect(g.opacity).toBe(0.5);
  });
  test('bounds take in scattered copies', () => {
    const s = shape(bar('scatter', { scatter: 4, spacing: 3 }));
    const b = vectorSpecBounds(s)!;
    const drawn = box(artParts(s));
    expect(b.y).toBeLessThanOrEqual(drawn.y0);
    expect(b.y + b.height).toBeGreaterThanOrEqual(drawn.y1);
  });
  test('scaling the shape scales the art with it', () => {
    const s = shape(bar('art'));
    const big = affinePathSpec(s, { a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 });
    expect(box(paintsOf(big))).toEqual({ x0: 0, y0: -10, x1: 400, y1: 10 });
  });
  test('Expand makes the art real shapes', () => {
    const s = shape(bar('pattern'));
    expect(canExpand(s)).toBe(true);
    const out = expandAppearance(s);
    expect(out).toHaveLength(10);
    expect(out.every((p) => p.fill && !p.stroke)).toBe(true);
  });
});

describe('built-in brushes', () => {
  test('each is well-formed, ids unique, and draws on a curve', async () => {
    const { ART_BRUSH_PRESETS } = await import('./art-brush-presets');
    expect(new Set(ART_BRUSH_PRESETS.map((b) => b.id)).size).toBe(ART_BRUSH_PRESETS.length);
    const curve = { closed: false, anchors: [{ x: 0, y: 0, kind: 'smooth' as const, outX: 60, outY: -80 }, { x: 200, y: 0, kind: 'smooth' as const, inX: -60, inY: 80 }] };
    for (const b of ART_BRUSH_PRESETS) {
      expect(sanitizeArt(b)).toEqual(b);
      const out = artShapes([curve], stroke(b, 12));
      expect(out.length).toBeGreaterThan(0);
      for (const p of pts(out)) expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
    }
  });
});
