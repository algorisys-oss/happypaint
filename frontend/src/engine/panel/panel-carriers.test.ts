import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Panels ride on layer GROUPS, and every carrier writes its group branch by
 * hand. That is the ~30-site registration tax `docs/manga-spec.md` §2.1 warns
 * about, and this repo's whole history with it is bad: `.happypaint` dropped
 * `holdFrames`/`animRole`/`animTrack` at five points, and `paths` was missing
 * from five carriers for the entire life of the Pen tool.
 *
 * So the rule is mechanical and testable: **a group branch that spreads
 * `animMetaOf` must also spread `panelMetaOf`.** Both ride groups, both are
 * one-place modules, and any branch carrying one and not the other is a bug
 * waiting to be found by an artist rather than by this file.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const SRC = join(import.meta.dir, '..', '..');
const read = (rel: string) => readFileSync(join(SRC, rel), 'utf8');

/** Every carrier that serialises, deserialises or rebuilds a layer tree. */
const CARRIERS = [
  'engine/paint-engine.ts',
  'storage/happypaint-file.ts',
  'storage/recording-file.ts',
  'storage/recording-replay.ts',
  'storage/import-document.ts',
  'routes/editor.tsx',
];

/** Lines that spread anim meta on a node that also carries `children` — i.e. a group. */
const groupBranchLines = (src: string) =>
  src.split('\n').filter((l) => l.includes('animMetaOf(') && l.includes('children'));

describe('every group branch carries the panel spec', () => {
  for (const file of CARRIERS) {
    const src = read(file);
    const branches = groupBranchLines(src);
    if (branches.length === 0) continue;

    test(`${file} — ${branches.length} group branch(es), all spreading panelMetaOf`, () => {
      for (const line of branches) expect(line).toContain('panelMetaOf(');
    });
  }

  test('the carriers actually contain group branches — the scan is not vacuous', () => {
    // Without this, deleting every branch would make the suite above pass.
    const total = CARRIERS.reduce((n, f) => n + groupBranchLines(read(f)).length, 0);
    expect(total).toBeGreaterThanOrEqual(6);
  });
});

/**
 * The native file format hand-copied the animation fields at four points rather
 * than using the one-place spread — the exact fragility `animation-meta.ts`
 * exists to remove, sitting in the carrier that matters most. Converted while
 * adding panels (v0.174.5); pinned so it cannot drift back.
 *
 * Scoped to `storage/` on purpose. `paint-engine.ts` also names these fields,
 * legitimately: `layerMeta` builds the UI's own shape (not a serialized one)
 * and the loader assigns them onto a rebuilt group. Neither is a carrier that
 * can silently drop a field on write.
 */
describe('no storage carrier hand-copies one-place metadata', () => {
  const STORAGE = CARRIERS.filter((f) => f.startsWith('storage/'));
  for (const file of STORAGE) {
    test(`${file} spreads it instead of naming the fields`, () => {
      const src = read(file);
      // Report the offending lines, not the whole file.
      const offenders = src
        .split('\n')
        .filter((l) => /holdFrames: \w+\.holdFrames|animTrack: \w+\.animTrack/.test(l))
        .map((l) => l.trim());
      expect(offenders).toEqual([]);
    });
  }
});

describe('the loader restores what the writers store', () => {
  test('restoreLayers assigns the panel onto the rebuilt group', () => {
    // A writer with no reader round-trips to nothing, which is how this class
    // of bug hides — it looks like the feature simply does not persist.
    expect(read('engine/paint-engine.ts')).toMatch(/group\.panel = s\.panel/);
  });

  test('layerMeta publishes it, so the UI can tell a panel group from a plain one', () => {
    expect(read('engine/paint-engine.ts')).toMatch(/panel: isGroup\(n\) \? n\.panel : undefined/);
  });
});
