import { describe, expect, test } from 'bun:test';
import { affinePathSpec, type PathSpec, type PathStrokeStyle, type Subpath } from '../stroke/bezier-path';
import {
  mergeDamage,
  applyStrokeStyle,
  cssRgba,
  dashFor,
  drawVectorSpecs,
  isVectorSpec,
  plainStrokePad,
  subpathsToSvgD,
  vectorSpecBounds,
  type VectorContext,
} from './vector-paths';

/**
 * Plain (exact) vector strokes, the first step of the vector port
 * (docs/pro-vector-roadmap.md). What these pin: a path becomes the same
 * commands for the canvas and for SVG; closed paths draw their closing curve;
 * the bounds never clip a miter or a square cap; brush strokes are left to the
 * brush engine; bad dashes fall back to solid.
 */

const square: Subpath = {
  closed: true,
  anchors: [
    { x: 0, y: 0, kind: 'corner' },
    { x: 10, y: 0, kind: 'corner' },
    { x: 10, y: 10, kind: 'corner' },
    { x: 0, y: 10, kind: 'corner' },
  ],
};
const arc: Subpath = {
  closed: false,
  anchors: [
    { x: 0, y: 0, outX: 5, outY: -5, kind: 'smooth' },
    { x: 20, y: 0, inX: -5, inY: -5, kind: 'smooth' },
  ],
};
const plain = (over: Partial<PathStrokeStyle> = {}): PathStrokeStyle => ({
  kind: 'plain',
  brushId: 'hard-round',
  size: 4,
  color: [0, 0, 0],
  opacity: 1,
  ...over,
});

/** A context that records what was drawn. */
function recorder() {
  const log: string[] = [];
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    miterLimit: 10,
    dash: [] as number[],
    moveTo: (x: number, y: number) => log.push(`M${x},${y}`),
    lineTo: (x: number, y: number) => log.push(`L${x},${y}`),
    bezierCurveTo: (...a: number[]) => log.push(`C${a.join(',')}`),
    closePath: () => log.push('Z'),
    beginPath: () => log.push('begin'),
    fill: (rule?: string) => log.push(`fill:${rule}:${ctx.fillStyle}`),
    stroke: () => log.push(`stroke:${ctx.strokeStyle}:${ctx.lineWidth}:${ctx.lineCap}:${ctx.lineJoin}:${ctx.dash.join('/')}`),
    setLineDash: (d: number[]) => (ctx.dash = d),
  };
  return { ctx: ctx as unknown as VectorContext & { dash: number[] }, log };
}

describe('subpathsToSvgD', () => {
  test('straight sides are lines; a closed path draws its closing side and closes', () => {
    expect(subpathsToSvgD([square])).toBe('M0 0 L10 0 L10 10 L0 10 L0 0 Z');
  });

  test('handles make cubics, with absolute control points', () => {
    expect(subpathsToSvgD([arc])).toBe('M0 0 C5 -5 15 -5 20 0');
  });

  test('a closed curve closes with a curve, not a straight line', () => {
    const loop: Subpath = {
      closed: true,
      anchors: [
        { x: 0, y: 0, inX: 0, inY: 5, outX: 0, outY: -5, kind: 'smooth' },
        { x: 10, y: 0, inX: 0, inY: -5, outX: 0, outY: 5, kind: 'smooth' },
      ],
    };
    expect(subpathsToSvgD([loop])).toBe('M0 0 C0 -5 10 -5 10 0 C10 5 0 5 0 0 Z');
  });

  test('rounds to two decimals and never writes -0', () => {
    expect(subpathsToSvgD([{ closed: false, anchors: [{ x: 1.23456, y: -0.0001, kind: 'corner' }, { x: 2, y: 3, kind: 'corner' }] }])).toBe(
      'M1.23 0 L2 3',
    );
  });
});

describe('bounds', () => {
  test('a miter join can reach miterLimit × half the width', () => {
    expect(plainStrokePad(plain({ join: 'miter', miterLimit: 4 }))).toBe(8);
    expect(plainStrokePad(plain({ join: 'round' }))).toBe(2);
    expect(plainStrokePad(plain({ cap: 'square' }))).toBeCloseTo(2 * Math.SQRT2, 9);
  });

  test('the box contains the control points, the stroke and 1px of antialiasing', () => {
    const b = vectorSpecBounds({ subpaths: [arc], stroke: plain({ size: 2 }) })!;
    // y reaches the control points at −5, then the 1px stroke half-width, then 1px.
    expect(b).toEqual({ x: -2, y: -7, width: 24, height: 9 });
    expect(vectorSpecBounds({ subpaths: [] })).toBeNull();
  });
});

describe('drawVectorSpecs', () => {
  test('fill under stroke, each with its own colour, even-odd', () => {
    const { ctx, log } = recorder();
    const spec: PathSpec = { subpaths: [square], fill: { color: [1, 0, 0], opacity: 0.5 }, stroke: plain({ dash: [6, 4] }) };
    drawVectorSpecs(ctx, [spec]);
    const fill = log.findIndex((l) => l.startsWith('fill:'));
    const stroke = log.findIndex((l) => l.startsWith('stroke:'));
    expect(fill).toBeGreaterThan(-1);
    expect(stroke).toBeGreaterThan(fill);
    expect(log[fill]).toBe('fill:evenodd:rgba(255, 0, 0, 0.5)');
    expect(log[stroke]).toBe('stroke:rgba(0, 0, 0, 1):4:round:round:6/4');
  });

  test('a brush stroke is left to the brush engine; its fill still draws', () => {
    const { ctx, log } = recorder();
    drawVectorSpecs(ctx, [{ subpaths: [square], fill: { color: [0, 0, 1], opacity: 1 }, stroke: { ...plain(), kind: 'brush' } }]);
    expect(log.some((l) => l.startsWith('stroke:'))).toBe(false);
    expect(log.some((l) => l.startsWith('fill:'))).toBe(true);
  });

  test("'stroke' draws only the stroke, in white (its coverage)", () => {
    const { ctx, log } = recorder();
    drawVectorSpecs(ctx, [{ subpaths: [square], fill: { color: [1, 0, 0], opacity: 1 }, stroke: plain({ color: [0, 1, 0] }) }], 'stroke');
    expect(log.some((l) => l.startsWith('fill:'))).toBe(false);
    expect(log.find((l) => l.startsWith('stroke:'))).toContain('rgba(255, 255, 255, 1)');
  });

  test('open subpaths do not fill', () => {
    const { ctx, log } = recorder();
    drawVectorSpecs(ctx, [{ subpaths: [arc], fill: { color: [1, 0, 0], opacity: 1 } }]);
    expect(log).toEqual([]);
  });
});

describe('style', () => {
  test('bad dash patterns draw solid, as SVG does', () => {
    for (const dash of [[0, 0], [-2, 4], [Number.NaN, 3]]) {
      const { ctx } = recorder();
      applyStrokeStyle(ctx, plain({ dash }), 'black');
      expect(ctx.dash).toEqual([]);
    }
  });

  test('dash presets scale with the width', () => {
    expect(dashFor('dash', 4)).toEqual([12, 8]);
    expect(dashFor('dot', 2)).toEqual([2, 3]);
    expect(dashFor('solid', 4)).toBeUndefined();
  });

  test('a transform scales the width and the dashes', () => {
    const t = affinePathSpec({ subpaths: [arc], stroke: plain({ size: 2, dash: [6, 4] }) }, { a: 3, b: 0, c: 0, d: 3, e: 0, f: 0 });
    expect(t.stroke!.size).toBe(6);
    expect(t.stroke!.dash).toEqual([18, 12]);
    expect(t.stroke!.kind).toBe('plain');
  });

  test('a layer is all-vector only when every stroke is plain', () => {
    expect(isVectorSpec({ subpaths: [square] })).toBe(true);
    expect(isVectorSpec({ subpaths: [square], stroke: plain() })).toBe(true);
    expect(isVectorSpec({ subpaths: [square], stroke: { ...plain(), kind: undefined } })).toBe(false);
  });

  test('css colours clamp', () => {
    expect(cssRgba([2, -1, 0.5], 1.5)).toBe('rgba(255, 0, 128, 1)');
  });
});

describe('mergeDamage', () => {
  test('far apart rects stay separate; overlapping ones merge', () => {
    const out = mergeDamage([{ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 5, width: 10, height: 10 }, { x: 500, y: 500, width: 10, height: 10 }, null]);
    expect(out).toEqual([{ x: 0, y: 0, width: 15, height: 15 }, { x: 500, y: 500, width: 10, height: 10 }]);
  });
  test('merging can cascade', () => {
    const out = mergeDamage([{ x: 0, y: 0, width: 10, height: 10 }, { x: 20, y: 0, width: 10, height: 10 }, { x: 8, y: 0, width: 14, height: 10 }]);
    expect(out).toEqual([{ x: 0, y: 0, width: 30, height: 10 }]);
  });
  test('pieces covering most of their union become the union', () => {
    const out = mergeDamage([{ x: 0, y: 0, width: 10, height: 10 }, { x: 11, y: 0, width: 10, height: 10 }]);
    expect(out).toEqual([{ x: 0, y: 0, width: 21, height: 10 }]);
  });
  test('too many pieces become the union', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ x: i * 100, y: 0, width: 5, height: 5 }));
    expect(mergeDamage(many, 16)).toEqual([{ x: 0, y: 0, width: 1905, height: 5 }]);
  });
});
