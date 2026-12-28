import { describe, expect, test } from 'bun:test';
import { affinePathSpec, type PathPattern, type PathSpec } from '../stroke/bezier-path';
import {
  anyPattern,
  hasPattern,
  MAX_PATTERN_TILES,
  patternArt,
  patternFromShapes,
  patternTiles,
  placementOf,
  placementTransform,
  sanitizePathPattern,
  sanitizePatternDef,
  sanitizePatternList,
  tileRange,
  withPatternFill,
  withPlacement,
  type PatternDef,
} from './pattern-fill';
import { expandPatternFill } from './pattern-expand';
import { PATTERN_PRESETS } from './pattern-presets';
import { fillKindOf, withFillKind } from './gradient';
import { canExpand } from './appearance';
import { area, specArea } from './pathfinder';
import { clonePathSpec, translateObjectSpecs } from '../object-specs';
import { recolorSpec } from '../../state/vector-style-store';
import { pathElement, type DefineGradient } from '../../storage/svg-export';

type Rgb = [number, number, number];
const rect = (x: number, y: number, w: number, h: number, rgb: Rgb = [0, 0, 0]): PathSpec => ({
  subpaths: [{ closed: true, anchors: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([a, b]) => ({ x: a, y: b, kind: 'corner' as const })) }],
  fill: { color: rgb, opacity: 1 },
});
/** A 10 × 10 cell with a 5 × 5 square in its top-left corner: a quarter of
 *  any whole number of cells is covered. */
const quarter: PatternDef = { id: 'p', name: 'Quarter', w: 10, h: 10, shapes: [rect(0, 0, 5, 5)] };
const ident = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
const filled = (def: PatternDef = quarter, transform = ident, extra: Partial<PathSpec> = {}): PathSpec => ({
  ...rect(0, 0, 40, 40, [1, 0, 0]),
  fill: { color: [1, 0, 0], opacity: 1, pattern: { ...def, transform } },
  ...extra,
});

describe('sanitize', () => {
  test('keeps a good pattern and drops nested patterns, brushes and marks', () => {
    const nested: PathSpec = { ...rect(0, 0, 4, 4), fill: { color: [0, 0, 0], opacity: 1, swatch: 's1', pattern: { ...quarter, transform: ident } } };
    const lined: PathSpec = {
      subpaths: rect(0, 0, 4, 4).subpaths,
      stroke: { kind: 'plain', brushId: 'plain', size: 1, color: [0, 0, 0], opacity: 1, art: { id: 'a', name: 'A', kind: 'art', shapes: [], w: 1, h: 1 }, startHead: { kind: 'arrow' } } as PathSpec['stroke'],
    };
    const p = sanitizePatternDef({ id: 'x', name: '  Mine  ', w: 10, h: 10, shapes: [nested, lined, { bogus: true }], colorize: 'tint' })!;
    expect(p.name).toBe('Mine');
    expect(p.shapes.length).toBe(2);
    expect(p.shapes[0].fill!.pattern).toBeUndefined();
    expect(p.shapes[0].fill!.swatch).toBeUndefined();
    expect(p.shapes[1].stroke!.art).toBeUndefined();
    expect(p.shapes[1].stroke!.startHead).toBeUndefined();
    expect(p.colorize).toBe('tint');
  });

  test('rejects no size, no shapes, or a bad transform', () => {
    expect(sanitizePatternDef({ w: 0, h: 10, shapes: [rect(0, 0, 1, 1)] })).toBeNull();
    expect(sanitizePatternDef({ w: 10, h: 10, shapes: [] })).toBeNull();
    expect(sanitizePathPattern({ ...quarter, transform: { a: 1, b: 0, c: 0, d: 1, e: NaN, f: 0 } })).toBeNull();
    expect(sanitizePathPattern({ ...quarter, transform: ident })!.transform).toEqual(ident);
  });

  test('a list keeps the first of each id', () => {
    const l = sanitizePatternList([quarter, { ...quarter, name: 'Again' }, { ...quarter, id: 'q' }, null]);
    expect(l.map((p) => `${p.id}:${p.name}`)).toEqual(['p:Quarter', 'q:Quarter']);
  });

  test('hasPattern needs shapes, a size and an invertible map', () => {
    expect(hasPattern(filled().fill)).toBe(true);
    expect(hasPattern({ color: [0, 0, 0], opacity: 1 })).toBe(false);
    expect(hasPattern(filled(quarter, { a: 0, b: 0, c: 0, d: 0, e: 0, f: 0 }).fill)).toBe(false);
    expect(anyPattern({ ...rect(0, 0, 1, 1), appearance: [{ kind: 'fill', fill: filled().fill! }] } as PathSpec)).toBe(true);
  });
});

describe('placement', () => {
  test('scale, angle and offset round trip', () => {
    const t = placementTransform({ scale: 2, angle: 30, x: 5, y: -3 });
    const p = placementOf(t);
    expect(p.scale).toBeCloseTo(2, 9);
    expect(p.angle).toBeCloseTo(30, 9);
    expect(p.x).toBe(5);
    expect(p.y).toBe(-3);
  });

  test('a patch changes only what it names, and a mirror stays mirrored', () => {
    const f = filled(quarter, { a: -1, b: 0, c: 0, d: 1, e: 4, f: 0 }).fill as Parameters<typeof withPlacement>[0];
    const next = withPlacement(f, { scale: 3 }).pattern!.transform;
    expect(next.a * next.d - next.b * next.c).toBeCloseTo(-9, 9);
    expect(next.e).toBe(4);
  });

  test('scale is clamped', () => {
    expect(placementOf(placementTransform({ scale: 1000, angle: 0, x: 0, y: 0 })).scale).toBeCloseTo(20, 9);
  });
});

describe('fill kind', () => {
  test('Pattern takes the given pattern on the origin, in the fill colour; Solid drops it', () => {
    const s = withFillKind(rect(0, 0, 40, 40, [0, 0, 1]), 'pattern', [1, 0, 0], [0, 0, 0], quarter);
    expect(fillKindOf(s)).toBe('pattern');
    expect(s.fill!.color).toEqual([0, 0, 1]);
    expect(s.fill!.pattern!.transform).toEqual(ident);
    const solid = withFillKind(s, 'solid', [1, 0, 0], [0, 0, 0]);
    expect(fillKindOf(solid)).toBe('solid');
    expect(solid.fill!.pattern).toBeUndefined();
    // Already a pattern: unchanged.
    expect(withFillKind(s, 'pattern', [1, 0, 0], [0, 0, 0], PATTERN_PRESETS[1])).toBe(s);
  });

  test('another pattern keeps the placement, and drops a gradient', () => {
    const t = placementTransform({ scale: 2, angle: 45, x: 3, y: 4 });
    const s = withPatternFill(filled(quarter, t), PATTERN_PRESETS[0], [0, 0, 0]);
    expect(s.fill!.pattern!.id).toBe(PATTERN_PRESETS[0].id);
    expect(s.fill!.pattern!.transform).toEqual(t);
    const g = withPatternFill({ ...rect(0, 0, 1, 1), fill: { color: [0, 1, 0], opacity: 0.5, gradient: { kind: 'linear', transform: ident, stops: [{ offset: 0, color: [0, 1, 0], opacity: 1 }] } } }, quarter, [0, 0, 0]);
    expect(g.fill!.gradient).toBeUndefined();
    expect(g.fill!.opacity).toBe(0.5);
  });

  test('Recolour keeps the pattern', () => {
    const r = recolorSpec(filled(), undefined, [0, 1, 0]);
    expect(r.fill!.color).toEqual([0, 1, 0]);
    expect(r.fill!.pattern!.id).toBe('p');
  });
});

describe('tiles', () => {
  test('the tiles over a box, on whole cells', () => {
    const p = filled().fill!.pattern!;
    const r = tileRange(p, { x: 0, y: 0, width: 40, height: 40 })!;
    expect([r.i0, r.i1, r.j0, r.j1]).toEqual([0, 4, 0, 4]);
    const off = tileRange(p, { x: 3, y: 3, width: 10, height: 10 })!;
    expect([off.i0, off.i1, off.j0, off.j1, off.count]).toEqual([0, 1, 0, 1, 4]);
  });

  test('too many tiles is null', () => {
    const tiny = placementTransform({ scale: 0.05, angle: 0, x: 0, y: 0 });
    const p: PathPattern = { ...quarter, transform: tiny };
    expect(tileRange(p, { x: 0, y: 0, width: 4000, height: 4000 })).toBeNull();
    expect(MAX_PATTERN_TILES).toBeGreaterThan(100);
  });

  test('tiles in document space follow the placement', () => {
    const spec = filled(quarter, placementTransform({ scale: 2, angle: 0, x: 0, y: 0 }));
    const tiles = patternTiles(spec.fill as Parameters<typeof patternTiles>[0], { x: 0, y: 0, width: 40, height: 40 })!;
    expect(tiles.length).toBe(9); // 20 px cells over 0..40: i, j in 0..2
    const t11 = tiles.find((t) => t.cell[0].x === 20 && t.cell[0].y === 20)!;
    expect(t11.cell[2]).toEqual({ x: 40, y: 40 });
    const a = t11.shapes[0].subpaths[0].anchors;
    expect([a[0].x, a[0].y, a[2].x, a[2].y]).toEqual([20, 20, 30, 30]);
  });

  test('a tinting pattern takes the fill colour; its own colours stay otherwise', () => {
    const p: PathPattern = { ...quarter, colorize: 'tint', transform: ident };
    expect(patternArt(p, [0, 0.5, 1])[0].fill!.color).toEqual([0, 0.5, 1]);
    expect(patternArt({ ...p, colorize: undefined }, [0, 0.5, 1])[0].fill!.color).toEqual([0, 0, 0]);
  });
});

describe('moving the shape takes the pattern along', () => {
  test('affinePathSpec composes the placement', () => {
    const m = { a: 2, b: 0, c: 0, d: 2, e: 10, f: 5 };
    const t = affinePathSpec(filled(), m).fill!.pattern!.transform;
    expect(t).toEqual({ a: 2, b: 0, c: 0, d: 2, e: 10, f: 5 });
  });

  test('a clone is deep, and translating a copy moves its pattern', () => {
    const s = filled();
    const c = clonePathSpec(s);
    expect(c.fill!.pattern).toEqual(s.fill!.pattern!);
    expect(c.fill!.pattern).not.toBe(s.fill!.pattern);
    const moved = translateObjectSpecs({ paths: [s] }, 7, 3).paths![0];
    expect(moved.fill!.pattern!.transform.e).toBe(7);
    expect(moved.fill!.pattern!.transform.f).toBe(3);
    expect(s.fill!.pattern!.transform.e).toBe(0);
  });
});

describe('Expand', () => {
  test('the tiles become shapes cut to the shape: a quarter of the area', () => {
    // 40 × 40 at the origin, 10 px cells: 16 whole cells, a 5 × 5 square in each.
    const r = expandPatternFill(filled())!;
    expect(r.failed).toBe(false);
    expect(r.specs.length).toBe(16);
    const total = r.specs.reduce((n, s) => n + area(specArea(s)), 0);
    expect(total).toBeCloseTo(400, 3);
    expect(canExpand(filled())).toBe(true);
  });

  test('cut at the shape edge, at the fill opacity, with the shape line on top', () => {
    const spec: PathSpec = {
      ...filled(),
      subpaths: rect(2, 2, 10, 10).subpaths,
      fill: { ...filled().fill!, opacity: 0.5 },
      stroke: { kind: 'plain', brushId: 'plain', size: 2, color: [0, 0, 0], opacity: 1 },
      id: 'keep',
    };
    const r = expandPatternFill(spec)!;
    // Squares at (0,0)–(5,5) and (10,10)–(15,15): cut to (2,2)–(12,12)
    // that leaves 3 × 3 and 2 × 2; (10,0) and (0,10) give 2 × 3 = 6 each.
    const fills = r.specs.filter((s) => s.fill);
    expect(fills.reduce((n, s) => n + area(specArea(s)), 0)).toBeCloseTo(9 + 4 + 6 + 6, 3);
    expect(fills.every((s) => s.fill!.opacity === 0.5)).toBe(true);
    const top = r.specs[r.specs.length - 1];
    expect(top.fill).toBeUndefined();
    expect(top.stroke!.size).toBe(2);
    expect(top.id).toBe('keep');
  });

  test('a tile line is outlined before it is cut', () => {
    const lines: PatternDef = {
      id: 'l',
      name: 'L',
      w: 10,
      h: 10,
      shapes: [{ subpaths: [{ closed: false, anchors: [{ x: 0, y: 5, kind: 'corner' }, { x: 10, y: 5, kind: 'corner' }] }], stroke: { kind: 'plain', brushId: 'plain', size: 2, color: [0, 0, 0], opacity: 1, cap: 'butt' } }],
    };
    const r = expandPatternFill(filled(lines))!;
    // Four rows of 2 px bands across 40 px: 4 × 4 pieces, 20 px² each.
    expect(r.specs.reduce((n, s) => n + area(specArea(s)), 0)).toBeCloseTo(4 * 40 * 2, 1);
    expect(r.specs.every((s) => !!s.fill && !s.stroke)).toBe(true);
  });

  test('too fine to expand', () => {
    expect(expandPatternFill(filled(quarter, placementTransform({ scale: 0.05, angle: 0, x: 0, y: 0 }), { subpaths: rect(0, 0, 2000, 2000).subpaths }))!.tooMany).toBe(true);
    expect(expandPatternFill(rect(0, 0, 4, 4))).toBeNull();
  });
});

describe('New Pattern', () => {
  test('the shapes moved into a cell their size, plus the gap', () => {
    const def = patternFromShapes([rect(30, 40, 10, 6), rect(42, 40, 4, 4, [1, 0, 0])], 'P', 'p-1', 2)!;
    expect(def.w).toBe(18);
    expect(def.h).toBe(8);
    const a = def.shapes[0].subpaths[0].anchors[0];
    expect([a.x, a.y]).toEqual([0, 0]);
    expect(def.shapes[1].fill!.color).toEqual([1, 0, 0]);
    expect(patternFromShapes([{ subpaths: rect(0, 0, 1, 1).subpaths }], 'P', 'p', 0)).toBeNull();
  });
});

describe('SVG', () => {
  test('a pattern fill is a <pattern> in user space with our transform', () => {
    const defs: string[] = [];
    const define: DefineGradient = () => 'g';
    define.pattern = (p, color) => {
      defs.push(`${p.id}:${color.join(',')}`);
      return 'pattern1';
    };
    const el = pathElement(filled(quarter, placementTransform({ scale: 2, angle: 0, x: 3, y: 4 })), define);
    expect(el).toContain('fill="url(#pattern1)"');
    expect(defs).toEqual(['p:1,0,0']);
    // Without the definer: its colour.
    expect(pathElement(filled())).toContain('fill="#ff0000"');
  });
});

describe('presets', () => {
  test('well-formed, unique, tinting, art inside a sane cell', () => {
    const ids = new Set<string>();
    for (const p of PATTERN_PRESETS) {
      expect(sanitizePatternDef(p)).toEqual(p);
      expect(ids.has(p.id)).toBe(false);
      ids.add(p.id);
      expect(p.colorize).toBe('tint');
      expect(p.w).toBeGreaterThan(0);
      expect(p.h).toBeGreaterThan(0);
    }
    expect(PATTERN_PRESETS.length).toBe(8);
  });

  test('Checks fills half of a whole number of cells', () => {
    const checks = PATTERN_PRESETS.find((p) => p.id === 'builtin:checks')!;
    const r = expandPatternFill({ ...rect(0, 0, 40, 40), fill: { color: [0, 0, 0], opacity: 1, pattern: { ...checks, transform: ident } } })!;
    expect(r.specs.reduce((n, s) => n + area(specArea(s)), 0)).toBeCloseTo(800, 3);
  });
});

describe('preset joints', () => {
  test('Grid and Bricks fill where their lines cross (non-zero, no even-odd hole)', () => {
    // Overlaps of 1.5 × 1.5: Grid's two lines cross once; Bricks' head joints
    // meet the row joints twice. The union counts each overlap once (even-odd
    // would take it out twice).
    for (const [id, overlaps] of [['builtin:grid', 1], ['builtin:bricks', 2]] as const) {
      const p = PATTERN_PRESETS.find((x) => x.id === id)!;
      const s = p.shapes[0];
      expect(s.fillRule).toBe('nonzero');
      const sum = s.subpaths.reduce((n, sp) => n + area(specArea({ subpaths: [sp] })), 0);
      expect(area(specArea(s))).toBeCloseTo(sum - overlaps * 2.25, 6);
      expect(area(specArea({ ...s, fillRule: 'evenodd' }))).toBeCloseTo(sum - 2 * overlaps * 2.25, 6);
    }
  });
});
