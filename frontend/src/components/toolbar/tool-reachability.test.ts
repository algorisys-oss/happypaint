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
    expect(CANVAS).toMatch(/moved < PANEL_MIN_DRAG/);
    expect(CANVAS).toMatch(/const PANEL_MIN_DRAG = \d+/);
  });

  test('the drag previews before it commits', () => {
    expect(CANVAS).toContain('drawPanelDraft(overlayCtx)');
  });
});

/**
 * Handles (v0.175.1). Four gestures now share one press, so two things can go
 * wrong that types cannot see: the hit-test could test them in an order that
 * makes a corner unreachable, and a live drag could push an undo entry per
 * pointer move.
 */
describe('panel handles', () => {
  const ENGINE = src('engine/paint-engine.ts');

  /** Body of a top-level method, from its signature to the matching brace. */
  const methodBody = (name: string): string => {
    const start = ENGINE.search(new RegExp(`^  (?:private |async )*${name}\\(`, 'm'));
    expect(start).toBeGreaterThan(-1);
    const end = ENGINE.indexOf('\n  }\n', start);
    return ENGINE.slice(start, end);
  };

  test('corners are hit-tested before edges, and edges before the interior', () => {
    // A corner lies on two edges and every point of a frame is inside it, so
    // the loose test must come last or the tight one is unreachable.
    const vertex = CANVAS.indexOf('nearestVertex(');
    const edge = CANVAS.indexOf('distanceToPolygonEdge(');
    const inside = CANVAS.indexOf('engine.panelAt(');
    expect(vertex).toBeGreaterThan(-1);
    expect(edge).toBeGreaterThan(vertex);
    expect(inside).toBeGreaterThan(edge);
  });

  test('the grab radius is converted from screen px to document px', () => {
    // A handle fixed in document px would be untouchable zoomed out and cover
    // the page zoomed in.
    expect(CANVAS).toMatch(/PANEL_GRAB_PX \/ Math\.max\(viewportState\.scale/);
  });

  test('a live outline edit pushes NO history', () => {
    // setPanelOutline runs on every pointer move; one entry per move would bury
    // the undo stack under a single drag.
    expect(methodBody('setPanelOutline')).not.toContain('history.push');
  });

  test('the gesture pushes exactly one entry, on release', () => {
    const body = methodBody('commitPanelOutline');
    expect(body.match(/history\.push/g) ?? []).toHaveLength(1);
    expect(CANVAS).toContain('engine.commitPanelOutline(');
  });

  test('undo restores the outline the drag started from', () => {
    expect(methodBody('commitPanelOutline')).toMatch(/undo: \(\) => set\(from\)/);
  });

  test('moving a frame never moves the art', () => {
    // The frame is a window onto layers that stay put — that is what makes
    // dragging it a re-crop. Nothing here may touch pixels.
    const body = methodBody('setPanelOutline');
    expect(body).not.toMatch(/translateLayer|drawImage|texSubImage/);
  });

  test('handles are drawn whenever the tool is active, not only mid-drag', () => {
    // The failure this guards is a control nobody can find (v0.174.7).
    const draft = CANVAS.slice(CANVAS.indexOf('const drawPanelDraft'));
    const guard = draft.indexOf("toolState.tool !== 'panel'");
    const handles = draft.indexOf('engine.panelFrames()');
    const dragRead = draft.indexOf('panelDrag()');
    expect(guard).toBeGreaterThan(-1);
    expect(handles).toBeGreaterThan(-1);
    expect(handles).toBeLessThan(dragRead);
  });
});
