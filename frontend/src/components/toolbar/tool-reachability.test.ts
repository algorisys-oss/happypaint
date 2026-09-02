import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * A tool nobody can find does not exist.
 *
 * Every source-level pin in this repo guards a hand-written list that someone
 * later forgot to extend. This one guards the shortest such list of all: the
 * row of buttons. Adding a `Tool` to the union is one edit; making it reachable
 * is three more (button, press dispatch, pointer handling), and shipping the
 * first without the rest compiles, passes every other test, and leaves the
 * feature invisible — which is exactly how the panel-layouts control shipped
 * unfindable in v0.174.7 (docs/learnings.md).
 *
 * So: every member of `Tool` must have a toolbar button and a press dispatch,
 * or an exemption below saying, in writing, how it is reached instead.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const src = (rel: string) => readFileSync(join(import.meta.dir, '..', '..', rel), 'utf8');

const TOOL_STORE = src('state/tool-store.ts');
const TOOLBAR = src('components/toolbar/toolbar.tsx');
const CANVAS = src('components/canvas/paint-canvas.tsx');

/** The `Tool` union, read from its declaration rather than imported, so the
 *  test sees the literal list a person edits. */
const tools = (): string[] => {
  const decl = TOOL_STORE.match(/export type Tool =([\s\S]*?);/);
  if (!decl) throw new Error('Could not find the Tool union in tool-store.ts');
  return [...decl[1].matchAll(/'([a-z-]+)'/g)].map((m) => m[1]);
};

/** Tools with no button of their own, each with the reason. */
const NO_BUTTON: Record<string, string> = {
  'select-ellipse': 'Shares the Select button; the shape is a sub-mode of it.',
  'select-poly': 'Shares the Select button; the shape is a sub-mode of it.',
};

describe('every tool is reachable', () => {
  test('the union is non-empty and includes the panel tool', () => {
    expect(tools().length).toBeGreaterThan(10);
    expect(tools()).toContain('panel');
  });

  test('each tool has a toolbar button that selects it', () => {
    for (const t of tools()) {
      if (NO_BUTTON[t]) continue;
      expect(TOOLBAR, `no setTool('${t}') in the toolbar`).toContain(`setTool('${t}')`);
    }
  });

  test('each button reports its own active state, so the row shows what is on', () => {
    for (const t of tools()) {
      if (NO_BUTTON[t]) continue;
      expect(TOOLBAR, `${t}'s button never looks active`).toContain(`toolState.tool === '${t}'`);
    }
  });

  test('every exemption carries a written reason', () => {
    for (const [t, why] of Object.entries(NO_BUTTON)) {
      expect(tools(), `${t} is exempted but is not a Tool any more`).toContain(t);
      expect(why.length).toBeGreaterThan(20);
    }
  });
});

/**
 * The panel tool (docs/manga-spec.md P6e) end to end, at the level source can
 * be checked without a GPU: press dispatches, move and release are wired, and
 * the two halves of the gesture reach the two engine calls.
 */
describe('panel tool wiring', () => {
  test('a press with the panel tool starts a panel drag', () => {
    expect(CANVAS).toContain("if (tool === 'panel')");
    expect(CANVAS).toContain('startPanelDrag(e)');
  });

  test('the drag is tracked and committed on release', () => {
    expect(CANVAS).toContain('movePanelDrag(e)');
    expect(CANVAS).toContain('endPanelDrag()');
  });

  test('starting inside a frame splits it, starting on bare page creates one', () => {
    expect(CANVAS).toContain('engine.panelAt(');
    expect(CANVAS).toContain('engine.splitPanel(');
    expect(CANVAS).toContain('engine.createPanel(');
  });

  test('a drag too short to mean anything commits nothing', () => {
    // Both gestures are destructive-ish (a stray tap would otherwise litter the
    // page with degenerate frames), so the guard is not optional polish.
    expect(CANVAS).toMatch(/moved < \d+/);
  });

  test('the drag previews before it commits', () => {
    expect(CANVAS).toContain('drawPanelDraft(overlayCtx)');
  });
});
