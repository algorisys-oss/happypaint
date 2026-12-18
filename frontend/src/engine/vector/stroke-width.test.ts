import { describe, expect, it } from 'bun:test';
import { pathSpecsBounds, type PathSpec } from '../stroke/bezier-path';
import { specHit } from './hit-test';
import { outlineStrokeSpecs } from './offset';
import { area } from './pathfinder';
import { cleanWidths, hasWidths, locateOnStroke, maxWidthMul, pointAlong, removeWidthPoint, setWidthPoint, widthAt, widthOutline, widthRings, widthStrokeAsFill, WIDTH_PROFILES, withWidths } from './stroke-width';
import { drawVectorSpecs, vectorSpecBounds } from './vector-paths';
import { pathElement } from '../../storage/svg-export';
import { expectWithinBudget } from '../../../test-support/timing-budget';

const line = (widths?: { t: number; w: number }[], extra: Partial<PathSpec['stroke'] & object> = {}): PathSpec => ({
  subpaths: [{ closed: false, anchors: [{ x: 0, y: 0, kind: 'corner' }, { x: 200, y: 0, kind: 'corner' }] }],
  stroke: { kind: 'plain', size: 20, color: [0, 0, 1], opacity: 1, cap: 'butt', ...(widths ? { widths } : {}), ...extra } as PathSpec['stroke'],
});

describe('profile maths', () => {
  it('eases between points and holds past the ends', () => {
    const ws = [{ t: 0.2, w: 0 }, { t: 0.8, w: 2 }];
    expect(widthAt(ws, 0)).toBe(0);
    expect(widthAt(ws, 1)).toBe(2);
    expect(widthAt(ws, 0.5)).toBeCloseTo(1, 9); // the middle of a smoothstep
    expect(widthAt(ws, 0.35)).toBeLessThan(0.5); // eased: slow start
  });
  it('cleanWidths sorts, clamps, dedupes, and drops an even profile', () => {
    expect(cleanWidths([{ t: 0.9, w: 50 }, { t: -1, w: -2 }, { t: NaN, w: 1 }, { t: 0.9, w: 3 }])).toEqual([{ t: 0, w: 0 }, { t: 0.9, w: 20 }]);
    expect(cleanWidths([{ t: 0, w: 1 }, { t: 1, w: 1 }])).toBeUndefined();
    expect(cleanWidths('junk')).toBeUndefined();
  });
  it('brush strokes ignore widths', () => {
    const s = line([{ t: 0, w: 0 }]);
    expect(hasWidths(s.stroke)).toBe(true);
    expect(hasWidths({ ...s.stroke!, kind: 'brush' } as PathSpec['stroke'])).toBe(false);
  });
});

describe('outline', () => {
  it('an even profile matches the plain stroke area (200 × 20)', () => {
    const a = area(widthOutline(line([{ t: 0, w: 1 }, { t: 0.5, w: 1.0000001 }]))!);
    expect(a).toBeCloseTo(4000, 0);
  });
  it('a taper to a point halves the area (a triangle)', () => {
    const a = area(widthOutline(line([{ t: 0, w: 1 }, { t: 1, w: 0 }]))!);
    // Eased, not linear: ∫(1 − smoothstep) = ½ exactly.
    expect(Math.abs(a - 2000)).toBeLessThan(20);
  });
  it('every piece is wound the same way (so nonzero = union)', () => {
    const spec: PathSpec = {
      subpaths: [{ closed: false, anchors: [{ x: 0, y: 0, kind: 'corner' }, { x: 100, y: 0, kind: 'corner', outX: 50, outY: 80 }, { x: 0, y: 80, kind: 'corner' }] }],
      stroke: { kind: 'plain', size: 16, color: [0, 0, 0], opacity: 1, join: 'miter', widths: WIDTH_PROFILES.bulge.widths },
    };
    const rings = widthRings(spec);
    expect(rings.length).toBeGreaterThan(10);
    for (const r of rings) {
      let s2 = 0;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) s2 += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
      expect(s2).toBeGreaterThan(0);
    }
  });
  it('dashes are followed', () => {
    const a = area(widthOutline(line(WIDTH_PROFILES.uniform.widths ?? [{ t: 0, w: 1 }, { t: 1, w: 1.0000001 }], { dash: [20, 20] }))!);
    expect(a).toBeCloseTo(2000, -1); // half the length is on
  });
});

describe('what reads it', () => {
  it('hit-testing follows the width', () => {
    const s = line([{ t: 0, w: 0 }, { t: 1, w: 4 }]); // 0 → 40 px half-width
    expect(specHit(s, { x: 5, y: 8 }, 0)).toBe(false); // thin end
    expect(specHit(s, { x: 195, y: 30 }, 0)).toBe(true); // wide end
  });
  it('bounds grow to the widest point', () => {
    const s = line([{ t: 0, w: 1 }, { t: 1, w: 3 }]);
    expect(maxWidthMul(s.stroke)).toBe(3);
    expect(pathSpecsBounds([s])!.height).toBeCloseTo(60, 6);
    expect(vectorSpecBounds(s)!.height).toBeGreaterThanOrEqual(60);
  });
  it('the canvas fills it (nonzero) instead of stroking', () => {
    const calls: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (_t, k) => (typeof k === 'string' && ['beginPath', 'moveTo', 'lineTo', 'closePath', 'fill', 'stroke', 'setLineDash', 'bezierCurveTo'].includes(k) ? (...a: unknown[]) => calls.push(`${k}${k === 'fill' ? `:${a[0]}` : ''}`) : undefined),
      set: () => true,
    });
    drawVectorSpecs(ctx as never, [line([{ t: 0, w: 0 }, { t: 1, w: 1 }])]);
    expect(calls).toContain('fill:nonzero');
    expect(calls).not.toContain('stroke');
  });
  it('Outline Stroke and SVG export give the filled outline', () => {
    const s = line([{ t: 0, w: 0 }, { t: 1, w: 1 }]);
    const o = outlineStrokeSpecs(s);
    expect(o.failed).toBe(false);
    expect(o.specs.length).toBe(1);
    expect(o.specs[0].fill?.color).toEqual([0, 0, 1]);
    const svg = pathElement(s);
    expect(svg).toContain('fill="#0000ff"');
    expect(svg).not.toContain('stroke-width');
    expect(widthStrokeAsFill(line())).toBeNull();
    // A long thin taper keeps its shape (the refit alone flattens it away).
    const lens = widthStrokeAsFill(line([{ t: 0, w: 0 }, { t: 0.5, w: 1 }, { t: 1, w: 0 }]))!;
    expect(lens.subpaths.length).toBe(1);
    // ∫ 2r ds = 2000; the discs' hull reaches a little past the straight strip.
    expect(Math.abs(area(widthOutline(line([{ t: 0, w: 0 }, { t: 0.5, w: 1 }, { t: 1, w: 0 }]))!) - 2000)).toBeLessThan(25);
    expect(lens.subpaths[0].anchors.length).toBeGreaterThan(10);
  });
});

describe('editing', () => {
  it('locate and point-along agree', () => {
    const s = line();
    const spot = locateOnStroke(s, { x: 50, y: 7 })!;
    expect(spot.t).toBeCloseTo(0.25, 9);
    expect(spot.dist).toBeCloseTo(7, 9);
    expect(pointAlong(s, 0, 0.25)!.point.x).toBeCloseTo(50, 9);
  });
  it('set / remove points; an even result drops the profile', () => {
    let st = setWidthPoint(line().stroke!, 0.5, 2);
    expect(st.widths).toEqual([{ t: 0, w: 1 }, { t: 0.5, w: 2 }, { t: 1, w: 1 }]);
    st = setWidthPoint(st, 0.5, 3);
    expect(st.widths![1]).toEqual({ t: 0.5, w: 3 });
    st = removeWidthPoint(st, 1);
    expect(st.widths).toBeUndefined();
    expect('widths' in withWidths(st, undefined)).toBe(false);
  });
});

describe('performance', () => {
  it('500 curved width strokes build their pieces in well under a frame each', () => {
    const specs: PathSpec[] = Array.from({ length: 500 }, (_, i) => ({
      subpaths: [{ closed: false, anchors: [{ x: i, y: 0, kind: 'smooth', outX: 80, outY: 0 }, { x: i + 300, y: 200, kind: 'smooth', inX: -80, inY: 0, outX: 80, outY: 0 }, { x: i + 600, y: 0, kind: 'smooth', inX: -80, inY: 0 }] }],
      stroke: { kind: 'plain', size: 12, color: [0, 0, 0], opacity: 1, widths: WIDTH_PROFILES['taper-both'].widths },
    }));
    let best = Infinity;
    for (let k = 0; k < 3; k++) {
      const t0 = performance.now();
      for (const s of specs) widthRings(s);
      best = Math.min(best, performance.now() - t0);
    }
    expectWithinBudget('width outline', best, 500); // ~0.3 ms a stroke quiet
  });
});
