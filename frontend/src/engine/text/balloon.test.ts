import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  balloonExtraLocalPoints,
  balloonPad,
  specAabb,
  sameBalloon,
  specFontSize,
  type BalloonSpec,
  type TextSpec,
} from './text-renderer';

/**
 * Speech balloons (docs/manga-spec.md P3).
 *
 * Drawing needs a Canvas2D context, which bun does not have, so what is pinned
 * here is the half that is pure — the extent maths — plus a source-level check
 * that both draw branches go through the one shared helper. That extent maths
 * is exactly where the spec warns the bug will be: "textSpecBounds and
 * textObjectQuad must grow to the balloon+tail union, or hit-testing and the
 * transform box hug the glyphs".
 *
 * Run with `bun run test` (from `frontend/`).
 */

const spec = (over: Partial<TextSpec> = {}): TextSpec => ({
  text: 'hi',
  fontFamily: 'system-ui, sans-serif',
  fontSizePx: 40,
  color: '#000000',
  align: 'left',
  lineHeight: 1.2,
  bold: false,
  italic: false,
  letterSpacing: 0,
  x: 100,
  y: 200,
  rotation: 0,
  ...over,
});

const balloon = (over: Partial<BalloonSpec> = {}): BalloonSpec => ({ shape: 'oval', fill: '#ffffff', ...over });

describe('balloon padding', () => {
  test('no balloon, no padding', () => {
    expect(balloonPad(spec(), 40)).toBe(0);
  });

  test('scales with the font size, so it stays proportional at any size', () => {
    const s = spec({ balloon: balloon() });
    expect(balloonPad(s, 80)).toBeCloseTo(balloonPad(s, 40) * 2, 6);
  });

  test('an outline adds half its width — the stroke straddles the edge', () => {
    const plain = balloonPad(spec({ balloon: balloon() }), 40);
    const outlined = balloonPad(spec({ balloon: balloon({ stroke: '#000', strokeWidth: 10 }) }), 40);
    expect(outlined - plain).toBeCloseTo(5, 6);
  });

  test('a stroke width with no stroke colour is not counted', () => {
    expect(balloonPad(spec({ balloon: balloon({ strokeWidth: 10 }) }), 40)).toBeCloseTo(
      balloonPad(spec({ balloon: balloon() }), 40), 6);
  });
});

describe('specFontSize', () => {
  test('is the plain size, or the largest run size in rich text', () => {
    expect(specFontSize(spec())).toBe(40);
    expect(specFontSize(spec({ runs: [{ text: 'a', fontSizePx: 12 }, { text: 'b', fontSizePx: 90 }] }))).toBe(90);
    // A run with no size of its own falls back to the object's.
    expect(specFontSize(spec({ runs: [{ text: 'a' }] }))).toBe(40);
  });
});

/**
 * The tail is why a scalar `pad` cannot describe a balloon's extent: padding is
 * uniform, a tail is directional and can sit arbitrarily far from the text.
 */
describe('tail extent points', () => {
  test('no tail, no extra points', () => {
    expect(balloonExtraLocalPoints(spec({ balloon: balloon() }))).toEqual([]);
    expect(balloonExtraLocalPoints(spec())).toEqual([]);
  });

  test('the tip is included', () => {
    const pts = balloonExtraLocalPoints(spec({ balloon: balloon({ tail: { x: 300, y: -180 } }) }));
    expect(pts).toContainEqual([300, -180]);
  });

  test('the tail’s own width is included, so a wide tail is not clipped', () => {
    const pts = balloonExtraLocalPoints(spec({ balloon: balloon({ tail: { x: 300, y: -180, width: 40 } }) }));
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    expect(Math.min(...xs)).toBe(280);
    expect(Math.max(...xs)).toBe(320);
    expect(Math.min(...ys)).toBe(-200);
    expect(Math.max(...ys)).toBe(-160);
  });
});

describe('bounds grow to the balloon and its tail', () => {
  const W = 120;
  const H = 60;

  test('a bare block is its own bounds', () => {
    const a = specAabb(spec(), W, H, 0);
    expect([a.minX, a.minY, a.maxX, a.maxY]).toEqual([100, 200, 220, 260]);
  });

  test('padding grows the box on every side', () => {
    const a = specAabb(spec(), W, H, 10);
    expect([a.minX, a.minY, a.maxX, a.maxY]).toEqual([90, 190, 230, 270]);
  });

  /** The failure the spec warns about: bounds that clip the tail. */
  test('a tail pointing away from the block extends the bounds to reach it', () => {
    const s = spec({ balloon: balloon({ tail: { x: 400, y: -300, width: 0 } }) });
    const without = specAabb(s, W, H, 0);
    const withTail = specAabb(s, W, H, 0, balloonExtraLocalPoints(s));
    expect(without.maxX).toBe(220);
    expect(withTail.maxX).toBe(100 + 400);
    expect(withTail.minY).toBe(200 - 300);
  });

  test('the tail rotates with the object rather than staying axis-aligned', () => {
    // Local coordinates are the whole reason the tail needs no transform of its
    // own — it goes through the same rotate as the block.
    // The tail must clear the rotated BLOCK too — under a quarter turn the far
    // block corner (blockW, 0) already maps to y = spec.y + blockW.
    const s = spec({ rotation: Math.PI / 2, balloon: balloon({ tail: { x: 400, y: 0, width: 0 } }) });
    const a = specAabb(s, W, H, 0, balloonExtraLocalPoints(s));
    // +x local becomes +y world under a quarter turn.
    expect(a.maxY).toBeCloseTo(200 + 400, 6);
    // …and the block's own extent is unaffected by where the tail points.
    expect(specAabb(s, W, H, 0).maxY).toBeCloseTo(200 + W, 6);
  });

  test('a tail inside the block does not shrink the bounds', () => {
    const s = spec({ balloon: balloon({ tail: { x: 10, y: 10, width: 0 } }) });
    const a = specAabb(s, W, H, 20, balloonExtraLocalPoints(s));
    expect([a.minX, a.minY, a.maxX, a.maxY]).toEqual([80, 180, 240, 280]);
  });
});

/**
 * The plain and rich-text draw paths are two branches that have repeatedly lost
 * a field in this codebase — something added to one and not the other, with no
 * error anywhere. The balloon is written once; this pins that both call it.
 */
describe('one balloon renderer, both draw paths', () => {
  const src = readFileSync(join(import.meta.dir, 'text-renderer.ts'), 'utf8');
  const bodyOf = (name: string) => {
    const i = src.indexOf(`function ${name}(`);
    expect(i).toBeGreaterThan(-1);
    return src.slice(i, src.indexOf('\n}\n', i));
  };

  test('the plain path draws the balloon', () => {
    expect(bodyOf('drawSpec')).toMatch(/drawBalloon\(ctx, spec,/);
  });

  test('the rich-text path draws it too', () => {
    expect(bodyOf('drawSpecRuns')).toMatch(/drawBalloon\(ctx, spec,/);
  });

  test('there is exactly one implementation to keep in step', () => {
    expect(src.match(/^function drawBalloon\(/gm)?.length ?? 0).toBe(1);
  });

  test('the tail is part of the body path, not a second fill', () => {
    // One combined path is what leaves no seam where the tail meets the wall,
    // and what makes joined balloons work later with no polygon boolean.
    const body = bodyOf('drawBalloon');
    expect(body.match(/ctx\.fill\(\)/g)?.length).toBe(1);
    expect(body.indexOf('b.tail')).toBeLessThan(body.indexOf('ctx.fill()'));
  });
});

/**
 * The extent maths above is exercised directly, but the two *callers* are what
 * the spec actually warns about — and they need a canvas, so they cannot be
 * called here. Pinned at source level instead (the `save-safety.test.ts`
 * technique): a caller that stops passing the tail points compiles, runs, and
 * silently clips every balloon's tail out of its bounds.
 */
describe('the bounds callers include the balloon', () => {
  const src = readFileSync(join(import.meta.dir, 'text-renderer.ts'), 'utf8');
  const bodyOf = (name: string) => {
    const i = src.indexOf(`export function ${name}(`);
    expect(i).toBeGreaterThan(-1);
    return src.slice(i, src.indexOf('\n}\n', i));
  };

  test('textSpecBounds passes the tail points through', () => {
    expect(bodyOf('textSpecBounds')).toMatch(/balloonExtraLocalPoints\(spec\)/);
  });

  test('textObjectQuad grows to the balloon and tail', () => {
    // Otherwise the transform box hugs the glyphs and you cannot grab your own
    // balloon — the failure docs/manga-spec.md P3 calls out by name.
    const body = bodyOf('textObjectQuad');
    expect(body).toMatch(/balloonExtraLocalPoints\(spec\)/);
    expect(body).toMatch(/balloonPad\(spec,/);
  });

  test('bgColor keeps its historical box', () => {
    // Growing it would move the handles on every label already out there, so
    // the balloon path is deliberately the only one that widens the quad.
    expect(bodyOf('textObjectQuad')).toMatch(/!spec\.balloon && extra\.length === 0/);
  });
});

describe('sameBalloon (artist round 36)', () => {
  const b: BalloonSpec = { shape: 'oval', fill: '#fff', stroke: '#000', strokeWidth: 3, tail: { x: 1, y: 2, width: 8 } };
  test('absent equals absent, not a balloon', () => {
    expect(sameBalloon(undefined, undefined)).toBe(true);
    expect(sameBalloon(b, undefined)).toBe(false);
    expect(sameBalloon(undefined, b)).toBe(false);
  });
  test('key order does not matter; any field change does', () => {
    expect(sameBalloon(b, { tail: { width: 8, y: 2, x: 1 }, strokeWidth: 3, stroke: '#000', fill: '#fff', shape: 'oval' })).toBe(true);
    expect(sameBalloon(b, { ...b, shape: 'cloud' })).toBe(false);
    expect(sameBalloon(b, { ...b, fill: '#eee' })).toBe(false);
    expect(sameBalloon(b, { ...b, tail: undefined })).toBe(false);
    expect(sameBalloon(b, { ...b, tail: { x: 1, y: 3, width: 8 } })).toBe(false);
  });
});
