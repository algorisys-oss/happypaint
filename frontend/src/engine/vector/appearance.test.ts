import { describe, expect, test } from 'bun:test';
import { expandAppearance, mapPaints, paintsOf, stackOf, withAppearance, type AppearanceEntry } from './appearance';
import { drawVectorSpecs, vectorSpecBounds, type VectorContext } from './vector-paths';
import { specHit } from './hit-test';
import { outlineStrokeSpecs } from './offset';
import { collectColors, remapColors } from './recolor-artwork';
import { affinePathSpec, pathSpecsBounds, type PathSpec, type PathStrokeStyle } from '../stroke/bezier-path';
import { pathElement } from '../../storage/svg-export';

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
const plain = (size: number, color: [number, number, number]): PathStrokeStyle => ({ kind: 'plain', brushId: '', size, color, opacity: 1 });
const stacked = (list: AppearanceEntry[]): PathSpec => ({ ...square(), appearance: list });

/** Records what a draw does: 'fill rgba(...)' / 'stroke rgba(...) w'. */
function recorder(): VectorContext & { log: string[] } {
  const log: string[] = [];
  const ctx = {
    log,
    fillStyle: '' as unknown,
    strokeStyle: '' as unknown,
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    miterLimit: 4,
    beginPath() {},
    moveTo() {},
    lineTo() {},
    bezierCurveTo() {},
    closePath() {},
    setLineDash() {},
    fill() {
      log.push(`fill ${ctx.fillStyle}`);
    },
    stroke() {
      log.push(`stroke ${ctx.strokeStyle} ${ctx.lineWidth}`);
    },
  };
  return ctx as unknown as VectorContext & { log: string[] };
}

describe('paintsOf', () => {
  test('a shape without a stack is its own single part (the same object)', () => {
    const s = square();
    const parts = paintsOf(s);
    expect(parts.length).toBe(1);
    expect(parts[0]).toBe(s);
  });

  test('without a base entry the shape’s own paint goes on top', () => {
    const parts = paintsOf(stacked([{ kind: 'stroke', stroke: plain(20, [0, 0, 1]) }]));
    expect(parts.length).toBe(2);
    expect(parts[0].stroke?.size).toBe(20);
    expect(parts[0].fill).toBeUndefined();
    expect(parts[1].fill?.color).toEqual([1, 0, 0]);
    expect(parts[1].stroke?.size).toBe(2);
    expect(parts.every((p) => !p.appearance)).toBe(true);
  });

  test('base places the shape’s own paint; hidden entries are left out', () => {
    const parts = paintsOf(
      stacked([
        { kind: 'base' },
        { kind: 'fill', fill: { color: [0, 1, 0], opacity: 0.5 } },
        { kind: 'stroke', stroke: plain(8, [0, 0, 1]), hidden: true },
      ]),
    );
    expect(parts.length).toBe(2);
    expect(parts[0].stroke?.size).toBe(2);
    expect(parts[1].fill?.color).toEqual([0, 1, 0]);
    expect(parts[1].stroke).toBeUndefined();
  });

  test('stackOf lists base on top when the stored list has none', () => {
    expect(stackOf(square()).map((e) => e.kind)).toEqual(['base']);
    expect(stackOf(stacked([{ kind: 'fill', fill: { color: [0, 0, 0], opacity: 1 } }])).map((e) => e.kind)).toEqual(['fill', 'base']);
  });

  test('withAppearance: a list of only base removes the field; strokes become plain, swatch links drop', () => {
    expect('appearance' in withAppearance(stacked([{ kind: 'fill', fill: { color: [0, 0, 0], opacity: 1 } }]), [{ kind: 'base' }])).toBe(false);
    const out = withAppearance(square(), [
      { kind: 'stroke', stroke: { ...plain(4, [0, 0, 0]), kind: 'brush', swatch: 'sw1' } },
      { kind: 'base' },
    ]);
    const e = out.appearance![0];
    expect(e.kind === 'stroke' && e.stroke.kind).toBe('plain');
    expect(e.kind === 'stroke' && e.stroke.swatch).toBeUndefined();
  });
});

describe('readers', () => {
  test('drawing: the stack in order, bottom first', () => {
    const ctx = recorder();
    drawVectorSpecs(ctx, [stacked([{ kind: 'stroke', stroke: plain(20, [0, 0, 1]) }, { kind: 'base' }, { kind: 'fill', fill: { color: [0, 1, 0], opacity: 0.5 } }])]);
    expect(ctx.log).toEqual(['stroke rgba(0, 0, 255, 1) 20', 'fill rgba(255, 0, 0, 1)', 'stroke rgba(0, 0, 0, 1) 2', 'fill rgba(0, 255, 0, 0.5)']);
  });

  test('drawing a shape without a stack is unchanged', () => {
    const ctx = recorder();
    drawVectorSpecs(ctx, [square()]);
    expect(ctx.log).toEqual(['fill rgba(255, 0, 0, 1)', 'stroke rgba(0, 0, 0, 1) 2']);
  });

  test('bounds reach the widest stroke in the stack', () => {
    const b = vectorSpecBounds(stacked([{ kind: 'stroke', stroke: plain(40, [0, 0, 1]) }]))!;
    // Half of 40 (round joins) + 1 px of antialiasing.
    expect(b.x).toBeCloseTo(-21, 6);
    expect(b.width).toBeCloseTo(142, 6);
    expect(pathSpecsBounds([stacked([{ kind: 'stroke', stroke: plain(40, [0, 0, 1]) }])])!.x).toBeCloseTo(-20, 6);
  });

  test('hit-testing counts the stack’s wide stroke', () => {
    const s = stacked([{ kind: 'stroke', stroke: plain(40, [0, 0, 1]) }]);
    expect(specHit(square(), { x: -15, y: 50 }, 0)).toBe(false);
    expect(specHit(s, { x: -15, y: 50 }, 0)).toBe(true);
  });

  test('a transform scales the stack’s strokes and moves its gradients', () => {
    const s = stacked([
      { kind: 'stroke', stroke: { ...plain(10, [0, 0, 1]), dash: [4, 2] } },
      { kind: 'fill', fill: { color: [0, 1, 0], opacity: 1, gradient: { kind: 'linear', stops: [{ offset: 0, color: [0, 1, 0], opacity: 1 }, { offset: 1, color: [0, 0, 0], opacity: 1 }], transform: { a: 100, b: 0, c: 0, d: 100, e: 0, f: 0 } } } },
    ]);
    const t = affinePathSpec(s, { a: 2, b: 0, c: 0, d: 2, e: 5, f: 0 });
    const [st, fi] = t.appearance!;
    expect(st.kind === 'stroke' && st.stroke.size).toBe(20);
    expect(st.kind === 'stroke' && st.stroke.dash).toEqual([8, 4]);
    expect(fi.kind === 'fill' && fi.fill.gradient!.transform).toEqual({ a: 200, b: 0, c: 0, d: 200, e: 5, f: 0 });
    expect(t.stroke!.size).toBe(4);
  });

  test('SVG export: one element per paint inside a group', () => {
    const svg = pathElement(stacked([{ kind: 'stroke', stroke: plain(20, [0, 0, 1]) }]));
    expect(svg.startsWith('<g>') && svg.endsWith('</g>')).toBe(true);
    expect(svg.match(/<path /g)!.length).toBe(2);
    expect(svg.indexOf('stroke="#0000ff"')).toBeLessThan(svg.indexOf('fill="#ff0000"'));
    expect(pathElement(square()).startsWith('<path')).toBe(true);
  });

  test('Recolour Artwork sees and changes the stack’s colours', () => {
    const s = stacked([{ kind: 'stroke', stroke: plain(20, [0, 0, 1]) }]);
    expect(collectColors([s]).map((c) => c.key).sort()).toEqual(['#000000', '#0000ff', '#ff0000']);
    const [r] = remapColors([s], new Map([['#0000ff', [0, 1, 1] as [number, number, number]]]));
    const e = r.appearance![0];
    expect(e.kind === 'stroke' && e.stroke.color).toEqual([0, 1, 1]);
    expect(r.fill!.color).toEqual([1, 0, 0]);
  });

  test('mapPaints returns the same spec when nothing changed', () => {
    const s = stacked([{ kind: 'stroke', stroke: plain(20, [0, 0, 1]) }]);
    expect(mapPaints(s, (f) => f, (x) => x)).toBe(s);
  });

  test('Outline Stroke outlines every stroke in the stack, in order', () => {
    const { specs, failed } = outlineStrokeSpecs(stacked([{ kind: 'stroke', stroke: plain(20, [0, 0, 1]) }]));
    expect(failed).toBe(false);
    // The wide blue band, then the red fill, then the thin black band.
    expect(specs.length).toBe(3);
    expect(specs.every((s) => !s.stroke && !s.appearance)).toBe(true);
    expect(specs.map((s) => s.fill!.color)).toEqual([[0, 0, 1], [1, 0, 0], [0, 0, 0]]);
  });

  test('Expand Appearance: separate shapes bottom first; the own paint keeps the id', () => {
    const parts = expandAppearance(stacked([{ kind: 'stroke', stroke: plain(20, [0, 0, 1]) }, { kind: 'base' }, { kind: 'fill', fill: { color: [0, 1, 0], opacity: 1 } }]));
    expect(parts.length).toBe(3);
    expect(parts.map((p) => p.id)).toEqual([undefined, 'sq', undefined]);
    expect(parts.every((p) => !p.appearance)).toBe(true);
  });
});
