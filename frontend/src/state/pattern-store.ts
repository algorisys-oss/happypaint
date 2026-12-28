import { createSignal } from 'solid-js';
import type { PatternDef } from '../engine/vector/pattern-fill';

/**
 * pattern-store — the drawing's own fill patterns for the UI (v0.266.0). The
 * engine owns the list (saved with the drawing, one undo step per change);
 * this mirrors it for the Fill pickers' Pattern list. The built-in patterns
 * are in engine/vector/pattern-presets.ts.
 */
const [list, setList] = createSignal<PatternDef[]>([]);

/** The drawing's patterns, in the order they were made. */
export const drawingPatterns = list;

/** The engine's list changed (paint-canvas wires this up). */
export function setPatternsView(next: PatternDef[]): void {
  setList(next);
}

const [sel, setSel] = createSignal<import('../engine/stroke/bezier-path').PathPattern | null>(null);

/** The pattern of the first selected shape's fill (Select Shape tool), or
 *  null: what the Fill picker's Pattern list and options show. */
export const selectedPattern = sel;
export function setSelectedPatternView(p: import('../engine/stroke/bezier-path').PathPattern | null): void {
  setSel(p);
}
