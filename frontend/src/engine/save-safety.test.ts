import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * "Never persist pixels you cannot read" — pinned as a source-level test, the
 * same way `document-identity.test.ts` pins its invariant.
 *
 * The bug (artist feedback round 8, 2026-08-29; fixed v0.171.3): switching
 * between open documents sometimes brought the first one back **empty**, losing
 * everything since the last manual save to disk.
 *
 * The mechanism is that a WebGL read-back does not fail when the thing it reads
 * is gone. `gl.readPixels` against a framebuffer whose texture has been deleted
 * — or against a lost context — returns **transparent black**. Autosave then
 * dutifully wrote that transparent black over the document. Three ways in:
 *
 *   1. Teardown disposed the engine while a save was still serializing it. The
 *      old check looked only for a *scheduled* save (`saveTimer !== null`), so a
 *      save already in flight — the ordinary case when you switch documents a
 *      second or two after painting — raced `dispose()` and lost.
 *   2. A lost GPU context left every serialize path happily reading nothing.
 *   3. On context *restore* the engine rebuilds itself blank and asks the host
 *      to reload from IndexedDB; a save firing inside that window overwrote the
 *      very copy the reload was reading.
 *
 * A behavioural test of this needs WebGL and IndexedDB. What regressed is a
 * rule about the code, so that is what this asserts. The *ordering* half —
 * "wait for the running save before freeing what it reads" — is tested for real
 * in `state/save-queue.test.ts`.
 */

const root = join(import.meta.dir, '..');
const engineSrc = readFileSync(join(root, 'engine/paint-engine.ts'), 'utf8');
const canvasSrc = readFileSync(join(root, 'components/canvas/paint-canvas.tsx'), 'utf8');

describe('save safety — the engine', () => {
  test('exposes whether its pixels can be read at all', () => {
    expect(engineSrc).toContain('get pixelsReadable(): boolean {');
    expect(engineSrc).toContain('return !this.contextLost && !this.isDisposed;');
  });

  test('dispose is idempotent and records itself', () => {
    expect(engineSrc).toContain('if (this.isDisposed) return;');
    expect(engineSrc).toContain('this.isDisposed = true;');
  });

  test('every serialize entry point refuses rather than returning blank pixels', () => {
    for (const op of ['serializeLayers', 'serializeLayersForFile', 'serializeLayersTiled']) {
      expect(engineSrc).toContain(
        `if (!this.pixelsReadable) throw new EnginePixelsUnavailableError('${op}');`,
      );
    }
  });

  test('the refusal is a distinguishable error type', () => {
    expect(engineSrc).toContain('export class EnginePixelsUnavailableError extends Error');
  });
});

describe('save safety — the canvas', () => {
  test('a save checks the engine is readable before writing', () => {
    expect(canvasSrc).toContain('const pixelsTrustworthy = () =>');
    // Once on the way in, and once again after the awaits — serializing a big
    // document takes long enough for a switch to land in the middle of it.
    const checks = canvasSrc.match(/if \(!pixelsTrustworthy\(\)\)/g) ?? [];
    expect(checks.length).toBeGreaterThanOrEqual(2);
  });

  test('the second check sits between serialization and the write', () => {
    const save = canvasSrc.indexOf('const runSave = async () => {');
    const serialize = canvasSrc.indexOf('const layers = await engine.serializeLayers();', save);
    const guard = canvasSrc.indexOf('if (!pixelsTrustworthy()) {', serialize);
    const write = canvasSrc.indexOf('await putDocument(', serialize);
    expect(save).toBeGreaterThan(-1);
    expect(serialize).toBeGreaterThan(save);
    expect(guard).toBeGreaterThan(serialize);
    expect(write).toBeGreaterThan(guard);
  });

  test('teardown waits for the running save before disposing', () => {
    const settled = canvasSrc.indexOf('await saveQueue.settled();');
    const dispose = canvasSrc.indexOf('engine.dispose();', settled);
    expect(settled).toBeGreaterThan(-1);
    expect(dispose).toBeGreaterThan(settled);
    // …and the only dispose call is the one inside that sequence.
    expect((canvasSrc.match(/engine\.dispose\(\)/g) ?? []).length).toBe(1);
  });

  test('teardown stops new saves being scheduled behind it', () => {
    expect(canvasSrc).toContain('disposing = true;');
    // And before the status is touched: once a switch has handed the store to
    // the next drawing, "Unsaved" for this one would land on that one (round 21).
    expect(canvasSrc).toMatch(/const scheduleSave = \(\) => \{[^}]*if \(disposing\) return;\s*setSaveStatus\('dirty'\);/);
  });

  test("a save records the engine's size and the canvas's own metadata, never live props (crop-on-reopen, 2026-09-29)", () => {
    // Once the editor loads the next drawing, its props describe THAT one; a
    // late save stamped its size on this drawing and the reopen cropped it.
    // The props are right at mount (the engine is built from them); what
    // must never read them is a save — autosave, branch, .happypaint export.
    const runSave = canvasSrc.slice(canvasSrc.indexOf('const runSave = async'), canvasSrc.indexOf('const saveQueue = createSaveQueue'));
    const exportFile = canvasSrc.slice(canvasSrc.indexOf('exportHappyPaint: async'), canvasSrc.indexOf('exportPsd: async'));
    for (const body of [runSave, exportFile]) {
      expect(body.length).toBeGreaterThan(100);
      expect(body).not.toMatch(/props\.(?:docWidth|docHeight|dpi|depth|colorSpace|paper)\b/);
    }
    expect(canvasSrc).toContain('width: engine.width');
    expect(canvasSrc).toContain('height: engine.height');
  });

  test('the editor overrides (size, DPI, paper) are tagged with their document', () => {
    const editorSrc = readFileSync(join(import.meta.dir, '..', 'routes/editor.tsx'), 'utf8');
    for (const o of ['sizeOverride', 'dpiOverride', 'paperOverride']) {
      expect(editorSrc).toContain(`ownOverride(${o}())`);
    }
  });

  test('a switch saves the drawing it leaves before the next one loads (round 21)', () => {
    const editorSrc = readFileSync(join(import.meta.dir, '..', 'routes/editor.tsx'), 'utf8');
    const load = editorSrc.slice(editorSrc.indexOf('async function loadDoc('), editorSrc.indexOf('async function applyLoadedDoc('));
    expect(load).toContain('await leaveDocument()');
    // Wet paint is dried before that save, or it is written half-settled.
    const leave = canvasSrc.slice(canvasSrc.indexOf('leaveDocument: async () => {'));
    expect(leave.indexOf('engine.dryWet()')).toBeGreaterThan(-1);
    expect(leave.indexOf('engine.dryWet()')).toBeLessThan(leave.indexOf('await doSave()'));
  });

  test('autosave is barred while a context restore is reloading the pixels', () => {
    expect(canvasSrc).toContain('restoringPixels = true;');
    expect(canvasSrc).toContain('restoringPixels = false;');
    expect(canvasSrc).toContain('!restoringPixels');
  });

  test('an unreadable engine is not treated as a retryable save failure', () => {
    expect(canvasSrc).toContain('err instanceof EnginePixelsUnavailableError');
  });
});
