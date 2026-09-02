import { describe, expect, test } from 'bun:test';
import { focusLines, speedLines } from './speed-lines';
import type { Subpath } from './bezier-path';

/**
 * Manga effect lines (docs/manga-spec.md P4). Pure geometry — no GL, no brush,
 * no document — so unlike most engine work this can be pinned exhaustively.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const ends = (s: Subpath) => [s.anchors[0], s.anchors[s.anchors.length - 1]];
const len = (s: Subpath) => {
  const [a, b] = ends(s);
  return Math.hypot(b.x - a.x, b.y - a.y);
};
const dist = (p: { x: number; y: number }, c: { x: number; y: number }) => Math.hypot(p.x - c.x, p.y - c.y);
const CENTER = { x: 400, y: 300 };

describe('focus lines', () => {
  test('produce the requested number of straight two-anchor segments', () => {
    const out = focusLines({ center: CENTER, count: 24, innerRadius: 60, outerRadius: 400 });
    expect(out).toHaveLength(24);
    for (const s of out) {
      expect(s.anchors).toHaveLength(2);
      expect(s.closed).toBe(false);
      // Straight: a stroked path with no handles is what the brush engine wants.
      expect(s.anchors.every((a) => a.inX === undefined && a.outX === undefined)).toBe(true);
    }
  });

  /**
   * The detail that makes focus lines read. Real ones stop short of their
   * centre so the subject stays clear; converging them to a point makes a black
   * blob and destroys the effect.
   */
  test('leave the centre clear — no line starts inside the inner radius', () => {
    const out = focusLines({ center: CENTER, count: 40, innerRadius: 80, outerRadius: 500, jitter: 0.5, seed: 7 });
    for (const s of out) {
      const [a] = ends(s);
      expect(dist(a, CENTER)).toBeGreaterThanOrEqual(80 - 1e-6);
    }
  });

  test('every line points exactly at the centre', () => {
    const out = focusLines({ center: CENTER, count: 16, innerRadius: 50, outerRadius: 300, jitter: 0.6, seed: 3 });
    for (const s of out) {
      const [a, b] = ends(s);
      // Both endpoints share a bearing from the centre ⇒ the segment is radial.
      expect(Math.atan2(a.y - CENTER.y, a.x - CENTER.x)).toBeCloseTo(
        Math.atan2(b.y - CENTER.y, b.x - CENTER.x), 6);
    }
  });

  test('all lines reach the outer radius — a ragged OUTER edge looks unfinished', () => {
    const out = focusLines({ center: CENTER, count: 20, innerRadius: 40, outerRadius: 250, jitter: 0.9, seed: 5 });
    for (const s of out) expect(dist(ends(s)[1], CENTER)).toBeCloseTo(250, 6);
  });

  test('jitter varies where lines START, so the inner edge is not a ring', () => {
    const none = focusLines({ center: CENTER, count: 20, innerRadius: 40, outerRadius: 250, jitter: 0, seed: 5 });
    const some = focusLines({ center: CENTER, count: 20, innerRadius: 40, outerRadius: 250, jitter: 0.7, seed: 5 });
    expect(new Set(none.map((s) => Math.round(len(s)))).size).toBe(1);
    expect(new Set(some.map((s) => Math.round(len(s)))).size).toBeGreaterThan(3);
  });

  test('a sweep makes a fan rather than a full burst', () => {
    const out = focusLines({ center: CENTER, count: 12, innerRadius: 30, outerRadius: 200, startAngle: 0, sweep: Math.PI / 2 });
    for (const s of out) {
      const a = Math.atan2(ends(s)[1].y - CENTER.y, ends(s)[1].x - CENTER.x);
      expect(a).toBeGreaterThanOrEqual(-1e-6);
      expect(a).toBeLessThanOrEqual(Math.PI / 2 + 1e-6);
    }
  });
});

describe('speed lines', () => {
  const W = 800;
  const H = 600;

  test('produce the requested count, all parallel to each other', () => {
    const out = speedLines({ angle: 0.4, count: 30, width: W, height: H });
    expect(out).toHaveLength(30);
    const bearing = (s: Subpath) => {
      const [a, b] = ends(s);
      return Math.atan2(b.y - a.y, b.x - a.x);
    };
    const first = bearing(out[0]);
    for (const s of out) expect(bearing(s)).toBeCloseTo(first, 6);
  });

  /**
   * The projection maths exists for this: a fan at 37° has to cover the page
   * just as completely as one at 0°, or the corners are left bare.
   */
  test('cover the region at any angle', () => {
    // Measured in the fan's OWN axes, not x/y. Along the lines, each one must
    // cross the whole region. Across them, the lanes are centred — so the
    // outermost line sits half a lane inside the edge, which is correct even
    // spacing rather than a gap, and the span is within one lane of full.
    for (const angle of [0, 0.3, Math.PI / 4, 1.2, Math.PI / 2, 2.5]) {
      const count = 60;
      const out = speedLines({ angle, count, width: W, height: H });
      const dir = { x: Math.cos(angle), y: Math.sin(angle) };
      const perp = { x: -dir.y, y: dir.x };
      const alongExtent = Math.abs(dir.x) * W + Math.abs(dir.y) * H;
      const acrossExtent = Math.abs(perp.x) * W + Math.abs(perp.y) * H;

      for (const s of out) expect(len(s)).toBeGreaterThanOrEqual(alongExtent - 1e-6);

      const lanes = out.map((s) => {
        const [a, b] = ends(s);
        const mx = (a.x + b.x) / 2 - W / 2;
        const my = (a.y + b.y) / 2 - H / 2;
        return mx * perp.x + my * perp.y;
      });
      const span = Math.max(...lanes) - Math.min(...lanes);
      expect(span).toBeGreaterThan(acrossExtent - (acrossExtent / count) - 1e-6);
    }
  });

  test('lanes are evenly spaced without jitter', () => {
    const out = speedLines({ angle: 0, count: 10, width: W, height: H });
    const ys = out.map((s) => ends(s)[0].y).sort((a, b) => a - b);
    const gaps = ys.slice(1).map((y, i) => y - ys[i]);
    for (const g of gaps) expect(g).toBeCloseTo(gaps[0], 6);
  });

  test('jitter shortens lines from one end only', () => {
    const out = speedLines({ angle: 0, count: 20, width: W, height: H, jitter: 0.8, seed: 11 });
    expect(new Set(out.map((s) => Math.round(len(s)))).size).toBeGreaterThan(3);
    // The far end stays put, so the fan keeps one clean edge.
    for (const s of out) expect(ends(s)[1].x).toBeCloseTo(ends(out[0])[1].x, 6);
  });
});

/**
 * A recording replays the command that generated these, so a re-roll that
 * produced different lines would not match its own log — the same reason the
 * glitch shader carries a fixed seed.
 */
describe('determinism', () => {
  test('the same seed gives byte-identical geometry', () => {
    const a = focusLines({ center: CENTER, count: 30, innerRadius: 50, outerRadius: 300, jitter: 0.6, angleJitter: 0.8, seed: 42 });
    const b = focusLines({ center: CENTER, count: 30, innerRadius: 50, outerRadius: 300, jitter: 0.6, angleJitter: 0.8, seed: 42 });
    expect(a).toEqual(b);
    const c = speedLines({ angle: 0.7, count: 25, width: 800, height: 600, jitter: 0.5, spacingJitter: 0.5, seed: 42 });
    const d = speedLines({ angle: 0.7, count: 25, width: 800, height: 600, jitter: 0.5, spacingJitter: 0.5, seed: 42 });
    expect(c).toEqual(d);
  });

  test('different seeds give different geometry', () => {
    const a = focusLines({ center: CENTER, count: 30, innerRadius: 50, outerRadius: 300, jitter: 0.6, seed: 1 });
    const b = focusLines({ center: CENTER, count: 30, innerRadius: 50, outerRadius: 300, jitter: 0.6, seed: 2 });
    expect(a).not.toEqual(b);
  });
});

describe('degenerate input is a no-op, never a throw', () => {
  test('zero or negative counts', () => {
    expect(focusLines({ center: CENTER, count: 0, innerRadius: 10, outerRadius: 100 })).toEqual([]);
    expect(focusLines({ center: CENTER, count: -5, innerRadius: 10, outerRadius: 100 })).toEqual([]);
    expect(speedLines({ angle: 0, count: 0, width: 100, height: 100 })).toEqual([]);
  });

  test('a zero-size region or radius', () => {
    expect(speedLines({ angle: 0, count: 10, width: 0, height: 100 })).toEqual([]);
    expect(speedLines({ angle: 0, count: 10, width: 100, height: 0 })).toEqual([]);
    expect(focusLines({ center: CENTER, count: 10, innerRadius: 0, outerRadius: 0 })).toEqual([]);
  });

  test('an inner radius past the outer one is clamped, not inverted', () => {
    // Would otherwise emit lines pointing backwards through the centre.
    const out = focusLines({ center: CENTER, count: 8, innerRadius: 500, outerRadius: 100 });
    for (const s of out) {
      const [a, b] = ends(s);
      expect(dist(a, CENTER)).toBeLessThanOrEqual(dist(b, CENTER) + 1e-6);
    }
  });
});
