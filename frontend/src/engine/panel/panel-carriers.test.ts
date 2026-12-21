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
  'storage/decode-stored-node.ts',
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

/**
 * The derived mask's lifecycle. It is never stored, so it must be rebuilt at
 * every point the thing it derives from can change — and each of those is a
 * silent failure if missed: a stale mask clips to the wrong frame, a leaked one
 * holds a document-sized texture per deleted group.
 *
 * Pinned at source because it needs GL to exercise, and this repo has no
 * headless WebGL.
 */
describe('the derived panel mask is rebuilt and released', () => {
  const engine = read('engine/paint-engine.ts');
  const compositor = read('engine/compositor.ts');

  test('the compositor is handed a panels callback, like heights', () => {
    expect(compositor).toMatch(/panels: \(\(groupId: string\) => WebGLTexture \| null\) \| null = null;/);
    expect(engine).toMatch(/this\.compositor\.panels = /);
  });

  test('a group composite is clipped by its panel mask', () => {
    // Reuses the same coverage multiply a layer mask uses — a panel needs no
    // shader of its own, only a mask to hand it.
    expect(compositor).toMatch(/this\.panels\?\.\(node\.id\)/);
    expect(compositor).toMatch(/applyMaskTex\(tex, panelTex, doc\)/);
  });

  test('document resize prunes masks built at the old size', () => {
    expect(engine).toMatch(/this\.panelRenderer\.prune\(/);
  });

  test('a lost context gets a fresh cache — the textures went with it', () => {
    expect(engine.match(/new PanelRenderer\(gl\)/g)?.length).toBe(2); // constructor + restore
  });

  test('deleting a group releases its mask, and dispose frees them all', () => {
    expect(engine).toMatch(/this\.panelRenderer\.release\(/);
    expect(engine).toMatch(/this\.panelRenderer\.dispose\(\)/);
  });

  test('the mask is derived from the outline, never read from storage', () => {
    // The contract that keeps group-mask persistence, history and UI out of
    // scope: only the recipe travels.
    const renderer = read('engine/panel/panel-renderer.ts');
    expect(renderer).toMatch(/panelMaskCoverage\(/);
    expect(renderer).not.toMatch(/maskTiles|maskPng/);
  });
});

/**
 * Panel borders. Stroked through the brush engine with the Millipen, which is
 * the preset shipped in v0.173.10 for exactly this — a frame wants a real nib,
 * and the Millipen is the one that is deliberately uniform (no taper, no
 * pressure response), because a border that thinned under a light hand would
 * not read as a frame.
 */
describe('panel borders', () => {
  const engine = read('engine/paint-engine.ts');
  const body = engine.slice(engine.indexOf('  createPanelGrid('), engine.indexOf('  createPanelGrid(') + 3500);

  // v0.253.4: the grid and the Panel tool make the layer through one
  // function, `createBorderLayer`, from one spec, `panelBorderSpec` (the grid
  // used to name it "Path", so later edits made a second one above the art).
  const fn = (name: string) => engine.slice(engine.indexOf(`  private ${name}(`), engine.indexOf(`  private ${name}(`) + 2500);
  const spec = fn('panelBorderSpec');
  const make = fn('createBorderLayer');

  test('borders are stroked with the Millipen', () => {
    expect(spec).toMatch(/brushId: 'manga-millipen'/);
  });

  test('one path layer for the whole page, not one per panel', () => {
    // rasterizePathSpec batches subpaths into a single composite when the
    // stroke is opaque (v0.174.2), so a page of frames costs one pass.
    expect(body.match(/createBorderLayer\(/g)?.length).toBe(1);
    expect(body).not.toMatch(/createPathLayer\(/);
    expect(make.slice(0, make.indexOf('\n  }\n')).match(/createPathLayer\(/g)?.length).toBe(1);
    expect(spec).toMatch(/for \(const g of this\.panelGroups\(\)\)/); // every panel, one spec
  });

  test('the border layer is NOT inside the panel group', () => {
    // A group is clipped to its own frame, so a border drawn inside it would
    // have its outer half cut away by the very frame it draws.
    const idx = body.indexOf('createBorderLayer(');
    const groupPush = body.indexOf('this.doc.layers.push(group)');
    expect(groupPush).toBeGreaterThan(-1);
    expect(idx).toBeGreaterThan(groupPush); // made after the groups exist
    // Placed relative to the panels at the TOP level, never by the selection.
    expect(make).toMatch(/this\.doc\.layers\.findIndex\(\(n\) => isGroup\(n\) && !!n\.panel\)/);
    expect(make).toMatch(/this\.doc\.layers\.splice\(/);
  });

  test('a zero-width border draws nothing', () => {
    expect(body).toMatch(/border > 0/);
  });
});

/**
 * The mask upload's type must match the TEXTURE's format, not the source data.
 *
 * `createTexture` builds in the *document's* colour format, so a 16-bit float
 * document — which is the DEFAULT for a new drawing — gets RGBA16F, and an
 * UNSIGNED_BYTE upload into that is an invalid combination. WebGL does not
 * throw: it logs GL_INVALID_OPERATION and leaves the texture empty, so the
 * panel silently fails to clip and everything still "works" until you look.
 *
 * That shipped in v0.174.6 and was only caught by running the app (v0.174.10) —
 * no unit test or source pin written before it would have found it, because the
 * code reads perfectly. This pin is the cheap part of the lesson.
 */
describe('the panel mask uploads in the document\'s colour format', () => {
  const renderer = read('engine/panel/panel-renderer.ts');

  test('the upload branches on the document being float', () => {
    expect(renderer).toMatch(/isFloatColor\(gl\)/);
    expect(renderer).toMatch(/float \? gl\.FLOAT : gl\.UNSIGNED_BYTE/);
  });

  test('the buffer type matches the upload type', () => {
    // A Float32Array uploaded as UNSIGNED_BYTE fails exactly as silently.
    expect(renderer).toMatch(/float \? new Float32Array\(/);
  });

  test('coverage is scaled to the range the format expects', () => {
    // 0..255 bytes vs 0..1 floats — uploading byte values into a float texture
    // would clamp every non-zero coverage to fully opaque.
    expect(renderer).toMatch(/cov\[i\] \/ 255/);
  });
});
