# Implementation Audit Trail

## Feature: Commands & Tools Search Menu (Ctrl/Cmd + K)

### What was discussed and decided
- Implement a command palette modal opened with `Ctrl+K` (or `Cmd+K` on macOS) matching the YappyDraw reference design.
- Search input with placeholder "Type a command or search...".
- Categorized search results (`TOOLS`, `ACTIONS`, `FILE`, `LAYERS`, `SELECT`, `VIEW`, `ADJUSTMENTS`, `ANIMATION`, `PANELS`, `HELP`).
- Active item highlighting in blue with high-contrast badge styling.
- Keyboard navigation: Arrow Up/Down with auto-scroll, Enter to execute and close, Escape to close.
- Seamless integration with HappyPaint's SolidJS stores, menu model, shortcuts registry, and theme system.

### What was implemented
- Added `commandPaletteOpen` state and `toggleCommandPalette()` in `ui-store.ts`.
- Registered `toggle-command-palette` action with default `['ctrl+k']` in `keybindings.ts`.
- Built `command-items.ts` with comprehensive catalog covering 18 tools, dozens of menu actions, 30+ adjustments, view commands, and search ranking algorithms.
- Created `command-palette.tsx` SolidJS component and `command-palette.css` styling.
- Bound global `Ctrl/Cmd+K` keydown listener in `editor.tsx` and mounted `<CommandPalette />`.
- Inhibited canvas shortcuts in `paint-canvas.tsx` while palette is active.
- Added menu bar entries in `Edit` and `Help` menus.
- Documented in `help-dialog.tsx` and `/docs`.
- Added unit tests in `command-palette.test.ts` and release notes for v0.204.9.

### Files created or changed
- `frontend/src/state/ui-store.ts` (Modified)
- `frontend/src/input/keybindings.ts` (Modified)
- `frontend/src/routes/editor.tsx` (Modified)
- `frontend/src/components/canvas/paint-canvas.tsx` (Modified)
- `frontend/src/components/menu-bar/menu-model.ts` (Modified)
- `frontend/src/components/command-palette/command-items.ts` (Created)
- `frontend/src/components/command-palette/command-palette.tsx` (Created)
- `frontend/src/components/command-palette/command-palette.css` (Created)
- `frontend/src/components/command-palette/command-palette.test.ts` (Created)
- `frontend/src/components/help-dialog/help-dialog.tsx` (Modified)
- `frontend/src/routes/docs.tsx` (Modified)
- `frontend/package.json` (Modified)
- `frontend/src/data/whats-new.ts` (Modified)
- `release-notes/0.204.9.md` (Created)
- `release-notes/README.md` (Modified)
- `CHANGELOG.md` (Created)

### Current status
Complete & verified with clean build (`tsc -b && vite build`) and unit tests.

## Feature: QuickShape, keep dragging after the snap (v0.211.5)

### What was discussed and decided
- Field feedback: after holding at the end of a stroke it straightens, but extending it needs a lift and a press on an end handle. Asked for: extend straight after the hold.
- Confirmed in code: moves were ignored between the snap and the lift.
- Decided: do the line case, then the other shapes. A line's end follows the pen. Closed shapes scale and turn about their centre.

### What was implemented
- `holdDragShape(base, from, to, constrain)` in `quick-shape.ts` (pure geometry, 14 unit tests).
- `shapeHoldDrag` state in `paint-canvas.tsx`: set when the snap fires, applied on move after an 8 CSS px slop, cleared on lift, gesture takeover, commit and cancel.
- `moveHandle` locks a line end to 45° under Shift.
- Browser regression script, added to `test:browser`.
- Manual, prerendered `/docs`, help dialog, What's New, release note, graphics doc, learnings, todo.

### Current status
Complete. Shipped as v0.211.5.

### Follow-up (v0.211.6)
- Shift pressed or released under a still pointer now re-applies the shape drag at once (`applyShapeDrag` / `refreshShapeDrag` in `paint-canvas.tsx`). Shipped.

## Feature: Pen dip recovery is opt-in (v0.211.7)

### What was discussed and decided
- Field report (round 37, 2026-11-19): a small unwanted line after a brief pen lift, worst when inking zoomed in. Reproduced: hops under 40 px at under 350 px/s fused into one stroke.
- Krita has no such recovery; a tablet release ends the stroke.
- Decided by the user: make dip recovery opt-in, off by default.

### What was implemented
- `createPointerRouter(canvas, paint, gestures, { dipRecovery })`; a pen lift defers its end only when the option returns true.
- `settingsState.penDipRecovery` (default false, persisted) with `setPenDipRecovery`; a checkbox row under Settings ▸ Brush.
- Unit tests for the default-off path; existing dip tests opt in. Browser script `docs/testing/round37-2026-11-19/test-pen-hop.mjs`, in `test:browser`.
- Manual, prerendered `/docs`, tutorial chapter 4, What's New, release note, bug log, learnings, todo.

### Current status
Complete. Shipped as v0.211.7.


## Feature: Pro workspace — Krita-style layout (Phase 1)

### What was discussed and decided (2026-12-02)
- The user asked for an Illustrator/Inkscape-grade "pro" direction like
  yappydraw's Pro Vector workspace, and chose to start with a **Krita-style Pro
  workspace**, planned first on a new branch. The aim is to make happypaint the
  go-to tool; **full vector support** follows (`docs/pro-vector-roadmap.md`,
  a draft with open questions for the user).
- Plan: `docs/pro-workspace-spec.md`, five phases. We port yappydraw's
  *model* (a workspace is a definition object; per-mode saved layouts;
  min-width fallback). We do not port its code, because the dock stores differ.

### What was implemented (Phase 1, v0.216.0, branch `feat/pro-workspace`)
- Two workspaces, **Paint** (default, unchanged) and **Pro**.
- **Pro**: tool rail left; Colour, Brushes and Layers docked right (320px),
  with Properties under them, closed. The side sliders are hidden, and Krita
  Size/Opacity slider-spinboxes sit in the options row. Dense CSS for fine
  pointers.
- Each workspace keeps its own dock layout across switches. Reset resets only
  the active workspace.
- Switcher in the status bar, under View ▸ Workspace and in the command
  palette. Below 1024px the app falls back to Paint and returns to Pro when
  the window widens.
- Fixed a latent bug: `savePanelOpen` read the layout inside the editor's
  effects, so replacing the layout wrote the old closed flags back (see
  `docs/learnings.md`).

### Files created or changed
- Created: `frontend/src/state/workspace-modes.ts`, `workspace-store.ts`,
  `workspace-store.test.ts`, `frontend/src/components/options-sliders/`
  (`.tsx` + `.css`), `frontend/src/styles/workspace.css`,
  `docs/testing/pro-workspace-2026-12-02/test-pro-workspace.mjs`,
  `docs/pro-workspace-spec.md`, `docs/pro-vector-roadmap.md`.
- Changed: `state/dock-store.ts` (snapshot / replace / default seam, untracked
  `savePanelOpen`), `routes/editor.tsx` (`applyPanelOpenState`, workspace
  init, spinbox mount, side-slider gate), `toolbar/toolbar.tsx`,
  `menu-bar/menu-model.ts`, `command-palette/command-items.ts`,
  `status-bar/*`, `help-dialog.tsx`, `routes/docs.tsx`,
  `menu-reachability.test.ts`, `scripts/run-browser-tests.mjs`,
  `data/whats-new.ts`, `package.json`, `docs/architecture.md`,
  `docs/learnings.md`, `todo.md`.

### Status
- Phase 1 is complete on the branch and not shipped. `release-notes/0.216.0.md`
  and the What's New entry are written. Renumber them if `dev` has moved by the
  time it ships.
- Phases 2–5 are pending. The vector roadmap waits on the user's answers to
  its open questions.

## Feature: Pro workspace — Phase 2 (typed transform values)

### What was decided
- Continue the spec's Phase 2 on the same branch while the user is away
  (2026-12-02: "keep going, commit/push changes in the new branch").

### What was implemented (v0.216.1)
- `utils/eval-expr.ts`: a safe arithmetic parser ported from yappydraw.
  `transform-numeric.ts` takes a `RefPoint`. `state/transform-ref-store.ts`
  persists it.
- `components/transform-fields/` is shared by the Transform & Align panel and
  by Pro's options bar, where it shows for the Move tool
  (`WorkspaceAdd 'optionsTransform'`).
- Pro's Size/Opacity typed entry takes arithmetic.
- Updated the help, the manual, the graphics doc, tutorial ch. 16, todo and
  the spec.
- Unit tests: eval-expr, and the reference point in transform-numeric.
  Browser test: `test-pro-transform.mjs`.

### Status
- Complete on the branch, not shipped.

## Feature: Pro workspace — Phase 3 (Krita dockers)

### What was decided
- Continue with Phase 3 (user, 2026-12-02: "go ahead with phase 3").
- Name undo steps in the engine, where the operation is known, rather than in
  the UI: one name per `history.push`/`transact` call.
- Pro docks Navigator and Undo History folded to their titles: open, five
  sections leave Colour and Layers too little height at 900px.

### What was implemented (v0.217.0)
- `engine/history/history.ts`: steps carry a label (`push(entry, label)`,
  `transact(fn, label)`, `labels()`); `PaintEngine.stepHistory(n)` and
  `historyLabels()`. `state/history-store.ts`: `labels`, `goToHistoryStep`.
- `utils/navigator-geometry.ts` (fit, view quad, centring offset) and
  `state/navigator-store.ts` (thumbnailer registered by the canvas).
- `components/navigator-panel/`, `components/history-panel/`, sharing
  `components/dock/dockable-window.tsx`. New dock ids `navigator`, `history`;
  View ▸ Panels and command-palette entries.
- Docked Brushes: the management row folds behind ⋯.
- Unit tests: navigator geometry, history labels, history-store jump, the Pro
  layout. Browser test: `test-pro-dockers.mjs` (24 checks).

### Status
- Complete on the branch, not shipped. Phases 4–5 are pending; the vector
  port (docs/pro-vector-roadmap.md) starts next on its own branch.

## Feature: Pro vector — step 1 (plain vector strokes)

### What was decided
- User go-ahead 2026-12-02 ("ok", "go ahead") for the roadmap's rendering
  recommendation: a GL vector renderer later (B), the 2D canvas now (C).
- Keep the textured brush stroke as an option per path; add `plain` beside it.
- Fill colour from the foreground (unchanged default) or the background swatch.

### What was implemented (v0.218.0, branch `feat/vector-objects`)
- `PathStrokeStyle.kind/cap/join/miterLimit/dash`; `affinePathSpec` scales dashes.
- `engine/vector/vector-paths.ts`; `rasterizePlainStroke` + `compositeCoverage`
  in the engine; all-vector path layers get a supersampled display texture.
- `state/vector-style-store.ts` and the Pen options' `VectorStyleBar`.
- Also on the branch: v0.217.1, closed shapes no longer notched by a tapering
  brush (user screenshot).

### Status
- Step 1 complete on the branch, not shipped. Next: SVG export, plain strokes
  for the Shape tool, editing a path's style after drawing.

## Feature: Pro vector — step 2 (vector layers, no separate mode)

### What was decided
- User, 2026-12-02: "we don't need a separate mode. The vectors tool bar should
  be available, which works with vector layers like text." Proposed plan
  (vector layer kind → Shape tool on it → contextual bar) approved: "continue".

### What was implemented (v0.219.0)
- Vector layer = a paths list, even empty; New vector layer (panel button, Layer
  menu, palette); the loader keeps empty lists.
- Shape tool on a vector layer → path objects (`shape-paths.ts`), overlay
  preview, "Vector layer / Paint layer" label, stroke/fill bar.
- Browser test `test-vector-layer.mjs` (18 checks).

### Status
- Complete on `feat/vector-objects`, not shipped. Next: node/selection tool and
  editing a selected object's style, then SVG export. Noted: the round-21 pen
  test fails two checks on dev too (todo.md).

## Feature: Pro vector — step 3 (Select Shape tool)

### What was decided
- User, 2026-12-02: "on vector layer there should be a selection tool icon as
  well", then "keep going". A dedicated tool (A, Illustrator's selection key,
  free here) rather than overloading Move or the Pen.

### What was implemented (v0.220.0)
- Hit test, selection store, move / delete / restyle / recolour / fill on-off,
  overlay boxes, options bar; status bar names every tool.
- Browser test `test-select-shape.mjs` (23 checks).

### Status
- Complete on `feat/vector-objects`, not shipped. Next: SVG export.

## Feature: Pro vector — step 4 (SVG export)

### What was implemented (v0.221.0)
- File ▸ Export… → SVG (`storage/svg-export.ts`): plain-vector layers as paths,
  others as PNG images; names, groups, opacity, blend, masks, hidden layers.
- Browser test `test-svg-export.mjs` (13 checks, incl. rendering the file).

### Status
- Complete on `feat/vector-objects`, not shipped. Next: selection marquee and
  handles, arrange order, SVG import.

## Feature: Pro vector — marquee, Arrange (v0.221.1)
- Marquee and Arrange for Select Shape; brush strip hidden for Plain shapes on
  vector layers. Full browser suite: 51/52 (save-slices timing fails on dev too).

## Feature: Pro vector — selection handles (v0.221.2)
- Scale (corners, edges, Shift aspect, Alt centre) and rotate (knob, Shift
  15°) for Select Shape; Alt on a handle exempt from the eyedropper.
  Browser test `test-select-transform.mjs`.

## Feature: Pro vector — SVG import (v0.222.0)
- File ▸ Import SVG as vector layer…; parser written from the SVG spec (not
  ported: licence mismatch with yappydraw, flagged to the user along with the
  earlier eval-expr port). Browser test compares against the browser's own
  rendering.

## Feature: Pro vector — point editing (v0.222.1)
- Select Shape edits one shape's points (double-click, Enter, or the bar's
  button): drag, Alt convert / insert, Ctrl delete, the Pen's tablet modes.
  The double-click is detected before the scale handles, which sit on edge
  midpoints. Browser test `test-node-edit.mjs` (25 checks).

## Feature: Pro vector — gradient fills (v0.223.0)
- `PathFillStyle.gradient` with an affine transform (exact under shape maps);
  Fill picker and Aim gradient mode in Select Shape; engine per-pixel fill and
  canvas-gradient display; SVG export / import of gradients. Browser test
  `test-gradient-fill.mjs` (15 checks); SVG import test now checks a gradient.

## Feature: Pro vector — shape clipboard (v0.223.1)
- Shapes clipboard in clipboard-store; Copy / Cut / Paste / Ctrl+J / Alt+drag
  for Select Shape; Edit ▸ Clear deletes shapes; clearer Delete hint on vector
  layers. Browser test `test-shape-clipboard.mjs` (15 checks).

## Feature: Pro vector — Pathfinder (v0.224.0)
- Ported yappydraw's path-boolean core and curve refit (owner's own code):
  `engine/vector/pathfinder.ts`, `curve-refit.ts`; `polygon-clipping` 0.15.7
  pinned. `replacePathObjects` for one undo step in place. Browser test
  `test-pathfinder.mjs` (12 checks).

## Feature: Pro vector — shape gradient editing (v0.224.1)
- gradient-target's third target: the picked shape's gradient (fixed colours,
  linear / radial only, path-edit undo). Midpoints exact in the engine,
  expanded to extra stops for canvas and SVG. Browser test
  `test-gradient-stops.mjs` (12 checks).

## Feature: Pro vector — align shapes, offset, outline (v0.224.2)
- Align panel acts on selected shapes (moveShapes action); Path ▾ menu with
  Offset Path… dialog and Outline Stroke (`engine/vector/offset.ts`, sweep-
  based); refit splits at long straight segments. Browser tests
  `test-offset-outline.mjs` (11), `test-shape-align.mjs` (7).

## Feature: Pro vector — speed and Shape Builder (v0.224.3–v0.225.0)
- v0.224.3 manual: Vector shapes section; fixed in-app screenshots (../docs/)
  and the duplicate documents anchor.
- v0.224.4: all-vector layers render in one canvas pass (200 shapes 1133 →
  17 ms per edit); perf test in the suite.
- v0.225.0: Shape Builder (Shift+M); browser test `test-shape-builder.mjs`.

## Feature: Pro vector — type on a path (v0.226.0)
- `TextSpec.onPath` (em-unit local path), `engine/text/text-on-path.ts`;
  Path ▾ ▸ Type on Path, the start marker drag, the Text panel's Path row
  (start, Flip, Release). Browser test `test-type-on-path.mjs` (21).

## Feature: Pro vector — artboards (v0.228.0)
- `engine/artboards.ts`; engine `setArtboards` / `loadArtboards` /
  `artboardsForSave`; `components/canvas/artboard-tool.ts`; options bar
  `components/artboard/artboard-options.tsx`; export in `routes/editor.tsx`.
  Browser test `test-artboards.mjs` (18).

## Feature: Pro vector — symbols (v0.227.0)
- `PathSpec.symbol` link, `engine/vector/symbols.ts`; Path ▾ New Symbol,
  Place, Redefine Symbol, Break Link; whole-instance selection; copies get
  new instance ids. Browser test `test-symbols.mjs` (14).
