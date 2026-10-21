import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LABEL_META_FIELDS, labelMetaOf } from './label-meta';

/**
 * Colour labels and group collapse ride on layer nodes, and every carrier
 * writes its branches by hand — the ~30-site registration tax that has already
 * cost this repo twice (`.happypaint` dropped `holdFrames`/`animRole`/
 * `animTrack` at five points; `paths` was missing from five carriers for the
 * whole life of the Pen tool). `panel-carriers.test.ts` is the same test for
 * panels; this is its sibling.
 *
 * The rule is mechanical: **a branch that spreads `animMetaOf` must also spread
 * `labelMetaOf`.** Unlike panels, these ride BOTH node kinds — a colour label
 * belongs to any row — so this covers the layer branches too, not just groups.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const SRC = join(import.meta.dir, '..');
const read = (rel: string) => readFileSync(join(SRC, rel), 'utf8');

/** Every carrier that serialises, deserialises or rebuilds a layer tree. */
const CARRIERS = [
  'engine/paint-engine.ts',
  'storage/happypaint-file.ts',
  'storage/recording-file.ts',
  'storage/recording-replay.ts',
  'storage/import-document.ts',
  'storage/decode-stored-node.ts',
];

/**
 * Lines that spread anim meta. `paint-engine.ts` writes one branch across
 * several lines, so a spread that opens a multi-line object is matched by
 * looking at the whole statement, not the single line.
 */
const animSpreadStatements = (src: string): string[] => {
  const lines = src.split('\n');
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].includes('animMetaOf(')) continue;
    // The statement is this line plus the next two — enough to hold a spread
    // that was wrapped for width, and short enough not to swallow a sibling.
    out.push(lines.slice(i, i + 3).join('\n'));
  }
  return out;
};

describe('every carrier branch carries the organisational metadata', () => {
  for (const file of CARRIERS) {
    const src = read(file);
    const branches = animSpreadStatements(src);
    if (branches.length === 0) continue;

    test(`${file} — ${branches.length} branch(es), all spreading labelMetaOf`, () => {
      for (const b of branches) expect(b).toContain('labelMetaOf(');
    });
  }

  test('the carriers actually contain branches — the scan is not vacuous', () => {
    // Without this, deleting every branch would make the suite above pass.
    const total = CARRIERS.reduce((n, f) => n + animSpreadStatements(read(f)).length, 0);
    expect(total).toBeGreaterThanOrEqual(12);
  });
});

describe('no storage carrier hand-copies the fields instead of spreading', () => {
  for (const file of CARRIERS.filter((f) => f.startsWith('storage/'))) {
    test(`${file} spreads it instead of naming the fields`, () => {
      const offenders = read(file)
        .split('\n')
        .filter((l) => /colorLabel: \w+\.colorLabel|collapsed: \w+\.collapsed/.test(l))
        .map((l) => l.trim());
      expect(offenders).toEqual([]);
    });
  }
});

describe('the loader restores what the writers store', () => {
  const engine = read('engine/paint-engine.ts');

  test('restoreLayers assigns both fields onto the rebuilt group', () => {
    // A writer with no reader round-trips to nothing, which is how this class
    // of bug hides — it looks like the feature simply does not persist.
    expect(engine).toMatch(/group\.colorLabel = s\.colorLabel/);
    expect(engine).toMatch(/group\.collapsed = s\.collapsed/);
  });

  test('restoreLayers assigns the label onto a rebuilt paint layer', () => {
    expect(engine).toMatch(/layer\.colorLabel = s\.colorLabel/);
  });

  test('layersMeta publishes both, so the panel can draw them', () => {
    expect(engine).toMatch(/colorLabel: n\.colorLabel/);
    expect(engine).toMatch(/collapsed: isGroup\(n\) \? n\.collapsed : undefined/);
  });

  test('a duplicated layer keeps its label', () => {
    expect(engine).toMatch(/Object\.assign\(copy, animMetaOf\(source\), labelMetaOf\(source\)[,)]/);
  });
});

describe('labelMetaOf', () => {
  test('picks both fields when present', () => {
    expect(labelMetaOf({ colorLabel: 'red', collapsed: true })).toEqual({
      colorLabel: 'red',
      collapsed: true,
    });
  });

  test('absent stays absent — an unlabelled document serializes as before', () => {
    expect(labelMetaOf({})).toEqual({});
    expect(Object.keys(labelMetaOf({ colorLabel: 'blue' }))).toEqual(['colorLabel']);
  });

  test('collapsed: false is preserved, not treated as absent', () => {
    // `false` is falsy but meaningful on the wire; a truthiness test here would
    // silently drop a deliberately-expanded group back to the default.
    expect(labelMetaOf({ collapsed: false })).toEqual({ collapsed: false });
  });

  test('the field list and the copier agree', () => {
    const all = { colorLabel: 'green', collapsed: true } as const;
    expect(Object.keys(labelMetaOf(all)).sort()).toEqual([...LABEL_META_FIELDS].sort());
  });
});
