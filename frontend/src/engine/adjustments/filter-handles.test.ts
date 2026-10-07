import { describe, expect, test } from 'bun:test';
import { defaultParams, type AdjustmentParams } from './adjustment-renderer';
import {
  dragFilterHandle,
  filterGuides,
  filterHandles,
  hasHandles,
  hitFilterHandle,
  pressEmpty,
  removePin,
} from './filter-handles';

/**
 * On-canvas handles for the filters that have a place on the picture — a
 * centre, a reach, a focus band (Blur Gallery, Light Rays, Lens Flare, and
 * round 18's centred distortions). Pure geometry: document px in, params out.
 */

const DOC = { width: 1000, height: 800 }; // shorter side 800 → half 400
const near = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);
const handle = (kind: Parameters<typeof filterHandles>[0], p: AdjustmentParams, id: string) =>
  filterHandles(kind, p, DOC, 1).find((h) => h.id === id)!;

describe('which filters get handles', () => {
  test('filters with a place on the picture', () => {
    for (const k of [
      'radial-blur', 'twirl', 'pinch', 'polar-coordinates', 'tilt-shift', 'iris-blur', 'field-blur',
      'spin-blur', 'light-rays', 'lens-flare',
    ] as const) {
      expect(hasHandles(k)).toBe(true);
    }
  });
  test('filters that apply everywhere do not', () => {
    for (const k of ['gaussian-blur', 'mosaic', 'emboss', 'curves', 'ripple'] as const) {
      expect(hasHandles(k)).toBe(false);
    }
  });
});

describe('centre', () => {
  test('sits at the centre fractions, in document px', () => {
    const c = handle('twirl', { centerX: 0.25, centerY: 0.5 }, 'center');
    expect([c.x, c.y]).toEqual([250, 400]);
  });

  test('dragging it stores fractions, clamped to the canvas', () => {
    expect(dragFilterHandle({}, DOC, 'center', { x: 500, y: 200 })).toEqual({
      centerX: 0.5,
      centerY: 0.25,
    });
    expect(dragFilterHandle({}, DOC, 'center', { x: -50, y: 900 })).toEqual({
      centerX: 0,
      centerY: 1,
    });
  });

  test('a press off every handle moves the centre there and drags it', () => {
    const r = pressEmpty('lens-flare', defaultParams('lens-flare'), DOC, { x: 100, y: 80 });
    expect(r?.handle).toBe('center');
    expect(r?.patch).toEqual({ centerX: 0.1, centerY: 0.1 });
  });
});

describe('twirl / pinch reach', () => {
  test('the rim handle sits at the reach, and dragging it sets the reach', () => {
    const p = { centerX: 0.5, centerY: 0.5, extent: 0.5 };
    const h = handle('pinch', p, 'reach');
    near(Math.hypot(h.x - 500, h.y - 400), 200); // 0.5 × half the shorter side
    const patch = dragFilterHandle(p, DOC, 'reach', { x: 500, y: 100 }); // 300 px away
    near(patch.extent!, 0.75);
  });
});

describe('tilt-shift', () => {
  const p: AdjustmentParams = { centerX: 0.5, centerY: 0.5, angle: 0, focusSize: 0.1, falloffSize: 0.2 };

  test('at 0° the band is horizontal: focus lines sit above and below the centre', () => {
    const f = filterHandles('tilt-shift', p, DOC, 1).filter((h) => h.id === 'focus');
    expect(f.map((h) => h.y).sort((a, b) => a - b)).toEqual([320, 480]); // ±0.1 × 800
    expect(f.every((h) => h.x === 500)).toBe(true);
  });

  test('dragging a focus line sets the sharp half-width from either side', () => {
    near(dragFilterHandle(p, DOC, 'focus', { x: 700, y: 400 - 160 }).focusSize!, 0.2);
    near(dragFilterHandle(p, DOC, 'focus', { x: 300, y: 400 + 160 }).focusSize!, 0.2);
  });

  test('dragging a falloff line sets the transition beyond the sharp band', () => {
    // Sharp band is 80 px; the line dragged to 280 px leaves a 200 px transition.
    near(dragFilterHandle(p, DOC, 'falloff', { x: 500, y: 680 }).falloffSize!, 0.25);
    // Dragged inside the sharp band: no transition, never negative.
    expect(dragFilterHandle(p, DOC, 'falloff', { x: 500, y: 410 }).falloffSize).toBe(0);
  });

  test('the rotate handle turns the band (counter-clockwise, screen convention)', () => {
    const up = dragFilterHandle(p, DOC, 'rotate', { x: 500, y: 100 });
    near(up.angle!, 90);
    const h = filterHandles('tilt-shift', { ...p, angle: 90 }, DOC, 1).filter((x) => x.id === 'focus');
    // Rotated 90°, the band is vertical: the focus lines sit left and right.
    expect(h.map((x) => Math.round(x.x)).sort((a, b) => a - b)).toEqual([420, 580]);
  });

  test('the rotate handle keeps a fixed SCREEN distance at any zoom', () => {
    const at1 = filterHandles('tilt-shift', p, DOC, 1).find((h) => h.id === 'rotate')!;
    const at4 = filterHandles('tilt-shift', p, DOC, 4).find((h) => h.id === 'rotate')!;
    near((at4.x - 500) / (at1.x - 500), 4);
  });
});

describe('iris', () => {
  const p: AdjustmentParams = { centerX: 0.5, centerY: 0.5, extent: 0.5, aspect: 0.5, angle: 0, focus: 0.5 };

  test('rx / ry handles sit on the ellipse axes', () => {
    const rx = handle('iris-blur', p, 'rx');
    const ry = handle('iris-blur', p, 'ry');
    expect([rx.x, rx.y]).toEqual([700, 400]); // rx = 0.5 × 400
    expect([ry.x, ry.y]).toEqual([500, 500]); // ry = rx × 0.5
  });

  test('dragging rx resizes AND turns the ellipse, keeping ry in place', () => {
    const d = 300 / Math.SQRT2;
    const patch = dragFilterHandle(p, DOC, 'rx', { x: 500 + d, y: 400 - d });
    near(patch.angle!, 45);
    near(patch.extent!, 0.75); // 300 / 400
    near(patch.aspect!, 100 / 300); // ry stays 100 px
  });

  test('dragging ry changes only the aspect', () => {
    const patch = dragFilterHandle(p, DOC, 'ry', { x: 500, y: 550 });
    expect(Object.keys(patch)).toEqual(['aspect']);
    near(patch.aspect!, 0.75);
  });

  test('the inner handle sets the sharp core as a fraction of the ellipse', () => {
    const patch = dragFilterHandle(p, DOC, 'inner', { x: 560, y: 400 });
    near(patch.focus!, 0.3);
    // Never all the way out: a zero-width transition is a hard edge.
    expect(dragFilterHandle(p, DOC, 'inner', { x: 900, y: 400 }).focus).toBe(0.95);
  });
});

describe('spin blur', () => {
  test('shares Iris Blur’s ellipse handles, so a wheel in perspective is one drag', () => {
    const p: AdjustmentParams = { centerX: 0.5, centerY: 0.5, extent: 0.5, aspect: 0.5, angle: 0, focus: 0.5 };
    const ids = (k: 'spin-blur' | 'iris-blur') => filterHandles(k, p, DOC, 1).map((h) => [h.id, h.x, h.y]);
    expect(ids('spin-blur')).toEqual(ids('iris-blur'));
    expect(filterGuides('spin-blur', p, DOC)).toEqual(filterGuides('iris-blur', p, DOC));
  });
});

describe('field blur pins', () => {
  const p: AdjustmentParams = { pins: [{ x: 0.5, y: 0.5, blur: 0 }, { x: 0.1, y: 0.1, blur: 30 }] };

  test('a press off every pin adds one there, with the last pin’s blur', () => {
    const r = pressEmpty('field-blur', p, DOC, { x: 900, y: 400 });
    expect(r?.handle).toBe('pin:2');
    expect(r?.patch.pins).toEqual([...p.pins!, { x: 0.9, y: 0.5, blur: 30 }]);
  });

  test('eight pins is the limit', () => {
    const full = { pins: Array.from({ length: 8 }, (_, i) => ({ x: i / 10, y: 0.5, blur: 10 })) };
    expect(pressEmpty('field-blur', full, DOC, { x: 500, y: 100 })).toBeNull();
  });

  test('Alt-click removes a pin, but never the last one', () => {
    expect(removePin(p, 0)?.pins).toEqual([p.pins![1]]);
    expect(removePin({ pins: [p.pins![0]] }, 0)).toBeNull();
    expect(removePin(p, 5)).toBeNull();
  });

  test('dragging a pin moves only that pin', () => {
    const patch = dragFilterHandle(p, DOC, 'pin:1', { x: 200, y: 400 });
    expect(patch.pins).toEqual([p.pins![0], { x: 0.2, y: 0.5, blur: 30 }]);
  });
});

describe('hit-testing', () => {
  const p = defaultParams('iris-blur');

  test('picks the nearest handle within the tolerance', () => {
    const rx = handle('iris-blur', p, 'rx');
    expect(hitFilterHandle('iris-blur', p, DOC, { x: rx.x + 3, y: rx.y - 2 }, 10, 1)).toBe('rx');
  });

  test('misses beyond it', () => {
    expect(hitFilterHandle('iris-blur', p, DOC, { x: 5, y: 5 }, 10, 1)).toBeNull();
  });
});

describe('guides drawn on the overlay', () => {
  test('tilt-shift draws two solid focus lines and two dashed falloff lines', () => {
    const g = filterGuides('tilt-shift', defaultParams('tilt-shift'), DOC).filter((s) => s.type === 'poly');
    expect(g.filter((s) => !s.dashed)).toHaveLength(2);
    expect(g.filter((s) => s.dashed)).toHaveLength(2);
  });

  test('iris draws the ellipse and its dashed sharp core', () => {
    const g = filterGuides('iris-blur', defaultParams('iris-blur'), DOC).filter((s) => s.type === 'poly');
    expect(g.map((s) => s.dashed)).toEqual([false, true]);
    expect(g.every((s) => s.type === 'poly' && s.closed)).toBe(true);
  });
});

/**
 * Gradient fill (v0.188.0): a start and an end handle on the ramp, in doc
 * fractions. Ends may sit off the canvas (−1..2) — a gradient that starts
 * outside the picture is normal — but not absurdly far.
 */
describe('gradient fill', () => {
  const p: AdjustmentParams = { gradAX: 0.1, gradAY: 0.25, gradBX: 0.9, gradBY: 0.5 };

  test('has start and end handles at the ramp ends', () => {
    expect(hasHandles('gradient-fill')).toBe(true);
    const hs = filterHandles('gradient-fill', p, DOC, 1);
    expect(hs.map((h) => [h.id, h.x, h.y])).toEqual([['start', 100, 200], ['end', 900, 400]]);
  });

  test('dragging an end writes doc fractions, allowed a little off the canvas', () => {
    expect(dragFilterHandle(p, DOC, 'end', { x: 500, y: 200 })).toEqual({ gradBX: 0.5, gradBY: 0.25 });
    expect(dragFilterHandle(p, DOC, 'start', { x: -200, y: 1000 })).toEqual({ gradAX: -0.2, gradAY: 1.25 });
    expect(dragFilterHandle(p, DOC, 'start', { x: -5000, y: 9000 })).toEqual({ gradAX: -1, gradAY: 2 });
  });

  test('a press off the handles restarts the ramp there and drags its end', () => {
    const r = pressEmpty('gradient-fill', p, DOC, { x: 300, y: 400 })!;
    expect(r.handle).toBe('end');
    expect(r.patch).toEqual({ gradAX: 0.3, gradAY: 0.5, gradBX: 0.3, gradBY: 0.5 });
  });

  test('guides: the ramp line, plus the reach circle for the shapes centred on the start', () => {
    expect(filterGuides('gradient-fill', { ...p, gradShape: 'linear' }, DOC)).toHaveLength(1);
    expect(filterGuides('gradient-fill', { ...p, gradShape: 'radial' }, DOC)).toHaveLength(2);
  });
});

/** Pattern fill (v0.191.0): one handle, the tiling origin, in doc fractions. */
describe('pattern fill', () => {
  test('has an origin handle at the tiling origin', () => {
    expect(hasHandles('pattern-fill')).toBe(true);
    expect(filterHandles('pattern-fill', { patternOffX: 0.25, patternOffY: 0.5 }, DOC, 1)).toEqual([{ id: 'origin', x: 250, y: 400 }]);
  });
  test('dragging it moves the origin, kept on the canvas', () => {
    expect(dragFilterHandle({}, DOC, 'origin', { x: 500, y: 200 })).toEqual({ patternOffX: 0.5, patternOffY: 0.25 });
    expect(dragFilterHandle({}, DOC, 'origin', { x: -50, y: 9000 })).toEqual({ patternOffX: 0, patternOffY: 1 });
  });
});
