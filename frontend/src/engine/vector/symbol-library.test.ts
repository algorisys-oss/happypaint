import { describe, expect, test } from 'bun:test';
import type { PathSpec } from '../stroke/bezier-path';
import { makeSymbol, placeInstance } from './symbols';
import {
  deleteSymbol,
  instanceCounts,
  libraryMaster,
  mergeLibrary,
  nextSymbolName,
  renameSymbol,
  sanitizeSymbolLibrary,
  symbolEntries,
  upsertSymbol,
} from './symbol-library';

const square: PathSpec = {
  subpaths: [{ closed: true, anchors: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }] }],
  fill: { color: [1, 0, 0], opacity: 1 },
};

describe('symbol library', () => {
  const inst = makeSymbol([square], 'Star', 'S1', 'i1');
  const moved = placeInstance(inst, { a: 1, b: 0, c: 0, d: 1, e: 50, f: 0 }, 'i2');
  const layers = [{ paths: [...inst, ...moved] }, { paths: [square] }];

  test('counts instances per symbol', () => {
    expect(instanceCounts(layers).get('S1')).toBe(2);
  });

  test('merges symbols the instances use but the library lacks', () => {
    const merged = mergeLibrary([], layers);
    expect(merged.map((d) => [d.id, d.name])).toEqual([['S1', 'Star']]);
    expect(merged[0].master[0].subpaths[0].anchors[1]).toMatchObject({ x: 10, y: 0 });
    // A library entry wins over the instances, and keeps its own name.
    const lib = [{ id: 'S1', name: 'Renamed', master: [square] }];
    expect(mergeLibrary(lib, layers)[0].name).toBe('Renamed');
  });

  test('a symbol with no instances stays listed (the point of the library)', () => {
    const lib = upsertSymbol([], { id: 'S9', name: 'Orphan', master: [square] });
    const e = symbolEntries(lib, [{ paths: [] }]);
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ id: 'S9', instances: 0 });
    expect(libraryMaster(lib, [], 'S9')).toHaveLength(1);
  });

  test('rename changes the library and every instance', () => {
    const r = renameSymbol([], layers, 'S1', '  Badge ');
    expect(r.lib[0].name).toBe('Badge');
    expect(r.layers.size).toBe(1);
    expect(r.layers.get(0)!.every((p) => p.symbol?.name === 'Badge')).toBe(true);
  });

  test('delete only once no instances are left', () => {
    const lib = [{ id: 'S1', name: 'Star', master: [square] }];
    expect(deleteSymbol(lib, layers, 'S1')).toBeNull();
    expect(deleteSymbol(lib, [{ paths: [square] }], 'S1')).toEqual([]);
  });

  test('sanitize drops junk and duplicate ids', () => {
    const out = sanitizeSymbolLibrary([{ id: 'a', name: 'A', master: [square] }, { id: 'a', name: 'dup', master: [square] }, { id: 'b', master: [] }, null, 'x', { id: 'c', name: '', master: [square] }]);
    expect(out.map((d) => [d.id, d.name])).toEqual([['a', 'A'], ['c', 'Symbol']]);
    expect(sanitizeSymbolLibrary('nope')).toEqual([]);
  });

  test('next free name', () => {
    expect(nextSymbolName([{ name: 'Symbol 1' }, { name: 'Symbol 3' }])).toBe('Symbol 2');
  });
});
