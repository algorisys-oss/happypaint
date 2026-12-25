import { describe, expect, it } from 'bun:test';
import {
  coercePerDip,
  DryStreak,
  DRY_STREAK_PX,
  INK_DRY_FROM,
  INK_FLOOR,
  INK_PALE_FROM,
  INK_STROKE_PX,
  inkFactors,
  inkUse,
  PER_DIP_DEFAULT,
} from './dip-ink';
import { BRUSH_PRESETS } from './brush-presets';
import {
  DEFAULT_DIP_INK,
  dipInkFor,
  dipNib,
  inkLevel,
  isInkBrush,
  sanitizeDipInk,
  setDipInkOn,
  setInkLevel,
} from '../../state/dip-ink-store';

const never = 1; // streak noise that never breaks the line
const always = 0; // streak noise that always does

describe('dip ink factors', () => {
  it('a well-loaded nib draws at full strength', () => {
    expect(inkFactors(1, always)).toEqual({ flow: 1, size: 1 });
    expect(inkFactors(INK_PALE_FROM, always)).toEqual({ flow: 1, size: 1 });
  });

  it('the dry streak is smooth, in 0..1, and reproducible from its seed', () => {
    const mk = () => { let x = 7; return new DryStreak(() => ((x = (x * 16807) % 2147483647) / 2147483647)); };
    const a = mk(), b = mk();
    let prev = a.at(0), maxStep = 0;
    for (let d = 0.5; d < 200; d += 0.5) {
      const v = a.at(d);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      maxStep = Math.max(maxStep, Math.abs(v - prev));
      prev = v;
      expect(b.at(d)).toBe(v);
    }
    expect(maxStep).toBeLessThan(0.3); // no per-dab jumps
  });

  it('pales smoothly as the ink runs low', () => {
    const f = (l: number) => inkFactors(l, never).flow;
    expect(f(0.3)).toBeLessThan(1);
    expect(f(0.2)).toBeLessThan(f(0.3));
    expect(f(INK_DRY_FROM)).toBeLessThan(f(0.2));
  });

  it('never stops: an empty nib still leaves a faint scratch', () => {
    expect(inkFactors(0, never).flow).toBeGreaterThanOrEqual(INK_FLOOR * 0.99);
    expect(inkFactors(0, always).flow).toBeGreaterThan(0);
    expect(inkFactors(0, always).size).toBeGreaterThanOrEqual(0.65 - 1e-9);
  });

  it('breaks the line up only once dry', () => {
    expect(inkFactors(INK_DRY_FROM + 0.01, always).size).toBe(1);
    expect(inkFactors(0.02, always).flow).toBeLessThan(inkFactors(0.02, never).flow);
  });

  it('bad levels count as full', () => {
    expect(inkFactors(Number.NaN, always)).toEqual({ flow: 1, size: 1 });
    expect(DRY_STREAK_PX).toBeGreaterThan(2);
  });
});

describe('dip ink use', () => {
  it('one dip lasts perDip full-width strokes', () => {
    const size = 10;
    const used = inkUse(INK_STROKE_PX, size / 2, size, PER_DIP_DEFAULT);
    expect(used).toBeCloseTo(1 / PER_DIP_DEFAULT, 6);
  });

  it('a harder (wider) press uses ink faster than a hairline', () => {
    expect(inkUse(100, 5, 10, 2.5)).toBeGreaterThan(inkUse(100, 1, 10, 2.5) * 3);
    expect(inkUse(100, 0.01, 10, 2.5)).toBeGreaterThan(0); // floored
  });

  it('no movement, no ink', () => {
    expect(inkUse(0, 5, 10, 2.5)).toBe(0);
  });

  it('clamps ink per dip', () => {
    expect(coercePerDip(0)).toBe(1);
    expect(coercePerDip(99)).toBe(10);
    expect(coercePerDip('x')).toBe(PER_DIP_DEFAULT);
  });
});

describe('dip ink store', () => {
  it('is off by default', () => {
    expect(DEFAULT_DIP_INK.on).toBe(false);
    expect(sanitizeDipInk(null)).toEqual(DEFAULT_DIP_INK);
    expect(sanitizeDipInk({ on: 'yes', perDip: 50, wellPos: { x: 'a' } })).toEqual({ ...DEFAULT_DIP_INK, perDip: 10 });
  });

  it('applies to ink nibs only: the Ink brushes and the manga dip pens', () => {
    expect(isInkBrush('crowquill')).toBe(true);
    expect(isInkBrush('manga-g-pen')).toBe(true);
    expect(isInkBrush('manga-millipen')).toBe(false);
    expect(isInkBrush('pencil')).toBe(false);
    expect(isInkBrush('no-such-brush')).toBe(false);
  });

  it('a stroke starts with the ink left; dipping fills the nib', () => {
    setDipInkOn(false);
    expect(dipInkFor('crowquill')).toBeUndefined();
    setDipInkOn(true);
    expect(dipInkFor('crowquill')?.level).toBe(1);
    setInkLevel(0.3);
    expect(dipInkFor('crowquill')?.level).toBeCloseTo(0.3);
    expect(dipInkFor('pencil')).toBeUndefined();
    dipNib();
    expect(inkLevel()).toBe(1);
    setDipInkOn(false);
  });

  it('presets never carry dip ink', () => {
    expect(BRUSH_PRESETS.some((p) => 'dipInk' in p)).toBe(false);
  });
});
