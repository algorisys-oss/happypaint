# Changelog

## [2026-11-19 19:00]
- Pen dip recovery (rejoining a stroke across a brief lift) is opt-in, off by default: Settings ▸ Brush ▸ Rejoin broken pen strokes. It fused deliberate short hops into one stroke. v0.211.7, from field feedback (round 37).
- Files affected:
  - `frontend/src/input/pointer-router.ts`
  - `frontend/src/input/pointer-router.test.ts`
  - `docs/testing/round37-2026-11-19/test-pen-hop.mjs`
  - `frontend/scripts/run-browser-tests.mjs`
  - `frontend/src/state/settings-store.ts`
  - `frontend/src/components/settings-dialog/settings-dialog.tsx`
  - `frontend/src/components/canvas/paint-canvas.tsx`
  - `frontend/src/routes/docs.tsx`
  - `frontend/public/docs/index.html`
  - `frontend/src/data/whats-new.ts`
  - `frontend/package.json`
  - `docs/tutorial/04-pointer-input-pressure-gestures.md`
  - `docs/bugs/bug-fixes.md`
  - `docs/learnings.md`
  - `todo.md`
  - `release-notes/0.211.7.md`
  - `release-notes/README.md`

## [2026-11-19 00:40]
- Shape drags (QuickShape hold-drag and shape handles) re-apply when Shift is pressed or released under a still pointer, and when a second finger lands or lifts. v0.211.6.
- Files affected:
  - `frontend/src/components/canvas/paint-canvas.tsx`
  - `docs/testing/quickshape-hold-drag-2026-11-18/test-quickshape-hold-drag.mjs`
  - `frontend/src/data/whats-new.ts`
  - `frontend/package.json`
  - `docs/bugs/bug-fixes.md`
  - `todo.md`
  - `release-notes/0.211.6.md`
  - `release-notes/README.md`

## [2026-11-18 23:25]
- QuickShape: after a draw-and-hold snap, the pen that is still down reshapes the shape (line end follows; closed shapes scale and turn about their centre). Shift locks a line end-handle drag to 45°. v0.211.5, from field feedback.
- Files affected:
  - `frontend/src/engine/stroke/quick-shape.ts`
  - `frontend/src/engine/stroke/quick-shape.test.ts`
  - `frontend/src/components/canvas/paint-canvas.tsx`
  - `frontend/src/components/help-dialog/help-dialog.tsx`
  - `frontend/src/routes/docs.tsx`
  - `frontend/public/docs/index.html`
  - `frontend/src/data/whats-new.ts`
  - `frontend/scripts/run-browser-tests.mjs`
  - `frontend/package.json`
  - `docs/testing/quickshape-hold-drag-2026-11-18/test-quickshape-hold-drag.mjs`
  - `docs/graphics/07-shapes-warps-guides-text.md`
  - `docs/learnings.md`
  - `todo.md`
  - `release-notes/0.211.5.md`
  - `release-notes/README.md`

## [2026-10-26 12:52]
- Shipped QuickShape hold hardening as v0.204.11 and aligned the package version, npm lockfile, and related documentation.
- Files affected:
  - `frontend/package.json`
  - `frontend/package-lock.json`
  - `release-notes/0.204.11.md`
  - `docs/learnings.md`
  - `docs/bugs/bug-fixes.md`
  - `docs/tutorial/20-performance-and-gpu-discipline.md`

## [2026-10-23 11:00]
- Added Command Palette (`Ctrl/Cmd + K`): A fast, searchable command and tool menu for instant access to every tool, action, adjustment filter, layer command, and setting.
- Files affected:
  - `frontend/src/state/ui-store.ts`
  - `frontend/src/input/keybindings.ts`
  - `frontend/src/routes/editor.tsx`
  - `frontend/src/components/canvas/paint-canvas.tsx`
  - `frontend/src/components/menu-bar/menu-model.ts`
  - `frontend/src/components/command-palette/command-items.ts`
  - `frontend/src/components/command-palette/command-palette.tsx`
  - `frontend/src/components/command-palette/command-palette.css`
  - `frontend/src/components/command-palette/command-palette.test.ts`
  - `frontend/src/components/help-dialog/help-dialog.tsx`
  - `frontend/src/routes/docs.tsx`
  - `frontend/package.json`
  - `frontend/src/data/whats-new.ts`
  - `release-notes/0.204.9.md`
  - `release-notes/README.md`
