/**
 * debug-hooks — the live PaintEngine, for browser regression tests and field
 * diagnostics (`(await import('/src/engine/debug-hooks.ts')).liveEngine`).
 * Set when an engine is constructed, cleared when it is disposed, so it never
 * keeps a disposed engine alive.
 *
 * `quickShapeHold` (default true) is the one switch the app reads: a test that
 * holds the pointer still mid-stroke to take screenshots sets it false, or
 * QuickShape (draw and hold) snaps a straight stroke into a line between two
 * shots on a slow machine. Never set by the app itself.
 */
import type { PaintEngine } from './paint-engine';

export const debugHooks: { liveEngine: PaintEngine | null; quickShapeHold: boolean } = {
  liveEngine: null,
  quickShapeHold: true,
};
