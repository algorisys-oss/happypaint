import { describe, expect, test } from 'bun:test';
import { STYLE_STEPS, styleSteps, type StyleStepCounts } from './style-renderer';

const none: StyleStepCounts = { ds: 0, og: false, st: 0, po: false, go: 0, co: 0, sa: false, ig: false, is: 0, bv: false };

/**
 * Steps the style shader would draw for these counts, straight from the
 * table above its main(): a repeatable kind's instance i sits at base + 3 - i
 * and draws when i < n. Strokes draw at one of three bases depending on their
 * position, so any stroke instance makes its slot drawable in all three.
 */
function drawable(c: StyleStepCounts): number[] {
  const out: number[] = [];
  for (let step = 0; step < STYLE_STEPS; step++) {
    const inst = (base: number, n: number) => step >= base && step < base + 4 && 3 - (step - base) < n;
    if (
      inst(0, c.ds) || (step === 4 && c.og) || inst(5, c.st) || (step === 9 && c.po) || inst(10, c.go) ||
      inst(14, c.co) || (step === 18 && c.sa) || (step === 19 && c.ig) || inst(20, c.is) || inst(24, c.st) ||
      step === 28 || ((step === 29 || step === 30) && c.bv) || inst(31, c.st)
    ) out.push(step);
  }
  return out;
}

describe('styleSteps', () => {
  test('no effects: only the body merge', () => {
    expect(styleSteps(none)).toEqual([28]);
  });

  test('one drop shadow visits its own slot and the merge', () => {
    expect(styleSteps({ ...none, ds: 1 })).toEqual([3, 28]);
  });

  test('a stroke is listed at all three positions, top instance last', () => {
    expect(styleSteps({ ...none, st: 2 })).toEqual([7, 8, 26, 27, 28, 33, 34]);
  });

  test('every drawable step is listed, ascending, for many count mixes', () => {
    const counts = [0, 1, 2, 3, 4];
    for (const ds of counts) for (const st of counts) for (const go of [0, 4]) for (const is of [0, 2])
      for (const flags of [false, true]) {
        const c: StyleStepCounts = { ds, og: flags, st, po: !flags, go, co: 4 - st, sa: flags, ig: !flags, is, bv: flags };
        const steps = styleSteps(c);
        expect(steps).toEqual(drawable(c));
        expect([...steps].sort((a, b) => a - b)).toEqual(steps);
        expect(steps.length).toBeLessThanOrEqual(STYLE_STEPS);
      }
  });

  test('counts above four are capped like the uniform arrays', () => {
    expect(styleSteps({ ...none, co: 9 })).toEqual([14, 15, 16, 17, 28]);
  });
});
