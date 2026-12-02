import { describe, expect, test } from 'bun:test';
import { affinePathSpec, type PathSpec } from '../stroke/bezier-path';
import { aimGradient, aimSpecGradient, defaultGradient, fillKindOf, gradientHandles, gradientParam, gradientSampler, invertAffine, linearStops, normalizeStops, periodicStops, recolorGradient, sampleStops, spreadT, withFillKind } from './gradient';

/**
 * Gradient fills. What these pin: the stops interpolate and pad at both ends;
 * linear is constant across its direction; radial grows with distance from
 * the centre; the inverse is exact; a shape's affine map carries its gradient
 * exactly (a scaled shape samples the same colour at the mapped point); the
 * default gradients span the box; bad stops are tidied.
 */

const bw = defaultGradient('linear', { x: 0, y: 0, width: 100, height: 50 }, [0, 0, 0], [1, 1, 1]);

describe('stops', () => {
  test('interpolate between, pad outside', () => {
    expect(sampleStops(bw.stops, 0.25)).toEqual([0.25, 0.25, 0.25, 1]);
    expect(sampleStops(bw.stops, -3)).toEqual([0, 0, 0, 1]);
    expect(sampleStops(bw.stops, 7)).toEqual([1, 1, 1, 1]);
  });
  test('normalize: clamp, never decrease, never empty', () => {
    const s = normalizeStops([
      { offset: 0.5, color: [1, 0, 0], opacity: 2 },
      { offset: 0.2, color: [0, 1, 0], opacity: 1 },
    ]);
    expect(s.map((x) => x.offset)).toEqual([0.5, 0.5]);
    expect(s[0].opacity).toBe(1);
    expect(normalizeStops([]).length).toBe(1);
  });
});

describe('sampling', () => {
  test('linear: along x, constant along y', () => {
    const at = gradientSampler(bw);
    expect(at(50, 0)[0]).toBeCloseTo(0.5, 9);
    expect(at(50, 40)[0]).toBeCloseTo(0.5, 9);
    expect(at(-20, 25)[0]).toBe(0);
    expect(at(140, 25)[0]).toBe(1);
  });
  test('radial: by distance from the centre', () => {
    const g = defaultGradient('radial', { x: 0, y: 0, width: 100, height: 100 }, [0, 0, 0], [1, 1, 1]);
    const at = gradientSampler(g);
    expect(at(50, 50)[0]).toBeCloseTo(0, 9);
    expect(at(75, 50)[0]).toBeCloseTo(0.5, 9);
    expect(at(50, 75)[0]).toBeCloseTo(0.5, 9);
  });
  test('the inverse is exact; a flat map has none', () => {
    const m = { a: 2, b: 1, c: -0.5, d: 3, e: 10, f: -4 };
    const inv = invertAffine(m)!;
    const x = 7, y = 9;
    const px = m.a * x + m.c * y + m.e;
    const py = m.b * x + m.d * y + m.f;
    expect(inv.a * px + inv.c * py + inv.e).toBeCloseTo(x, 9);
    expect(inv.b * px + inv.d * py + inv.f).toBeCloseTo(y, 9);
    expect(invertAffine({ a: 1, b: 2, c: 2, d: 4, e: 0, f: 0 })).toBeNull();
  });
});

describe('placing', () => {
  test('aim and handles round-trip', () => {
    const g = { ...bw, transform: aimGradient({ x: 10, y: 20 }, { x: 40, y: 60 }) };
    expect(gradientHandles(g)).toEqual({ start: { x: 10, y: 20 }, end: { x: 40, y: 60 } });
    expect(gradientSampler(g)(25, 40)[0]).toBeCloseTo(0.5, 9);
  });
  test('a shape map carries the gradient exactly (non-uniform scale and shear)', () => {
    const spec: PathSpec = {
      subpaths: [{ closed: true, anchors: [{ x: 0, y: 0, kind: 'corner' }, { x: 100, y: 0, kind: 'corner' }, { x: 100, y: 50, kind: 'corner' }] }],
      fill: { color: [0, 0, 0], opacity: 1, gradient: defaultGradient('radial', { x: 0, y: 0, width: 100, height: 50 }, [0, 0, 0], [1, 1, 1]) },
    };
    const m = { a: 3, b: 0.4, c: 0.7, d: 0.5, e: 20, f: 30 };
    const moved = affinePathSpec(spec, m);
    const before = gradientSampler(spec.fill!.gradient!);
    const after = gradientSampler(moved.fill!.gradient!);
    for (const [x, y] of [[10, 10], [60, 20], [90, 45]]) {
      expect(after(m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f)[0]).toBeCloseTo(before(x, y)[0], 9);
    }
    expect(spec.fill!.gradient!.transform.e).toBe(50); // the input is untouched
  });
});

describe('fill kinds', () => {
  const sq: PathSpec = {
    subpaths: [{ closed: true, anchors: [{ x: 0, y: 0, kind: 'corner' }, { x: 100, y: 0, kind: 'corner' }, { x: 100, y: 100, kind: 'corner' }, { x: 0, y: 100, kind: 'corner' }] }],
    fill: { color: [1, 0, 0], opacity: 0.8 },
  };
  test('solid → linear over the box, opacity kept; → radial keeps colours, centred; → solid; → none', () => {
    const lin = withFillKind(sq, 'linear', [0, 0, 0], [1, 1, 1]);
    expect(fillKindOf(lin)).toBe('linear');
    expect(lin.fill!.opacity).toBe(0.8);
    expect(gradientHandles(lin.fill!.gradient!)).toEqual({ start: { x: 0, y: 50 }, end: { x: 100, y: 50 } });
    const rad = withFillKind(lin, 'radial', [0, 1, 0], [0, 1, 0]);
    expect(rad.fill!.gradient!.stops).toEqual(lin.fill!.gradient!.stops);
    expect(gradientHandles(rad.fill!.gradient!).start).toEqual({ x: 50, y: 50 }); // centred afresh
    expect(withFillKind(rad, 'radial', [0, 0, 0], [0, 0, 0])).toBe(rad);
    expect(withFillKind(rad, 'solid', [0, 1, 0], [0, 0, 0]).fill).toEqual({ color: [0, 0, 0], opacity: 0.8 });
    expect(withFillKind(sq, 'none', [0, 0, 0], [0, 0, 0]).fill).toBeUndefined();
  });
  test('recolour and re-aim keep the rest', () => {
    const lin = withFillKind(sq, 'linear', [0, 0, 0], [1, 1, 1]);
    const rc = recolorGradient(lin, [1, 0, 0], [0, 0, 1]);
    expect(rc.fill!.gradient!.stops.map((s) => s.color)).toEqual([[1, 0, 0], [0, 0, 1]]);
    expect(rc.fill!.gradient!.transform).toEqual(lin.fill!.gradient!.transform);
    const aimed = aimSpecGradient(lin, { x: 50, y: 0 }, { x: 50, y: 100 });
    expect(gradientSampler(aimed.fill!.gradient!)(10, 25)[0]).toBeCloseTo(0.25, 9);
  });
});

describe('midpoints', () => {
  const stops = [
    { offset: 0, color: [0, 0, 0] as [number, number, number], opacity: 1, mid: 0.2 },
    { offset: 1, color: [1, 1, 1] as [number, number, number], opacity: 1 },
  ];
  test('the engine bends at the midpoint: halfway colour at 20%', () => {
    expect(sampleStops(stops, 0.2)[0]).toBeCloseTo(0.5, 6);
    expect(sampleStops(stops, 0.5)[0]).toBeGreaterThan(0.5);
  });
  test('linear renderers get extra stops on the bent curve; no midpoint, no change', () => {
    const lin = linearStops(stops);
    expect(lin.length).toBe(9);
    expect(lin.every((s) => s.mid === undefined)).toBe(true);
    for (const s of lin) expect(s.color[0]).toBeCloseTo(sampleStops(stops, s.offset)[0], 6);
    expect(linearStops([stops[1], { ...stops[1], offset: 1 }]).length).toBe(2);
  });
});

describe('focal point and spread', () => {
  test('a focal point: t is 0 there, 1 on the circle, linear along each ray', () => {
    const t = gradientParam({ kind: 'radial', focal: { x: 0.5, y: 0 } });
    expect(t(0.5, 0)).toBeCloseTo(0, 9);
    expect(t(1, 0)).toBeCloseTo(1, 9);
    expect(t(-1, 0)).toBeCloseTo(1, 9);
    expect(t(0.75, 0)).toBeCloseTo(0.5, 9); // halfway from f (0.5) to the rim (1)
    expect(t(-0.25, 0)).toBeCloseTo(0.5, 9); // halfway from f to the far rim (−1)
    expect(gradientParam({ kind: 'radial' })(0.3, 0.4)).toBeCloseTo(0.5, 9);
  });

  test('spread: pad clamps, repeat wraps, reflect mirrors', () => {
    expect(spreadT(1.25, 'pad')).toBe(1);
    expect(spreadT(1.25, 'repeat')).toBeCloseTo(0.25, 9);
    expect(spreadT(1.25, 'reflect')).toBeCloseTo(0.75, 9);
    expect(spreadT(-0.25, 'reflect')).toBeCloseTo(0.25, 9);
    expect(spreadT(-0.25, 'repeat')).toBeCloseTo(0.75, 9);
  });

  test('the sampler spreads: a repeating black → white ramp', () => {
    const g = { ...defaultGradient('linear', { x: 0, y: 0, width: 100, height: 10 }, [0, 0, 0], [1, 1, 1]), spread: 'repeat' as const };
    expect(gradientSampler(g)(125, 5)[0]).toBeCloseTo(0.25, 9);
  });

  test('periodic stops for the canvas: copies laid end to end, reflect flips every other', () => {
    const stops = [
      { offset: 0, color: [0, 0, 0] as [number, number, number], opacity: 1 },
      { offset: 1, color: [1, 1, 1] as [number, number, number], opacity: 1 },
    ];
    const rep = periodicStops(stops, 'repeat', 2);
    expect(rep.map((s) => [s.offset, s.color[0]])).toEqual([[0, 0], [0.5, 1], [0.5, 0], [1, 1]]);
    const ref = periodicStops(stops, 'reflect', 2);
    expect(ref.map((s) => [s.offset, s.color[0]])).toEqual([[0, 0], [0.5, 1], [0.5, 1], [1, 0]]);
    expect(periodicStops(stops, 'pad', 8)).toEqual(stops);
  });

  test('a shape map keeps the focal point and spread', () => {
    const spec: PathSpec = {
      subpaths: [],
      fill: { color: [0, 0, 0], opacity: 1, gradient: { ...defaultGradient('radial', { x: 0, y: 0, width: 10, height: 10 }, [0, 0, 0], [1, 1, 1]), focal: { x: 0.3, y: 0 }, spread: 'reflect' } },
    };
    const g = affinePathSpec(spec, { a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 }).fill!.gradient!;
    expect(g.focal).toEqual({ x: 0.3, y: 0 });
    expect(g.spread).toBe('reflect');
  });
});
