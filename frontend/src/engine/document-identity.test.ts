import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The document-identity invariant, pinned as a source-level test.
 *
 * The bug (found 2026-08-28, fixed v0.168.2): `PaintCanvas` builds its
 * `PaintEngine` once in `onMount` from `initialLayers` and never rebuilds it,
 * while autosave wrote to a **reactive** `props.documentId`. Navigating from one
 * document to another therefore left the engine holding document A while its
 * saves landed on document B's record — replacing B's artwork with A's. No
 * error, no warning; the drawing you switched to was simply gone.
 *
 * The fix has two halves, and either one alone leaves a hole:
 *   1. the canvas is keyed on the document id, so the engine is rebuilt, and
 *   2. every write addresses `engine.documentId` — fixed at construction — so
 *      even a save that fires mid-teardown lands on the right record.
 *
 * A behavioural test would need WebGL and IndexedDB. What actually regressed
 * here is a *rule about the code*, so that is what this asserts: no write path
 * in the canvas may name a document by prop. It is a grep with a reason
 * attached, and it would have caught the original bug.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const root = join(import.meta.dir, '..');
const canvasSrc = readFileSync(join(root, 'components/canvas/paint-canvas.tsx'), 'utf8');
const editorSrc = readFileSync(join(root, 'routes/editor.tsx'), 'utf8');
const engineSrc = readFileSync(join(root, 'engine/paint-engine.ts'), 'utf8');

describe('document identity', () => {
  test('the engine exposes the document id it was built for', () => {
    expect(engineSrc).toContain('readonly documentId: string');
    expect(engineSrc).toContain("this.documentId = options.documentId ?? ''");
  });

  test('the canvas hands its document id to the engine at construction', () => {
    expect(canvasSrc).toContain('documentId: props.documentId,');
  });

  test('props.documentId is read exactly once — to construct the engine', () => {
    const uses = canvasSrc.match(/props\.documentId/g) ?? [];
    expect(uses.length).toBe(1);
  });

  test('every document write addresses the engine, not a prop', () => {
    // The write paths: session save, native-file encode, paper, DPI, workspace,
    // and the two recording stores. All must name engine.documentId.
    for (const call of [
      'putDocument',
      'encodeHappyPaint',
      'updateDocumentPaper',
      'updateDocumentDpi',
      'updateDocumentWorkspace',
      'putRecording',
      'putScreenRecording',
    ]) {
      expect(canvasSrc).toContain(call);
    }
    expect(canvasSrc).toContain('id: engine.documentId,');
    expect(canvasSrc).toContain('docId: engine.documentId,');
    expect(canvasSrc).toContain('updateDocumentPaper(engine.documentId');
    expect(canvasSrc).toContain('updateDocumentDpi(engine.documentId');
    expect(canvasSrc).toContain('updateDocumentWorkspace(engine.documentId');
  });

  test('the editor keys the canvas on the document id, so the engine rebuilds', () => {
    expect(editorSrc).toContain('<Show when={doc().id} keyed>');
  });

  test('the keyed Show actually wraps the canvas', () => {
    const i = editorSrc.indexOf('<Show when={doc().id} keyed>');
    const j = editorSrc.indexOf('<PaintCanvas', i);
    expect(i).toBeGreaterThan(-1);
    expect(j).toBeGreaterThan(i);
    // Nothing between the two but the canvas's own wrappers — the key belongs
    // to the canvas, not to some larger block that might be restructured
    // later. The wrappers: the read-again gate for a load whose pixels were
    // let go (v0.267.1) and the wait for the previous drawing (v0.267.0).
    const between = editorSrc
      .slice(i + '<Show when={doc().id} keyed>'.length, j)
      .replace(/<Show\s+when=\{!initialPixelsReleased\(doc\(\)\.layers\)\}\s+fallback=\{<Reread run=\{\(\) => rereadDrawing\(doc\(\)\)\} \/>\}\s*>/, '')
      .replace('<AfterPreviousDrawing>', '')
      .trim();
    expect(between).toBe('');
  });
});
