import { describe, expect, test } from 'bun:test';
import { controlsOf, EASE_PRESETS, easeLabel, easePath, spanAt, tickStep, valueRange, withKeyOnCurve, withPropKeyMoved, withSmoothKey, withSpanEase } from './curve';
import { easeValue, evaluateTrack, type Key } from './keyframes';
import { easeAt, sanitizeMotion, withEaseAt, type AnimMotion } from './motion';

const at = (m: AnimMotion | undefined, t: number) => evaluateTrack(m!.x!, t)!;
const samples = Array.from({ length: 81 }, (_, i) => i / 4); // 0..20 by quarter frames

describe('curve editor maths', () => {
  test('every preset starts at 0 and ends at 1, and stays finite', () => {
    for (const p of EASE_PRESETS) {
      expect(easeValue(p.ease, 0, p.bez)).toBeCloseTo(0, 6);
      expect(easeValue(p.ease, 1, p.bez)).toBeCloseTo(1, 6);
      for (let i = 0; i <= 50; i++) expect(Math.abs(easeValue(p.ease, i / 50, p.bez))).toBeLessThan(1.6);
      expect(easePath(p, 40, 30)).toMatch(/^M0/);
    }
    expect(new Set(EASE_PRESETS.map((p) => p.id)).size).toBe(EASE_PRESETS.length);
  });

  test('bounces survive a file; an unknown ease reads as linear', () => {
    const m = sanitizeMotion({ x: [{ t: 0, v: 0, ease: 'bounceOut' }, { t: 5, v: 1, ease: 'wobble' }] })!;
    expect(m.x!.map((k) => k.ease)).toEqual(['bounceOut', undefined]);
  });

  test('controls: a named ease shows its handles, Hold and bounces have none', () => {
    expect(controlsOf({ ease: 'easeIn' })).toEqual([0.42, 0, 1, 1]);
    expect(controlsOf({ ease: 'hold' })).toBeNull();
    expect(controlsOf({ ease: 'elasticOut' })).toBeNull();
    const c = controlsOf({})!;
    for (let i = 0; i <= 10; i++) expect(easeValue('bezier', i / 10, c)).toBeCloseTo(i / 10, 6);
  });

  test('adding a key on the curve does not change the motion', () => {
    for (const p of EASE_PRESETS.filter((q) => controlsOf(q) || q.ease === 'hold')) {
      const m: AnimMotion = { x: [{ t: 0, v: 10, ease: p.ease, ...(p.bez ? { bez: p.bez } : {}) }, { t: 20, v: 210 }] };
      for (const t of [1, 7, 13, 19]) {
        const cut = withKeyOnCurve(m, 'x', t);
        expect(cut!.x!.length).toBe(3);
        for (const s of samples) expect(Math.abs(at(cut, s) - at(m, s))).toBeLessThan(0.02);
      }
    }
    expect(withKeyOnCurve({ x: [{ t: 0, v: 1 }] }, 'x', 0)!.x!.length).toBe(1);
  });

  test('a key moves between its neighbours and never onto them', () => {
    const m: AnimMotion = { x: [{ t: 0, v: 0 }, { t: 5, v: 1, ease: 'hold' }, { t: 9, v: 2 }], y: [{ t: 5, v: 7 }] };
    expect(withPropKeyMoved(m, 'x', 5, 30, 4, 40)).toMatchObject({ t: 8 });
    const r = withPropKeyMoved(m, 'x', 5, -3, 4, 40);
    expect(r.t).toBe(1);
    expect(r.motion!.x![1]).toEqual({ t: 1, v: 4, ease: 'hold' });
    expect(r.motion!.y).toEqual([{ t: 5, v: 7 }]); // the other property stays
    expect(withPropKeyMoved(m, 'x', 9, 90, 2, 40).t).toBe(40);
    expect(m.x![1].t).toBe(5); // the input is untouched
  });

  test('Smooth leaves no corner, and is flat at a peak', () => {
    const slope = (m: AnimMotion | undefined, t: number, d: number) => (at(m, t + d) - at(m, t)) / d;
    const rising = withSmoothKey({ x: [{ t: 0, v: 0 }, { t: 10, v: 20 }, { t: 20, v: 100 }] }, 'x', 10);
    expect(slope(rising, 10, -0.01)).toBeCloseTo(5, 1);
    expect(slope(rising, 10, 0.01)).toBeCloseTo(5, 1);
    const peak = withSmoothKey({ x: [{ t: 0, v: 0 }, { t: 10, v: 100 }, { t: 20, v: 0 }] }, 'x', 10);
    expect(Math.abs(slope(peak, 10, 0.01))).toBeLessThan(0.1);
    expect(Math.max(...samples.map((s) => at(peak, s)))).toBeLessThanOrEqual(100.001);
  });

  test('an ease can go to one property or to all at that key, and drops old handles', () => {
    const k = (): Key[] => [{ t: 0, v: 0, ease: 'bezier', bez: [0.1, 0.2, 0.3, 0.4] }, { t: 5, v: 1 }];
    const m: AnimMotion = { x: k(), y: k() };
    const one = withSpanEase(m, ['x'], 0, 'easeIn')!;
    expect(one.x![0]).toEqual({ t: 0, v: 0, ease: 'easeIn' });
    expect(one.y).toEqual(m.y!);
    expect(easeAt(one, 0)).toBe('mixed');
    expect(easeAt(m, 0)).toBe('bezier');
    expect(easeAt(withSpanEase(m, ['x'], 0, 'bezier', [0.5, 0, 0.5, 1]), 0)).toBe('mixed');
    expect(withEaseAt(m, 0, 'hold')!.x![0].bez).toBeUndefined();
  });

  test('labels, spans, ticks and ranges', () => {
    expect(easeLabel({})).toBe('Linear');
    expect(easeLabel({ ease: 'bezier', bez: [0.34, 1.56, 0.64, 1] })).toBe('Back out (overshoots)');
    expect(easeLabel({ ease: 'bezier', bez: [0.3, 1.5, 0.6, 1] })).toBe('Custom curve');
    const ks: Key[] = [{ t: 2, v: 0 }, { t: 8, v: 5 }];
    expect(spanAt(ks, 0)!.key.t).toBe(2);
    expect(spanAt(ks, 8)).toMatchObject({ key: { t: 8 }, prev: { t: 2 }, next: undefined });
    expect(spanAt([], 0)).toBeNull();
    expect(tickStep(100, 5)).toBe(20);
    expect(tickStep(3, 8, true)).toBe(1);
    const [lo, hi] = valueRange([{ t: 0, v: 0, ease: 'bezier', bez: [0.34, 1.56, 0.64, 1] }, { t: 10, v: 100 }], 0, 10);
    expect(lo).toBe(0);
    expect(hi).toBeGreaterThan(105); // the overshoot is in view
  });
});
