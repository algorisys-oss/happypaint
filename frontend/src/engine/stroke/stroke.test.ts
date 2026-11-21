import { describe, expect, it } from 'bun:test';
import { createStrokeSampler } from './stroke';

/** Feed a straight path along x in steps of `step`, return the stamps. */
function sample(spacing: number, step: number, length: number) {
  const s = createStrokeSampler(() => spacing);
  const out = [];
  for (let x = 0; x <= length + 1e-9; x += step) out.push(...s.add({ x, y: 0, pressure: 1 }));
  return out;
}

describe('stroke sampler', () => {
  it('stamps every `spacing` px when moves are larger than the spacing', () => {
    const stamps = sample(1, 3, 30);
    expect(stamps.length).toBe(31); // the first point + one per px
    expect(stamps[5].x).toBeCloseTo(5);
  });

  // Round 38: slow strokes zoomed in arrive as many moves far shorter than
  // the 0.5 px floor (0.11 doc px per move at 542%). The leftover distance
  // was clamped back up to 0.5 after every move, so it never ran down and
  // nothing past the first dab was drawn.
  it('accumulates moves shorter than the minimum spacing', () => {
    const stamps = sample(0.5, 0.1, 20);
    expect(stamps.length).toBeGreaterThanOrEqual(40);
    for (let i = 1; i < stamps.length; i++) expect(stamps[i].x - stamps[i - 1].x).toBeCloseTo(0.5, 5);
  });

  it('keeps even spacing when moves are shorter than a wide spacing', () => {
    const stamps = sample(4, 0.25, 40);
    expect(stamps.length).toBe(11);
    for (let i = 1; i < stamps.length; i++) expect(stamps[i].x - stamps[i - 1].x).toBeCloseTo(4, 5);
  });
});
