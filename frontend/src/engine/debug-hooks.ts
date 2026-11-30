/**
 * debug-hooks — the live PaintEngine, for browser regression tests and field
 * diagnostics (`(await import('/src/engine/debug-hooks.ts')).liveEngine`).
 * Set when an engine is constructed, cleared when it is disposed, so it never
 * keeps a disposed engine alive. Nothing in the app reads it.
 */
import type { PaintEngine } from './paint-engine';

export const debugHooks: { liveEngine: PaintEngine | null } = { liveEngine: null };
