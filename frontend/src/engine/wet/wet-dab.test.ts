import { describe, expect, test } from 'bun:test';
import { dryBrush, dryGrainThreshold, wetDabAmounts, wetDabRotation, wetReservoir } from './wet-dab';
import { WetClock } from './wet-renderer';

describe('wetReservoir', () => {
  test('starts full and empties with travel, never below the floor', () => {
    expect(wetReservoir(0, 44, 1)).toBeCloseTo(1, 6);
    const a = wetReservoir(500, 44, 1);
    const b = wetReservoir(2000, 44, 1);
    expect(a).toBeLessThan(1);
    expect(b).toBeLessThan(a);
    expect(wetReservoir(1e9, 44, 1)).toBeCloseTo(0.25, 6);
  });

  test('scales with brush size: same diameters travelled, same load', () => {
    expect(wetReservoir(440, 44, 1)).toBeCloseTo(wetReservoir(880, 88, 1), 9);
  });

  test('a wetter brush holds out longer', () => {
    expect(wetReservoir(800, 44, 1.6)).toBeGreaterThan(wetReservoir(800, 44, 1.0));
  });

  test('Watercolor Live is ~1/e of its load after 30 diameters', () => {
    expect(wetReservoir(30 * 44, 44, 1)).toBeCloseTo(0.25 + 0.75 / Math.E, 6);
  });

  test('degenerate inputs stay finite', () => {
    for (const v of [wetReservoir(-5, 0, -1), wetReservoir(100, 0, 0)]) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0.25);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
});

describe('dryBrush', () => {
  test('off above 0.55 of the load, full at 0.35', () => {
    expect(dryBrush(1)).toBe(0);
    expect(dryBrush(0.55)).toBe(0);
    expect(dryBrush(0.45)).toBeCloseTo(0.5, 6);
    expect(dryBrush(0.35)).toBeCloseTo(1, 6);
    expect(dryBrush(0.25)).toBe(1);
  });

  test('water is gone by the time the dry brush is half on', () => {
    expect(wetDabAmounts({ water: 1, pigment: 1 }, 0.5, 0.45).water).toBe(0);
    expect(dryBrush(0.45)).toBeCloseTo(0.5, 6);
  });
});

describe('dryGrainThreshold', () => {
  test('firm pressure reaches lower into the paper', () => {
    expect(dryGrainThreshold(1, 1)).toBeLessThan(dryGrainThreshold(0, 1));
    expect(dryGrainThreshold(0, 0)).toBeCloseTo(0.8, 6);
    expect(dryGrainThreshold(2, 5)).toBeCloseTo(0.45, 6); // clamped inputs
    // Full pressure still sits near the paper's median height (~0.5).
    expect(dryGrainThreshold(1, 1)).toBeGreaterThan(0.4);
  });
});

describe('wetDabAmounts', () => {
  const live = { water: 1, pigment: 0.75 };

  test('full brush: water is a level near the old pile-up, below the clamp', () => {
    const a = wetDabAmounts(live, 0.5, 1);
    expect(a.water).toBeGreaterThan(1.5);
    expect(a.water).toBeLessThanOrEqual(2.5);
    expect(a.pigment).toBeCloseTo(0.75 * 0.65 * 0.55, 6);
  });

  test('water never exceeds the sim clamp', () => {
    expect(wetDabAmounts({ water: 1.6, pigment: 0 }, 1, 1).water).toBe(2.5);
  });

  test('an emptying brush carries less water and pigment', () => {
    const full = wetDabAmounts(live, 0.5, 1);
    const half = wetDabAmounts(live, 0.5, 0.5);
    const low = wetDabAmounts(live, 0.5, 0.25);
    expect(wetDabAmounts(live, 0.5, 0.75).water).toBeCloseTo(full.water, 9);
    expect(half.water).toBeGreaterThan(0);
    expect(half.water).toBeLessThan(full.water / 2);
    expect(low.water).toBe(0);
    expect(low.pigment).toBeCloseTo(full.pigment * 0.25, 6);
  });

  test('a dry-brush tail is too dry to keep the paper wet', () => {
    // Below ~0.35 water the sim settles pigment where it lands (settleRate's
    // wetLocal gate), which is what keeps the skipped valleys clean.
    const tail = wetDabAmounts(live, 0.5, wetReservoir(60 * 44, 44, 1));
    expect(tail.water).toBeLessThan(0.35);
    expect(tail.pigment).toBeGreaterThan(0);
  });

  test('oil ignores the reservoir', () => {
    const oil = { water: 0.9, pigment: 0.85, oil: true };
    expect(wetDabAmounts(oil, 0.5, 0.25)).toEqual(wetDabAmounts(oil, 0.5, 1));
  });

  test('re-wet lift is unchanged by the reservoir', () => {
    const water = { water: 1.6, pigment: 0, rewet: 0.9 };
    expect(wetDabAmounts(water, 0.7, 0.3).rewet).toBeCloseTo(0.9 * (0.35 + 0.65 * 0.7) * 0.08, 9);
  });
});

describe('WetClock with level (MAX) deposits', () => {
  test('repeated deposits do not pile up past the largest one', () => {
    const c = new WetClock();
    for (let i = 0; i < 20; i++) c.depositWater(0.6);
    expect(c.level).toBeCloseTo(0.6, 9);
    c.depositWater(1.2);
    expect(c.level).toBeCloseTo(1.2, 9);
  });

  test('clamped to the sim water max', () => {
    const c = new WetClock();
    c.depositWater(9);
    expect(c.level).toBe(2.5);
  });

  test('dries, tails, then reports dry', () => {
    const c = new WetClock();
    c.depositWater(0.03);
    let steps = 0;
    while (c.step() !== 'dry') steps++;
    expect(steps).toBeGreaterThan(90);
    expect(c.wet).toBe(false);
  });
});

describe('wetDabRotation', () => {
  const pen = { tiltX: 0.5, tiltY: 0.5, twist: 90 };
  test('stroke-direction source follows the stroke, plus offset and static angle', () => {
    expect(wetDabRotation({ source: 'angle', angle: 0, tiltStrength: 0 }, 1.2, pen)).toBeCloseTo(1.2, 9);
    expect(wetDabRotation({ source: 'angle', offset: 0.3, angle: -0.5, tiltStrength: 0 }, 1.2, pen)).toBeCloseTo(1.0, 9);
  });

  test('twist source maps 0..360° onto a full turn', () => {
    expect(wetDabRotation({ source: 'twist', angle: 0, tiltStrength: 0 }, 0, pen)).toBeCloseTo(Math.PI / 2, 9);
    expect(wetDabRotation({ source: 'twist', angle: 0, tiltStrength: 0 }, 0, { twist: -90 })).toBeCloseTo(1.5 * Math.PI, 9);
  });

  test('default (tilt) source uses the azimuth only when tilt is on and present', () => {
    expect(wetDabRotation({ angle: 0, tiltStrength: 0.5 }, 2, pen)).toBeCloseTo(Math.PI / 4, 9);
    expect(wetDabRotation({ angle: 0, tiltStrength: 0 }, 2, pen)).toBe(0);
    expect(wetDabRotation({ angle: 0.2, tiltStrength: 0.5 }, 2, {})).toBeCloseTo(0.2, 9);
  });

  test('none source keeps only the static angle', () => {
    expect(wetDabRotation({ source: 'none', angle: 0.7, tiltStrength: 1 }, 2, pen)).toBeCloseTo(0.7, 9);
  });
});
