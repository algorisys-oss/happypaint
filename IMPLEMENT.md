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

