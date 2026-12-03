import { describe, expect, test } from 'bun:test';
import { affinePathSpec, type PathSpec } from '../stroke/bezier-path';
import { clonePathSpec, scaleObjectSpecs, translateObjectSpecs } from '../object-specs';
import {
  expandToInstances,
  instanceParts,
  makeSymbol,
  placeInstance,
  redefineSymbol,
  reinstance,
  soleInstance,
  symbolMaster,
  symbolsIn,
  unlinked,
} from './symbols';

const square = (x: number, y: number, s = 10): PathSpec => ({
  subpaths: [
    {
      closed: true,
      anchors: [
        { x, y, kind: 'corner' },
        { x: x + s, y, kind: 'corner' },
        { x: x + s, y: y + s, kind: 'corner' },
        { x, y: y + s, kind: 'corner' },
      ],
    },
  ],
  fill: { color: [1, 0, 0], opacity: 1 },
});
const first = (p: PathSpec) => p.subpaths[0].anchors[0];
let n = 0;
const ids = () => `i${++n}`;

describe('symbols', () => {
  test('makeSymbol links the parts as one instance at identity', () => {
    const parts = makeSymbol([square(0, 0), square(20, 0)], 'Symbol 1', 'S', 'A');
    expect(parts.every((p) => p.symbol?.id === 'S' && p.symbol.instance === 'A')).toBe(true);
    expect(parts[0].symbol!.transform).toEqual({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
  });

  test('transforms carry the link: affine, clone, document translate and scale', () => {
    const [p] = makeSymbol([square(0, 0)], 'S1', 'S', 'A');
    const moved = affinePathSpec(p, { a: 2, b: 0, c: 0, d: 2, e: 5, f: 7 });
    expect(moved.symbol!.transform).toEqual({ a: 2, b: 0, c: 0, d: 2, e: 5, f: 7 });
    expect(clonePathSpec(moved).symbol).toEqual(moved.symbol);
    expect(translateObjectSpecs({ paths: [moved] }, 1, 1).paths![0].symbol!.transform.e).toBe(6);
    expect(scaleObjectSpecs({ paths: [moved] }, 3, 3).paths![0].symbol!.transform.a).toBe(6);
  });

  test('instances select as a whole; plain shapes alone', () => {
    const a = makeSymbol([square(0, 0), square(20, 0)], 'S1', 'S', 'A');
    const b = makeSymbol([square(0, 50)], 'S1', 'S', 'B');
    const paths = [a[0], square(100, 100), a[1], b[0]];
    expect(instanceParts(paths, 2)).toEqual([0, 2]);
    expect(instanceParts(paths, 1)).toEqual([1]);
    expect(expandToInstances(paths, [0, 3])).toEqual([0, 2, 3]);
    expect(soleInstance(paths, [0, 2])?.instance).toBe('A');
    expect(soleInstance(paths, [0])).toBeNull();
    expect(soleInstance(paths, [0, 2, 3])).toBeNull();
  });

  test('reinstance gives copies new instance ids, one per instance', () => {
    const a = makeSymbol([square(0, 0), square(20, 0)], 'S1', 'S', 'A');
    const copy = reinstance(a, ids);
    expect(copy[0].symbol!.instance).not.toBe('A');
    expect(copy[0].symbol!.instance).toBe(copy[1].symbol!.instance);
    expect(unlinked(copy[0]).symbol).toBeUndefined();
  });

  test('the master comes back from a placed instance; Place puts a new one', () => {
    const a = makeSymbol([square(0, 0)], 'S1', 'S', 'A');
    const placed = a.map((p) => affinePathSpec(p, { a: 1, b: 0, c: 0, d: 1, e: 100, f: 50 }));
    const master = symbolMaster([{ paths: placed }], 'S')!;
    expect(first(master[0])).toMatchObject({ x: 0, y: 0 });
    const inst = placeInstance(master, { a: 1, b: 0, c: 0, d: 1, e: 300, f: 0 }, 'C');
    expect(first(inst[0])).toMatchObject({ x: 300, y: 0 });
    expect(inst[0].symbol!.instance).toBe('C');
    expect(symbolsIn([{ paths: [...placed, ...inst] }])).toEqual([{ id: 'S', name: 'S1', instances: 2 }]);
  });

  test('Redefine rebuilds the other instances from the edited one, each in its own place', () => {
    const base = makeSymbol([square(0, 0)], 'S1', 'S', 'A');
    // Instance B: doubled and moved to (100, 100), on another layer, between two plain shapes.
    const b = placeInstance(base, { a: 2, b: 0, c: 0, d: 2, e: 100, f: 100 }, 'B');
    // Edit instance A: recolour it and add a second part.
    const edited: PathSpec[] = [
      { ...base[0], fill: { color: [0, 0, 1], opacity: 1 } },
      { ...square(20, 0, 5), symbol: { ...base[0].symbol! } },
    ];
    const layers = [{ paths: edited }, { paths: [square(500, 500), ...b, square(600, 600)] }];
    const out = redefineSymbol(layers, edited, [0, 1])!;
    expect([...out.keys()]).toEqual([1]);
    const l1 = out.get(1)!;
    expect(l1.length).toBe(4);
    expect(first(l1[0]).x).toBe(500);
    expect(l1[1].fill!.color).toEqual([0, 0, 1]);
    expect(first(l1[1])).toMatchObject({ x: 100, y: 100 });
    expect(first(l1[2])).toMatchObject({ x: 140, y: 100 }); // (20, 0) doubled, moved
    expect(l1[2].subpaths[0].anchors[2]).toMatchObject({ x: 150, y: 110 });
    expect(l1[1].symbol!.instance).toBe('B');
    expect(l1[2].symbol!.instance).toBe('B');
    expect(first(l1[3]).x).toBe(600);
  });

  test('canvas crop and resize move and scale a gradient with its shape', () => {
    const g: PathSpec = { ...square(0, 0), fill: { color: [1, 0, 0], opacity: 1, gradient: { kind: 'linear', transform: { a: 10, b: 0, c: 0, d: 10, e: 0, f: 0 }, stops: [{ offset: 0, color: [1, 0, 0], opacity: 1 }] } } };
    expect(translateObjectSpecs({ paths: [g] }, 5, 6).paths![0].fill!.gradient!.transform).toEqual({ a: 10, b: 0, c: 0, d: 10, e: 5, f: 6 });
    expect(scaleObjectSpecs({ paths: [g] }, 2, 3).paths![0].fill!.gradient!.transform).toEqual({ a: 20, b: 0, c: 0, d: 30, e: 0, f: 0 });
  });
});

describe('shape ids (link targets)', () => {
  const base = { subpaths: [{ closed: false, anchors: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }], id: 'shape1' };
  test('copies drop the id; a new symbol keeps it; geometry results drop it', () => {
    expect(reinstance([base])[0].id).toBeUndefined();
    expect(base.id).toBe('shape1'); // the original keeps it
    expect(makeSymbol([base], 'Symbol 1')[0].id).toBe('shape1');
    expect(unlinked(base).id).toBeUndefined();
  });
});
