import { describe, expect, test } from 'bun:test';
import { pigmentMix } from './pigment';
import { rgb01ToHsv, type Rgb } from './color';

/**
 * Kubelka-Munk pigment mixing — the behaviour that must not regress, and the
 * property that was missing until v0.165.1: **continuity**.
 *
 * The canonical cases below are the ones the model was tuned for (yellow over
 * blue makes green; red over blue stays violet rather than detouring through
 * green). They pin the *destinations*. The continuity block pins the *path* —
 * a mix ramp is something an artist sees as a gradient or a smudge, so a step
 * in the middle of it shows up as a visible band edge.
 *
 * Note the interior-only bound. Near t=0 and t=1 the ramp is legitimately
 * steep: a trace of a strongly absorbing pigment really does swing the mix
 * (that is tinting strength, and it is the model being right). What must not
 * happen is a jump in the *middle*, where nothing physical changes suddenly.
 *
 * Run with `bun test` (from `frontend/`).
 */

const YELLOW: Rgb = [0.98, 0.82, 0.05];
const BLUE: Rgb = [0.05, 0.25, 0.75];
const RED: Rgb = [0.85, 0.11, 0.13];
const GREEN: Rgb = [0.12, 0.6, 0.24];
const CYAN: Rgb = [0.05, 0.68, 0.78];
const ORANGE: Rgb = [0.95, 0.5, 0.06];
const MAGENTA: Rgb = [0.8, 0.1, 0.6];
const WHITE: Rgb = [1, 1, 1];

const dist = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('pigmentMix — endpoints and identity', () => {
  // Exact to within float dust: the spectral round-trip is an identity on
  // paper (T·B = I) but not bit-for-bit in IEEE arithmetic. 1e-10 is twelve
  // orders of magnitude below anything 8-bit output could show.
  test('t=0 and t=1 return the endpoints', () => {
    pigmentMix(YELLOW, BLUE, 0).forEach((c, i) => expect(c).toBeCloseTo(YELLOW[i], 10));
    pigmentMix(YELLOW, BLUE, 1).forEach((c, i) => expect(c).toBeCloseTo(BLUE[i], 10));
  });

  test('mixing a colour with itself is that colour at every t', () => {
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const out = pigmentMix(RED, RED, t);
      out.forEach((c, i) => expect(c).toBeCloseTo(RED[i], 6));
    }
  });
});

describe('pigmentMix — the mixes it exists to get right', () => {
  test('yellow into blue makes GREEN, not grey', () => {
    const mid = pigmentMix(YELLOW, BLUE, 0.5);
    expect(mid[1]).toBeGreaterThan(mid[0]); // greener than it is red
    expect(mid[1]).toBeGreaterThan(mid[2]); // greener than it is blue
    const { h, s } = rgb01ToHsv(...(mid as [number, number, number]));
    expect(h).toBeGreaterThan(70);
    expect(h).toBeLessThan(160);
    expect(s).toBeGreaterThan(0.35); // a real green, not a washed-out one
  });

  test('red into blue stays on the violet side — it never detours through green', () => {
    for (let i = 1; i < 10; i++) {
      const mid = pigmentMix(RED, BLUE, i / 10);
      expect(mid[1]).toBeLessThan(Math.max(mid[0], mid[2]));
    }
  });

  test('adding white lightens instead of staying dark', () => {
    const tint = pigmentMix(RED, WHITE, 0.7);
    const value = Math.max(...tint);
    expect(value).toBeGreaterThan(Math.max(...RED));
  });
});

describe('pigmentMix — continuity through the middle of the ramp', () => {
  // Every pair an artist might drag a gradient between, including the
  // near-complementary ones whose mixes pass through murk.
  const PAIRS: Array<[string, Rgb, Rgb]> = [
    ['yellow→blue', YELLOW, BLUE],
    ['red→green', RED, GREEN],
    ['cyan→orange', CYAN, ORANGE],
    ['magenta→green', MAGENTA, GREEN],
    ['red→blue', RED, BLUE],
  ];

  /** Largest distance between neighbouring samples of the ramp. */
  const worstStep = (a: Rgb, b: Rgb, n: number, lo = 0.02, hi = 0.98) => {
    let worst = 0;
    let prev = pigmentMix(a, b, lo);
    for (let i = 1; i <= n; i++) {
      const cur = pigmentMix(a, b, lo + ((hi - lo) * i) / n);
      worst = Math.max(worst, dist(prev, cur));
      prev = cur;
    }
    return worst;
  };

  // The test is REFINEMENT, not a magnitude. Sample a smooth ramp four times
  // more finely and its largest step falls to about a quarter; a genuine
  // discontinuity keeps the same size however finely you look, because the jump
  // is always there between two neighbouring samples. That distinguishes a
  // broken mix from one that is merely steep — and near-complementary pigments
  // are legitimately steep where the mix flips which one dominates.
  //
  // Before v0.165.1 red→green sat at ~0.11 for every n (ratio ≈ 1.0): two hard
  // predicates inside chromaRestore rebuilt the colour differently on each side
  // of a threshold the ramp crossed mid-way.
  const SMOOTH_ENOUGH = 0.45; // ideal 0.25; a jump scores ~1.0

  for (const [name, a, b] of PAIRS) {
    test(`${name} is continuous — its worst step shrinks when sampled finer`, () => {
      const coarse = worstStep(a, b, 400);
      const fine = worstStep(a, b, 1600);
      const ratio = fine / coarse;
      if (ratio > SMOOTH_ENOUGH) {
        throw new Error(
          `${name}: worst step ${coarse.toFixed(4)} → ${fine.toFixed(4)} at 4× resolution ` +
            `(ratio ${ratio.toFixed(2)}, expected ≤ ${SMOOTH_ENOUGH}) — that is a jump, not a slope`,
        );
      }
      expect(ratio).toBeLessThanOrEqual(SMOOTH_ENOUGH);
    });
  }

  test('no pair ramps so steeply that it reads as a band edge', () => {
    for (const [name, a, b] of PAIRS) {
      const worst = worstStep(a, b, 1600);
      if (worst > 0.05) throw new Error(`${name}: step of ${worst.toFixed(4)} at n=1600`);
      expect(worst).toBeLessThanOrEqual(0.05);
    }
  });
});
