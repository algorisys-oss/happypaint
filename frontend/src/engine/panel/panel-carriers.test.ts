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
    // A copy (v0.256.4): the store's reconcile writes into the objects it
    // holds, and by reference that was the spec a split's undo puts back.
    expect(read('engine/paint-engine.ts')).toMatch(/panel: isGroup\(n\) \? clonePanelMeta\(n\)\.panel : undefined/);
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
  const comp = read('engine/compositor.ts');
  const fn = (name: string) => engine.slice(engine.indexOf(`  private ${name}(`), engine.indexOf(`  private ${name}(`) + 2500);
  const grid = engine.slice(engine.indexOf('  createPanelGrid('), engine.indexOf('  createPanelGrid(') + 3500);

  test('borders are stroked with the Millipen', () => {
    expect(fn('borderSpecOf')).toMatch(/brushId: 'manga-millipen'/);
    expect(fn('panelBorderSpec')).toMatch(/brushId: 'manga-millipen'/); // pages on the shared layer
  });

  // v0.256.4 (field test 2026-12-25): a border per panel, inside its group, so
  // a panel and its frame move, hide and delete together. Until then all
  // frames were one layer above the panels, because inside the group the clip
  // cut each frame's outer half away.
  test('each panel brings its own Border layer, made in one place', () => {
    expect(fn('panelChildren')).toMatch(/this\.newBorderLayer\(panel\)/);
    expect(grid).toMatch(/this\.panelChildren\(group\.panel\)/);
    expect(fn('newBorderLayer')).toMatch(/layer\.panelBorder = true/);
    expect(fn('newBorderLayer')).toMatch(/layer\.locked = true/);
  });

  test('the compositor draws the Border under the clipped art, outside the clip', () => {
    const branch = comp.slice(comp.indexOf('const panelTex = this.panels?.(node.id)'), comp.indexOf('const styled = this.styledGroupTex(node, framed'));
    expect(branch).toMatch(/const border = panelTex \? panelBorderChild\(node\) : null/);
    expect(branch).toMatch(/this\.buildGroup\(node, doc, stroke, border\)/); // left out of the clipped image
    expect(branch.indexOf('applyMaskTex')).toBeLessThan(branch.indexOf('drawBorderUnder'));
    const under = comp.slice(comp.indexOf('  private drawBorderUnder('), comp.indexOf('  private drawBorderUnder(') + 1200);
    expect(under).toMatch(/gl\.blendFunc\(gl\.ONE_MINUS_DST_ALPHA, gl\.ONE\)/); // destination over
  });

  test('a page saved with the shared layer converts only when it cannot look different', () => {
    const conv = engine.slice(engine.indexOf('  private convertSharedBorders('), engine.indexOf('  private convertSharedBorders(') + 3200);
    expect(conv).toMatch(/ringClearsPolygon\(/);
    expect(conv).toMatch(/if \(!isGroup\(n\) \|\| !n\.panel\) return;/); // only panels above the shared layer
    // After the stroke buffers exist (it draws the Borders through the brush
    // engine; before them every frame came out solid black).
    const ctor = engine.slice(engine.indexOf('this.strokeTexture = createTexture(gl, options.docWidth'), engine.indexOf('queueMicrotask(() => this.emitLayers());'));
    expect(ctor).toMatch(/this\.convertSharedBorders\(\);/);
  });

  test('a zero-width border draws nothing', () => {
    expect(fn('borderSpecOf')).toMatch(/panel\.border && panel\.border > 0/);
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
describe('the panel mask uploads as one byte per pixel (v0.256.4)', () => {
  const renderer = read('engine/panel/panel-renderer.ts');

  // Until v0.256.4 the mask was a full RGBA texture in the document's colour
  // format, and an UNSIGNED_BYTE upload into the RGBA16F default left it empty
  // without an error (v0.174.10). It is now an R8 texture of its own, so the
  // upload is bytes into bytes whatever the document is.
  test('an R8 texture filled with RED / UNSIGNED_BYTE coverage', () => {
    expect(renderer).toMatch(/gl\.texImage2D\(gl\.TEXTURE_2D, 0, gl\.R8, width, height, 0, gl\.RED, gl\.UNSIGNED_BYTE, cov\)/);
    expect(renderer).toMatch(/gl\.texSubImage2D\(gl\.TEXTURE_2D, 0, 0, 0, width, height, gl\.RED, gl\.UNSIGNED_BYTE, cov\)/);
  });

  test('not built in the document colour format', () => {
    // gl-utils' createTexture builds in the document's format; gl.createTexture is fine.
    expect(renderer).not.toMatch(/(^|[^.])createTexture\(/m);
  });

  test('a changed frame refills its texture instead of making a new one', () => {
    const get = renderer.slice(renderer.indexOf('  get(groupId'), renderer.indexOf('  release(groupId'));
    expect(get.indexOf('texSubImage2D')).toBeGreaterThan(-1);
    expect(get.indexOf('texSubImage2D')).toBeLessThan(get.indexOf('this.release(groupId);\n    const texture'));
  });
});
