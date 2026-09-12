import { describe, expect, test } from 'bun:test';
import type { LayerMeta } from '../engine/paint-engine';
import {
  EMPTY_FILTER,
  filterActive,
  filterTree,
  matchesFilter,
  type LayerFilter,
} from './layer-filter';

/**
 * The layer filter is the one piece of the Layers panel worth testing on its
 * own: it decides what an artist can and cannot see in a 40-layer file, and
 * getting the group rule wrong hides work rather than merely mis-sorting it.
 *
 * Run with `bun run test` (from `frontend/`).
 */

let n = 0;
function layer(name: string, extra: Partial<LayerMeta> = {}): LayerMeta {
  return {
    id: `l${++n}`,
    name,
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    kind: 'layer',
    clipped: false,
    locked: false,
    alphaLock: false,
    inheritAlpha: false,
    hasMask: false,
    maskActive: false,
    maskEnabled: true,
    ...extra,
  };
}
function group(name: string, children: LayerMeta[], extra: Partial<LayerMeta> = {}): LayerMeta {
  return layer(name, { kind: 'group', children, ...extra });
}
const filter = (f: Partial<LayerFilter>): LayerFilter => ({ ...EMPTY_FILTER, ...f });
// Recursive: groups nest (v0.179.0), so a fixed two levels would silently stop
// reporting anything deeper and a nested-group test would pass on nothing.
const names = (rows: LayerMeta[], depth = 0): string[] =>
  rows.flatMap((r) => [`${'  '.repeat(depth)}${r.name}`, ...names(r.children ?? [], depth + 1)]);

describe('filterActive', () => {
  test('an untouched filter is inactive', () => {
    expect(filterActive(EMPTY_FILTER)).toBe(false);
  });

  test('whitespace alone is not a search', () => {
    expect(filterActive(filter({ query: '   ' }))).toBe(false);
  });

  test('a query, a kind or an attribute each activate it', () => {
    expect(filterActive(filter({ query: 'hair' }))).toBe(true);
    expect(filterActive(filter({ kinds: ['text'] }))).toBe(true);
    expect(filterActive(filter({ attrs: ['locked'] }))).toBe(true);
  });
});

describe('matchesFilter — name search', () => {
  test('matches a substring, ignoring case', () => {
    const l = layer('Hair Shadow');
    expect(matchesFilter(l, filter({ query: 'shad' }))).toBe(true);
    expect(matchesFilter(l, filter({ query: 'HAIR' }))).toBe(true);
    expect(matchesFilter(l, filter({ query: 'skin' }))).toBe(false);
  });

  test('surrounding whitespace in the query is ignored', () => {
    expect(matchesFilter(layer('Lineart'), filter({ query: '  line  ' }))).toBe(true);
  });

  test('an empty query matches everything', () => {
    expect(matchesFilter(layer('anything'), EMPTY_FILTER)).toBe(true);
  });
});

describe('matchesFilter — kinds', () => {
  const paint = layer('Paint');
  const text = layer('Title', { texts: [{} as never] });
  const path = layer('Outline', { paths: [{} as never] });
  const adj = layer('Levels', { adjustmentKind: 'brightness-contrast' });
  const masked = layer('Skin', { hasMask: true });
  const grp = group('Folder', []);

  test('each kind picks out its own layers', () => {
    expect(matchesFilter(text, filter({ kinds: ['text'] }))).toBe(true);
    expect(matchesFilter(paint, filter({ kinds: ['text'] }))).toBe(false);
    expect(matchesFilter(path, filter({ kinds: ['path'] }))).toBe(true);
    expect(matchesFilter(adj, filter({ kinds: ['adjustment'] }))).toBe(true);
    expect(matchesFilter(grp, filter({ kinds: ['group'] }))).toBe(true);
    expect(matchesFilter(masked, filter({ kinds: ['mask'] }))).toBe(true);
  });

  test('"paint" means a plain pixel layer, not text/path/adjustment/group', () => {
    expect(matchesFilter(paint, filter({ kinds: ['paint'] }))).toBe(true);
    for (const other of [text, path, adj, grp]) {
      expect(matchesFilter(other, filter({ kinds: ['paint'] }))).toBe(false);
    }
  });

  test('a masked paint layer is still a paint layer', () => {
    expect(matchesFilter(masked, filter({ kinds: ['paint'] }))).toBe(true);
  });

  test('several kinds are OR-ed', () => {
    const f = filter({ kinds: ['text', 'adjustment'] });
    expect(matchesFilter(text, f)).toBe(true);
    expect(matchesFilter(adj, f)).toBe(true);
    expect(matchesFilter(paint, f)).toBe(false);
  });

  test('an empty texts/paths array is not an object layer', () => {
    expect(matchesFilter(layer('Baked', { texts: [] }), filter({ kinds: ['text'] }))).toBe(false);
    expect(matchesFilter(layer('Baked', { texts: [] }), filter({ kinds: ['paint'] }))).toBe(true);
  });
});

describe('matchesFilter — attributes', () => {
  test('each attribute picks out its own layers', () => {
    expect(matchesFilter(layer('a', { locked: true }), filter({ attrs: ['locked'] }))).toBe(true);
    expect(matchesFilter(layer('a', { visible: false }), filter({ attrs: ['hidden'] }))).toBe(true);
    expect(matchesFilter(layer('a', { clipped: true }), filter({ attrs: ['clipped'] }))).toBe(true);
    expect(matchesFilter(layer('a', { alphaLock: true }), filter({ attrs: ['alpha-locked'] }))).toBe(true);
    expect(matchesFilter(layer('a', { hasMask: true }), filter({ attrs: ['masked'] }))).toBe(true);
    expect(matchesFilter(layer('a', { blendMode: 'multiply' }), filter({ attrs: ['blended'] }))).toBe(true);
  });

  test('"blended" means a blend mode other than Normal', () => {
    expect(matchesFilter(layer('a'), filter({ attrs: ['blended'] }))).toBe(false);
  });

  test('a visible layer is not hidden, a normal layer is not locked', () => {
    const plain = layer('a');
    expect(matchesFilter(plain, filter({ attrs: ['hidden'] }))).toBe(false);
    expect(matchesFilter(plain, filter({ attrs: ['locked'] }))).toBe(false);
  });

  test('"selected" reads the panel\'s multi-selection, which is passed in', () => {
    const l = layer('a');
    const f = filter({ attrs: ['selected'] });
    expect(matchesFilter(l, f, new Set([l.id]))).toBe(true);
    expect(matchesFilter(l, f, new Set())).toBe(false);
    expect(matchesFilter(l, f)).toBe(false); // no selection supplied ⇒ nothing is selected
  });

  test('several attributes are OR-ed', () => {
    const f = filter({ attrs: ['locked', 'hidden'] });
    expect(matchesFilter(layer('a', { locked: true }), f)).toBe(true);
    expect(matchesFilter(layer('a', { visible: false }), f)).toBe(true);
    expect(matchesFilter(layer('a'), f)).toBe(false);
  });
});

describe('matchesFilter — combining dimensions', () => {
  test('query, kind and attribute are AND-ed', () => {
    const f = filter({ query: 'hair', kinds: ['text'], attrs: ['locked'] });
    expect(matchesFilter(layer('Hair', { texts: [{} as never], locked: true }), f)).toBe(true);
    expect(matchesFilter(layer('Skin', { texts: [{} as never], locked: true }), f)).toBe(false);
    expect(matchesFilter(layer('Hair', { locked: true }), f)).toBe(false);
    expect(matchesFilter(layer('Hair', { texts: [{} as never] }), f)).toBe(false);
  });
});

describe('filterTree', () => {
  const tree = (): LayerMeta[] => [
    layer('Background'),
    group('Faces', [layer('Face lines'), layer('Face colour', { locked: true })]),
    layer('Sky'),
  ];

  test('an inactive filter returns the tree untouched', () => {
    const t = tree();
    expect(filterTree(t, EMPTY_FILTER)).toBe(t);
  });

  test('keeps only the matching top-level layers', () => {
    expect(names(filterTree(tree(), filter({ query: 'sky' })))).toEqual(['Sky']);
  });

  test('a group is kept when a child matches, showing just the matching children', () => {
    expect(names(filterTree(tree(), filter({ query: 'colour' })))).toEqual([
      'Faces',
      '  Face colour',
    ]);
  });

  test('a group matched on its OWN name keeps all of its children', () => {
    expect(names(filterTree(tree(), filter({ query: 'faces' })))).toEqual([
      'Faces',
      '  Face lines',
      '  Face colour',
    ]);
  });

  test('a group whose name and children both miss is dropped entirely', () => {
    expect(names(filterTree(tree(), filter({ query: 'zzz' })))).toEqual([]);
  });

  /**
   * Nested groups (v0.179.0). The filter walks the tree, so a match three
   * levels down pulls its whole chain of ancestors onto the screen — and the
   * "a group matched on its own name keeps everything under it" rule keeps
   * holding at depth.
   */
  const deepTree = (): LayerMeta[] => [
    layer('Background'),
    group('Character', [
      group('Head', [layer('Hair'), group('Face', [layer('Eyes'), layer('Mouth')])]),
      layer('Body'),
    ]),
  ];

  test('a match three levels down keeps every ancestor above it', () => {
    expect(names(filterTree(deepTree(), filter({ query: 'eyes' })))).toEqual([
      'Character',
      '  Head',
      '    Face',
      '      Eyes',
    ]);
  });

  test('a nested group matched on its own name keeps everything under it', () => {
    expect(names(filterTree(deepTree(), filter({ query: 'face' })))).toEqual([
      'Character',
      '  Head',
      '    Face',
      '      Eyes',
      '      Mouth',
    ]);
  });

  test('a deep branch that misses entirely is dropped, siblings survive', () => {
    expect(names(filterTree(deepTree(), filter({ query: 'body' })))).toEqual([
      'Character',
      '  Body',
    ]);
  });

  test('children are searched for attributes too', () => {
    expect(names(filterTree(tree(), filter({ attrs: ['locked'] })))).toEqual([
      'Faces',
      '  Face colour',
    ]);
  });

  test('filtering by group kind keeps the groups with their contents', () => {
    expect(names(filterTree(tree(), filter({ kinds: ['group'] })))).toEqual([
      'Faces',
      '  Face lines',
      '  Face colour',
    ]);
  });

  test('the original tree is never mutated', () => {
    const t = tree();
    const before = JSON.stringify(t);
    filterTree(t, filter({ query: 'colour' }));
    expect(JSON.stringify(t)).toBe(before);
  });

  test('stack order is preserved', () => {
    const t = tree();
    expect(names(filterTree(t, filter({ kinds: ['paint', 'group'] })))).toEqual([
      'Background',
      'Faces',
      '  Face lines',
      '  Face colour',
      'Sky',
    ]);
  });
});
