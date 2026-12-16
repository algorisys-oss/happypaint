import { describe, expect, test } from 'bun:test';
import { affineEffects, rng, roughenOf, shadowCopy, shadowOf, withoutShadow, type RoughenEffect, type ShadowEffect } from './effects';
import { geometryOf, bakeCorners } from './live-corners';
import { canExpand, expandAppearance, expandDropsShadow, paintsOf } from './appearance';
import { vectorSpecBounds } from './vector-paths';
import { specHit } from './hit-test';
import { outlineStrokeSpecs, offsetSpec } from './offset';
import { styled } from './pathfinder';
import { affinePathSpec, type PathSpec } from '../stroke/bezier-path';
import { buildSvg, pathElement } from '../../storage/svg-export';

const square = (): PathSpec => ({
  subpaths: [
    {
      closed: true,
      anchors: [
        { x: 0, y: 0, kind: 'corner' },
        { x: 100, y: 0, kind: 'corner' },
        { x: 100, y: 100, kind: 'corner' },
        { x: 0, y: 100, kind: 'corner' },
      ],
    },
  ],
  fill: { color: [1, 0, 0], opacity: 1 },
  stroke: { kind: 'plain', brushId: '', size: 2, color: [0, 0, 0], opacity: 1 },
  id: 'sq',
});
const rough = (o: Partial<RoughenEffect> = {}): RoughenEffect => ({ kind: 'roughen', size: 5, detail: 10, seed: 42, ...o });
const shadow = (o: Partial<ShadowEffect> = {}): ShadowEffect => ({ kind: 'shadow', dx: 10, dy: 20, blur: 4, color: [0, 0, 0], opacity: 0.5, ...o });

describe('roughen', () => {
  test('a shape without effects draws its own points (the same array)', () => {
    const s = square();
    expect(geometryOf(s)).toBe(s.subpaths);
  });

  test('resamples to `detail` points per 100 px, each moved by at most `size`', () => {
    const s = { ...square(), effects: [rough()] };
    const g = geometryOf(s);
    // Perimeter 400 px × 10 / 100 = 40 points.
    expect(g[0].anchors.length).toBe(40);
    expect(g[0].closed).toBe(true);
    for (const a of g[0].anchors) {
      // Each point started on the square's edge, so it is within 5 of it on both axes.
      const dx = Math.min(Math.abs(a.x), Math.abs(a.x - 100));
      const dy = Math.min(Math.abs(a.y), Math.abs(a.y - 100));
      expect(Math.min(dx, dy)).toBeLessThanOrEqual(5 + 1e-9);
      expect(a.x).toBeGreaterThanOrEqual(-5 - 1e-9);
      expect(a.x).toBeLessThanOrEqual(105 + 1e-9);
    }
    // Not left on the edge: at least some points moved.
    expect(g[0].anchors.some((a) => Math.min(Math.abs(a.x), Math.abs(a.x - 100), Math.abs(a.y), Math.abs(a.y - 100)) > 0.5)).toBe(true);
  });

  test('the same seed gives the same edge; a new seed a different one', () => {
    const a = geometryOf({ ...square(), effects: [rough()] });
    const b = geometryOf({ ...square(), effects: [rough()] });
    const c = geometryOf({ ...square(), effects: [rough({ seed: 43 })] });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(c));
  });

  test('smooth gives curved points; hidden or zero size does nothing', () => {
    const g = geometryOf({ ...square(), effects: [rough({ smooth: true })] });
    expect(g[0].anchors.every((a) => a.kind === 'smooth' && a.outX !== undefined)).toBe(true);
    const s = square();
    expect(geometryOf({ ...s, effects: [rough({ hidden: true })] })).toBe(s.subpaths);
    expect(geometryOf({ ...s, effects: [rough({ size: 0 })] })).toBe(s.subpaths);
  });

  test('bounds reach the moved points; clicking follows the rough edge', () => {
    const s = { ...square(), effects: [rough({ size: 10 })] };
    const b = vectorSpecBounds(s)!;
    // Stroke 1 + roughen 10·√2 + 1.
    expect(b.x).toBeCloseTo(-(1 + 10 * Math.SQRT2 + 1), 6);
    for (const a of geometryOf(s)[0].anchors) {
      expect(a.x).toBeGreaterThanOrEqual(b.x);
      expect(a.y).toBeLessThanOrEqual(b.y + b.height);
    }
    expect(specHit(s, { x: 50, y: 50 }, 0)).toBe(true);
  });

  test('bakeCorners makes the edge real points and removes the effect (applied once)', () => {
    const s = { ...square(), effects: [rough(), shadow()] };
    const baked = bakeCorners(s);
    expect(roughenOf(baked)).toBeNull();
    expect(shadowOf(baked)).not.toBeNull();
    expect(JSON.stringify(baked.subpaths)).toBe(JSON.stringify(geometryOf(s)));
    expect(geometryOf(baked)).toBe(baked.subpaths);
  });

  test('Offset Path and Outline Stroke do not roughen their result twice', () => {
    const s = { ...square(), effects: [rough()] };
    const off = offsetSpec(s, 5).spec!;
    expect(roughenOf(off)).toBeNull();
    const out = outlineStrokeSpecs(s).specs;
    expect(out.length).toBe(2);
    for (const p of out) expect(roughenOf(p)).toBeNull();
    // The kept fill is the rough outline itself.
    expect(JSON.stringify(out[0].subpaths)).toBe(JSON.stringify(geometryOf(s)));
  });

  test('a Pathfinder result keeps the donor style but not its roughen', () => {
    const out = styled({ ...square(), effects: [rough(), shadow()] }, square().subpaths);
    expect(roughenOf(out)).toBeNull();
    expect(shadowOf(out)).not.toBeNull();
  });

  test('scales with the shape', () => {
    const s = affinePathSpec({ ...square(), effects: [rough({ size: 4 })] }, { a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 });
    expect(roughenOf(s)!.size).toBe(8);
  });

  test('rng is deterministic and in [0, 1)', () => {
    const a = rng(7);
    const b = rng(7);
    for (let i = 0; i < 100; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v >= 0 && v < 1).toBe(true);
    }
  });
});

describe('drop shadow', () => {
  test('bounds reach the shadow: offset plus 3σ of blur', () => {
    const b = vectorSpecBounds({ ...square(), effects: [shadow()] })!;
    // Own: -2 .. 102. Shadow: moved (10, 20), spread 1.5·4 + 1 = 7.
    expect(b.x).toBeCloseTo(-2, 6);
    expect(b.y).toBeCloseTo(-2, 6);
    expect(b.x + b.width).toBeCloseTo(102 + 10 + 7, 6);
    expect(b.y + b.height).toBeCloseTo(102 + 20 + 7, 6);
  });

  test('is not clickable, and parts handed on carry none', () => {
    const s = { ...square(), effects: [shadow()], appearance: [{ kind: 'stroke' as const, stroke: { kind: 'plain' as const, brushId: '', size: 8, color: [0, 0, 1] as [number, number, number], opacity: 1 } }] };
    expect(specHit(s, { x: 108, y: 115 }, 0)).toBe(false);
    for (const p of paintsOf(s)) expect(p.effects).toBeUndefined();
  });

  test('the offset turns and scales with the shape', () => {
    // Rotate 90°: (x, y) → (−y, x).
    const s = affinePathSpec({ ...square(), effects: [shadow()] }, { a: 0, b: 1, c: -1, d: 0, e: 0, f: 0 });
    const sh = shadowOf(s)!;
    expect(sh.dx).toBeCloseTo(-20, 9);
    expect(sh.dy).toBeCloseTo(10, 9);
    expect(sh.blur).toBeCloseTo(4, 9);
    const big = affineEffects([shadow()], { a: 3, b: 0, c: 0, d: 3 })[0] as ShadowEffect;
    expect([big.dx, big.dy, big.blur]).toEqual([30, 60, 12]);
  });

  test('SVG: a group with an feDropShadow filter in <defs> (σ = blur / 2)', () => {
    const s = { ...square(), effects: [shadow()] };
    const svg = buildSvg({ width: 200, height: 200, nodes: [{ kind: 'vector', name: 'V', opacity: 1, visible: true, blend: 'normal', specs: [s] } as never] });
    expect(svg).toContain('<feDropShadow dx="10" dy="20" stdDeviation="2" flood-color="#000000" flood-opacity="0.5"/>');
    expect(svg).toMatch(/<g filter="url\(#shadow1\)"><path /);
    // Without <defs> to write to, the shape goes out plain.
    expect(pathElement(s).startsWith('<path ')).toBe(true);
  });

  test('PDF copy: moved by the offset, every paint in the shadow colour', () => {
    const c = shadowCopy({ ...square(), effects: [shadow()] })!;
    expect(c.subpaths[0].anchors[0]).toMatchObject({ x: 10, y: 20 });
    expect(c.fill!.color).toEqual([0, 0, 0]);
    expect(c.fill!.opacity).toBe(0.5);
    expect(c.stroke!.color).toEqual([0, 0, 0]);
    expect(c.effects).toBeUndefined();
    expect(shadowCopy(square())).toBeNull();
    expect(shadowCopy({ ...square(), effects: [shadow({ hidden: true })] })).toBeNull();
  });

  test('withoutShadow keeps other effects and is the same object without a shadow', () => {
    const s = square();
    expect(withoutShadow(s)).toBe(s);
    expect(withoutShadow({ ...s, effects: [shadow(), rough()] }).effects).toEqual([rough()]);
    expect(withoutShadow({ ...s, effects: [shadow()] }).effects).toBeUndefined();
  });
});

describe('Expand Appearance with effects', () => {
  test('a roughen alone expands to the real rough points; a lone shadow stays', () => {
    const s = { ...square(), effects: [rough(), shadow()] };
    expect(canExpand(s)).toBe(true);
    expect(expandDropsShadow(s)).toBe(false);
    const out = expandAppearance(s);
    expect(out.length).toBe(1);
    expect(roughenOf(out[0])).toBeNull();
    expect(shadowOf(out[0])).not.toBeNull();
    expect(out[0].subpaths[0].anchors.length).toBe(40);
  });

  test('with a stack the shadow is dropped (and reported)', () => {
    const s = { ...square(), effects: [shadow()], appearance: [{ kind: 'stroke' as const, stroke: { kind: 'plain' as const, brushId: '', size: 8, color: [0, 0, 1] as [number, number, number], opacity: 1 } }] };
    expect(expandDropsShadow(s)).toBe(true);
    const out = expandAppearance(s);
    expect(out.length).toBe(2);
    for (const p of out) expect(p.effects).toBeUndefined();
  });

  test('a plain shape has nothing to expand', () => {
    expect(canExpand(square())).toBe(false);
    expect(canExpand({ ...square(), effects: [shadow()] })).toBe(false);
  });
});
