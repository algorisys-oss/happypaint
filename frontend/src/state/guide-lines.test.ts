import { describe, expect, test } from 'bun:test';
import {
  ANGLE_SNAP_DEG,
  type GuideLine,
  angleThrough,
  formatLength,
  guideAngleDeg,
  normalizeGuideAngle,
  snapGuideAngle,
  guideDirection,
  guideIntersectsDoc,
  guideSignedDistance,
  guideSnapCandidates,
  makeGuide,
  measureBetween,
  nearestGuide,
  niceStep,
  projectOntoGuide,
  rulerTicks,
  snapPointToGuides,
  tickSteps,
  unitSize,
  unitFactor,
  GUIDE_UNITS,
} from './guide-lines';

/**
 * Guide geometry, ruler ticks and measurement. All pure, all easy to get
 * subtly wrong in ways that look fine until an artist relies on the number.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const h = (y: number): GuideLine => ({ id: 'h', x: 0, y, angle: 0 });
const v = (x: number): GuideLine => ({ id: 'v', x, y: 0, angle: Math.PI / 2 });
const diag = (x: number, y: number): GuideLine => ({ id: 'd', x, y, angle: Math.PI / 4 });

describe('guideDirection', () => {
  test('angle 0 is horizontal, π/2 is vertical', () => {
    expect(guideDirection(0).x).toBeCloseTo(1);
    expect(guideDirection(0).y).toBeCloseTo(0);
    expect(guideDirection(Math.PI / 2).x).toBeCloseTo(0);
    expect(guideDirection(Math.PI / 2).y).toBeCloseTo(1);
  });
});

describe('guideSignedDistance', () => {
  test('distance to a horizontal guide is the y offset', () => {
    expect(guideSignedDistance(h(100), { x: 999, y: 130 })).toBeCloseTo(30);
    expect(guideSignedDistance(h(100), { x: -50, y: 70 })).toBeCloseTo(-30);
  });

  test('distance to a vertical guide is the x offset', () => {
    expect(Math.abs(guideSignedDistance(v(200), { x: 260, y: 5 }))).toBeCloseTo(60);
  });

  test('a point on the line is at distance zero', () => {
    expect(guideSignedDistance(diag(10, 10), { x: 60, y: 60 })).toBeCloseTo(0);
  });

  test('a 45° guide measures the perpendicular, not the axis offset', () => {
    // (0,0) is 10√2/2 ≈ 7.07 from the line y = x - 10.
    expect(Math.abs(guideSignedDistance(diag(10, 0), { x: 0, y: 0 }))).toBeCloseTo(Math.SQRT2 * 5);
  });
});

describe('projectOntoGuide', () => {
  test('drops a perpendicular onto a horizontal guide', () => {
    const p = projectOntoGuide(h(100), { x: 42, y: 500 });
    expect(p.x).toBeCloseTo(42);
    expect(p.y).toBeCloseTo(100);
  });

  test('a point already on the guide is unmoved', () => {
    const p = projectOntoGuide(diag(0, 0), { x: 33, y: 33 });
    expect(p.x).toBeCloseTo(33);
    expect(p.y).toBeCloseTo(33);
  });

  test('projecting onto a 45° guide lands on the line', () => {
    const g = diag(0, 0);
    const p = projectOntoGuide(g, { x: 10, y: 0 });
    expect(guideSignedDistance(g, p)).toBeCloseTo(0);
    expect(p.x).toBeCloseTo(5);
    expect(p.y).toBeCloseTo(5);
  });
});

describe('nearestGuide', () => {
  const lines = [h(100), v(200)];

  test('finds the guide within tolerance', () => {
    expect(nearestGuide(lines, { x: 10, y: 104 }, 8)?.id).toBe('h');
    expect(nearestGuide(lines, { x: 195, y: 900 }, 8)?.id).toBe('v');
  });

  test('returns null past the tolerance', () => {
    expect(nearestGuide(lines, { x: 10, y: 140 }, 8)).toBeNull();
  });

  test('picks the closer of two candidates', () => {
    const close = [h(100), h(103)];
    expect(nearestGuide(close, { x: 0, y: 102.6 }, 8)).toBe(close[1]);
  });

  test('skips locked guides so they cannot block a free one', () => {
    const locked: GuideLine[] = [{ id: 'lk', x: 0, y: 100, angle: 0, locked: true }, h(104)];
    expect(nearestGuide(locked, { x: 0, y: 100 }, 8)?.id).toBe('h');
  });

  test('an empty list is not a hit', () => {
    expect(nearestGuide([], { x: 0, y: 0 }, 8)).toBeNull();
  });
});

describe('guideIntersectsDoc', () => {
  test('a guide across the middle crosses', () => {
    expect(guideIntersectsDoc(h(100), 800, 600)).toBe(true);
    expect(guideIntersectsDoc(v(400), 800, 600)).toBe(true);
  });

  test('a guide dragged past the edge does not — this is the delete test', () => {
    expect(guideIntersectsDoc(h(-5), 800, 600)).toBe(false);
    expect(guideIntersectsDoc(h(605), 800, 600)).toBe(false);
    expect(guideIntersectsDoc(v(-1), 800, 600)).toBe(false);
  });

  test('a guide exactly on the edge still counts as inside', () => {
    expect(guideIntersectsDoc(h(0), 800, 600)).toBe(true);
    expect(guideIntersectsDoc(h(600), 800, 600)).toBe(true);
  });

  test('an angled guide clear of the corner is out', () => {
    // y = x + 2000 passes well below-left of an 800×600 document.
    expect(guideIntersectsDoc(diag(0, 2000), 800, 600)).toBe(false);
  });

  test('an angled guide through the document is in', () => {
    expect(guideIntersectsDoc(diag(400, 300), 800, 600)).toBe(true);
  });
});

describe('guideSnapCandidates', () => {
  test('yields one unit direction per guide', () => {
    const c = guideSnapCandidates([h(10), v(20)]);
    expect(c).toHaveLength(2);
    expect(c[0].dx).toBeCloseTo(1);
    expect(c[0].dy).toBeCloseTo(0);
    expect(c[1].dx).toBeCloseTo(0);
    expect(c[1].dy).toBeCloseTo(1);
  });
});

describe('snapPointToGuides', () => {
  test('pulls a near point onto the guide', () => {
    const p = snapPointToGuides([h(100)], { x: 50, y: 96 }, 8);
    expect(p.y).toBeCloseTo(100);
    expect(p.x).toBeCloseTo(50);
  });

  test('leaves a far point alone', () => {
    const p = snapPointToGuides([h(100)], { x: 50, y: 60 }, 8);
    expect(p.y).toBeCloseTo(60);
  });

  test('a locked guide still snaps — locking stops dragging, not snapping', () => {
    const locked: GuideLine[] = [{ id: 'lk', x: 0, y: 100, angle: 0, locked: true }];
    expect(snapPointToGuides(locked, { x: 0, y: 97 }, 8).y).toBeCloseTo(100);
  });
});

describe('unitSize / formatLength', () => {
  test('px is 1:1', () => {
    expect(unitSize('px', 300)).toBe(1);
    expect(formatLength(128.4, 'px', 300)).toBe('128 px');
  });

  test('an inch is dpi px', () => {
    expect(unitSize('in', 300)).toBe(300);
    expect(formatLength(300, 'in', 300)).toBe('1.00 in');
  });

  test('a centimetre is dpi/2.54 px', () => {
    expect(unitSize('cm', 300)).toBeCloseTo(118.11, 2);
    expect(formatLength(300, 'cm', 300)).toBe('2.54 cm');
  });

  test('a nonsense dpi falls back rather than dividing by zero', () => {
    expect(unitSize('in', 0)).toBe(300);
    expect(Number.isFinite(unitSize('cm', -5))).toBe(true);
  });
});

describe('mm and pt (v0.252.0)', () => {
  test('sizes at 300 DPI', () => {
    expect(unitSize('mm', 300)).toBeCloseTo(300 / 25.4, 9);
    expect(unitSize('pt', 300)).toBeCloseTo(300 / 72, 9);
    expect(unitSize('pt', 72)).toBe(1);
    expect(formatLength(300, 'mm', 300)).toBe('25.4 mm');
    expect(formatLength(300, 'pt', 300)).toBe('72.0 pt');
  });
  test('unitFactor: field units per typed unit', () => {
    expect(unitFactor('in', 'mm', 300)).toBeCloseTo(25.4, 9);
    expect(unitFactor('"', 'cm', 300)).toBeCloseTo(2.54, 9);
    expect(unitFactor('pt', 'px', 144)).toBeCloseTo(2, 9);
    expect(unitFactor('furlong', 'px', 300)).toBeNull();
  });
  test('ticks step in whole units', () => {
    const t = rulerTicks(300, 1, 'mm', 300).filter((x) => x.major);
    const step = t[1].pos - t[0].pos;
    const inMm = step / (300 / 25.4);
    expect(Math.abs(inMm - Math.round(inMm))).toBeLessThan(1e-9);
  });
  test('GUIDE_UNITS lists every unit once', () => {
    expect([...GUIDE_UNITS]).toEqual(['px', 'pt', 'mm', 'cm', 'in']);
  });
});

describe('measureBetween', () => {
  test('length is the euclidean distance', () => {
    expect(measureBetween({ x: 0, y: 0 }, { x: 3, y: 4 }, 'px', 300).lengthPx).toBeCloseTo(5);
  });

  test('rightward is 0°', () => {
    expect(measureBetween({ x: 0, y: 0 }, { x: 10, y: 0 }, 'px', 300).angleDeg).toBeCloseTo(0);
  });

  test('up the screen is +90°, not −90° — doc y grows downward', () => {
    expect(measureBetween({ x: 0, y: 100 }, { x: 0, y: 0 }, 'px', 300).angleDeg).toBeCloseTo(90);
  });

  test('down the screen is −90°', () => {
    expect(measureBetween({ x: 0, y: 0 }, { x: 0, y: 100 }, 'px', 300).angleDeg).toBeCloseTo(-90);
  });

  test('leftward is 180°', () => {
    expect(Math.abs(measureBetween({ x: 10, y: 0 }, { x: 0, y: 0 }, 'px', 300).angleDeg)).toBeCloseTo(180);
  });

  test('a zero-length drag reports 0°, never -0', () => {
    const m = measureBetween({ x: 5, y: 5 }, { x: 5, y: 5 }, 'px', 300);
    expect(m.lengthPx).toBe(0);
    expect(Object.is(m.angleDeg, -0)).toBe(false);
  });

  test('length is reported in the chosen units', () => {
    expect(measureBetween({ x: 0, y: 0 }, { x: 300, y: 0 }, 'in', 300).length).toBe('1.00 in');
  });
});

describe('niceStep', () => {
  test('rounds up to 1 / 2 / 5 × 10ⁿ', () => {
    expect(niceStep(1)).toBe(1);
    expect(niceStep(1.5)).toBe(2);
    expect(niceStep(3)).toBe(5);
    expect(niceStep(7)).toBe(10);
    expect(niceStep(80)).toBe(100);
    expect(niceStep(230)).toBe(500);
  });

  test('handles sub-unit values', () => {
    expect(niceStep(0.03)).toBeCloseTo(0.05);
    expect(niceStep(0.4)).toBeCloseTo(0.5);
  });

  test('degenerate input does not return 0 or NaN', () => {
    expect(niceStep(0)).toBe(1);
    expect(niceStep(-4)).toBe(1);
    expect(niceStep(NaN)).toBe(1);
  });
});

describe('tickSteps', () => {
  test('at 1:1 in px, majors land on 100 px with 20 px minors', () => {
    const s = tickSteps(1, 'px', 300);
    expect(s.major).toBe(100);
    expect(s.minor).toBe(20);
  });

  test('zooming in tightens the step', () => {
    expect(tickSteps(4, 'px', 300).major).toBeLessThan(tickSteps(1, 'px', 300).major);
  });

  test('zooming out widens it', () => {
    expect(tickSteps(0.1, 'px', 300).major).toBeGreaterThan(tickSteps(1, 'px', 300).major);
  });

  test('an inch ruler steps in a nice fraction of an inch, not in whatever px is near', () => {
    // 80 screen px at 300 dpi is 0.267", which rounds up to the ½" step — so
    // majors are 150 doc px. The point is that the step is nice *in inches*;
    // choosing it in px would have landed on something like 128.
    const s = tickSteps(1, 'in', 300);
    expect(s.major / 300).toBeCloseTo(niceStep(80 / 300));
    expect(s.major).toBeCloseTo(150);
  });

  test('a zero scale does not divide by zero', () => {
    expect(Number.isFinite(tickSteps(0, 'px', 300).major)).toBe(true);
  });
});

describe('rulerTicks', () => {
  test('covers the edge and labels the majors', () => {
    const t = rulerTicks(400, 1, 'px', 300);
    expect(t[0]).toEqual({ pos: 0, major: true, label: '0' });
    const labelled = t.filter((x) => x.major).map((x) => x.label);
    expect(labelled).toEqual(['0', '100', '200', '300', '400']);
  });

  test('minors sit between the majors', () => {
    const t = rulerTicks(100, 1, 'px', 300);
    expect(t.filter((x) => !x.major).map((x) => x.pos)).toEqual([20, 40, 60, 80]);
  });

  test('never emits a tick past the edge', () => {
    for (const t of rulerTicks(450, 1, 'px', 300)) expect(t.pos).toBeLessThanOrEqual(450);
  });

  test('zoomed far IN, minors are dropped rather than emitting a tick per pixel', () => {
    // The cap bites when zoomed in, not out: the step shrinks with zoom, so a
    // 4096 px document at 8x wants ~2048 minors. Zoomed OUT the step grows and
    // there was never a density problem to solve.
    const t = rulerTicks(4096, 8, 'px', 300);
    expect(t.length).toBeLessThanOrEqual(2000);
    expect(t.every((x) => x.major)).toBe(true); // majors survive; the numbers matter
  });

  test('zoomed out the step grows, so the list stays short on its own', () => {
    expect(rulerTicks(20000, 0.01, 'px', 300).length).toBeLessThan(50);
  });

  test('stays bounded at an absurd zoom, by coarsening the majors too', () => {
    // Dropping the minors is not enough here: at 64x the majors alone would be
    // 10 000 ticks. +1 is the closing tick at the far edge.
    const t = rulerTicks(20000, 64, 'px', 300);
    expect(t.length).toBeLessThanOrEqual(2001);
    expect(t.every((x) => x.major)).toBe(true);
  });

  test('the cap is honoured for any custom ceiling', () => {
    expect(rulerTicks(20000, 64, 'px', 300, 50).length).toBeLessThanOrEqual(51);
  });

  test('cm labels read in centimetres', () => {
    const t = rulerTicks(300, 1, 'cm', 300).filter((x) => x.major);
    expect(t[0].label).toBe('0');
    expect(Number(t[1].label)).toBeGreaterThan(0);
  });
});

describe('makeGuide', () => {
  test('gives each guide a distinct id', () => {
    expect(makeGuide(0, 10, 0).id).not.toBe(makeGuide(0, 10, 0).id);
  });
});

describe('normalizeGuideAngle', () => {
  test('leaves an angle already in [0, π)', () => {
    expect(normalizeGuideAngle(0)).toBeCloseTo(0);
    expect(normalizeGuideAngle(Math.PI / 4)).toBeCloseTo(Math.PI / 4);
    expect(normalizeGuideAngle(Math.PI / 2)).toBeCloseTo(Math.PI / 2);
  });

  test('folds θ+π onto θ — a guide is an undirected line', () => {
    expect(normalizeGuideAngle(Math.PI)).toBeCloseTo(0);
    expect(normalizeGuideAngle(Math.PI * 1.5)).toBeCloseTo(Math.PI / 2);
    expect(normalizeGuideAngle(Math.PI * 2)).toBeCloseTo(0);
  });

  test('folds negatives up into range', () => {
    expect(normalizeGuideAngle(-Math.PI / 2)).toBeCloseTo(Math.PI / 2);
    expect(normalizeGuideAngle(-Math.PI / 4)).toBeCloseTo((3 * Math.PI) / 4);
  });

  test('never returns π itself — that is horizontal, not a new direction', () => {
    expect(normalizeGuideAngle(Math.PI - 1e-15)).toBeCloseTo(0);
    for (const a of [Math.PI, -Math.PI, 3 * Math.PI]) {
      expect(normalizeGuideAngle(a)).toBeLessThan(Math.PI - 1e-9);
    }
  });

  test('degenerate input is horizontal, not NaN', () => {
    expect(normalizeGuideAngle(NaN)).toBe(0);
    expect(normalizeGuideAngle(Infinity)).toBe(0);
  });
});

describe('snapGuideAngle', () => {
  test('snaps to the nearest 15° by default', () => {
    expect(snapGuideAngle((14 * Math.PI) / 180)).toBeCloseTo((15 * Math.PI) / 180);
    expect(snapGuideAngle((32 * Math.PI) / 180)).toBeCloseTo((30 * Math.PI) / 180);
    expect(ANGLE_SNAP_DEG).toBe(15);
  });

  test('a near-horizontal drag snaps to exactly horizontal', () => {
    expect(snapGuideAngle((3 * Math.PI) / 180)).toBeCloseTo(0);
  });

  test('a near-vertical drag snaps to exactly vertical', () => {
    expect(snapGuideAngle((88 * Math.PI) / 180)).toBeCloseTo(Math.PI / 2);
  });

  test('snapping past π folds back into range', () => {
    expect(snapGuideAngle((179 * Math.PI) / 180)).toBeCloseTo(0);
  });

  test('honours a custom step', () => {
    expect(snapGuideAngle((40 * Math.PI) / 180, 45)).toBeCloseTo((45 * Math.PI) / 180);
  });
});

describe('angleThrough', () => {
  test('a rightward drag is horizontal', () => {
    expect(angleThrough({ x: 0, y: 0 }, { x: 10, y: 0 })).toBeCloseTo(0);
  });

  test('a downward drag is vertical', () => {
    expect(angleThrough({ x: 0, y: 0 }, { x: 0, y: 10 })).toBeCloseTo(Math.PI / 2);
  });

  test('dragging the other way gives the SAME line', () => {
    const a = angleThrough({ x: 0, y: 0 }, { x: 10, y: 5 });
    const b = angleThrough({ x: 10, y: 5 }, { x: 0, y: 0 });
    expect(a).toBeCloseTo(b);
  });

  test('a zero-length drag is horizontal rather than NaN', () => {
    expect(angleThrough({ x: 4, y: 4 }, { x: 4, y: 4 })).toBe(0);
  });
});

describe('guideAngleDeg', () => {
  test('reports a line in [0, 180)', () => {
    expect(guideAngleDeg(0)).toBeCloseTo(0);
    expect(guideAngleDeg(Math.PI / 2)).toBeCloseTo(90);
    expect(guideAngleDeg((3 * Math.PI) / 4)).toBeCloseTo(45);
    expect(guideAngleDeg(Math.PI / 4)).toBeCloseTo(135);
  });

  test('agrees with the measure readout on which way is up', () => {
    // A line rising to the right reads 45°, the same as measuring along it.
    const up = angleThrough({ x: 0, y: 100 }, { x: 100, y: 0 });
    expect(guideAngleDeg(up)).toBeCloseTo(45);
  });

  test('never reports 180', () => {
    expect(guideAngleDeg(Math.PI)).toBe(0);
    expect(guideAngleDeg(Math.PI - 1e-12)).toBeLessThan(180);
  });
});
