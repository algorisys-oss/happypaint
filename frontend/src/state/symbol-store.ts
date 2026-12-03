import { createSignal } from 'solid-js';
import type { PathSpec } from '../engine/stroke/bezier-path';
import { mergeLibrary, type SymbolDef } from '../engine/vector/symbol-library';

/**
 * symbol-store — the document's symbol library for the UI (v0.228.7). The
 * engine owns it (`PaintEngine.symbolLibrary`, saved with the drawing); the
 * canvas mirrors it here on every change. The Symbols panel lists it merged
 * with the instances (`symbolEntries`).
 */
const [lib, setLib] = createSignal<SymbolDef[]>([]);
export const symbolLibrary = lib;
export const setSymbolLibraryView = setLib;

const [open, setOpen] = createSignal(false);
/** The Symbols panel (a popover from Select Shape's options). */
export const symbolsPanelOpen = open;
export const setSymbolsPanelOpen = setOpen;

/** Set the engine's library as one undo step; registered by the canvas. */
let setter: ((next: SymbolDef[], label: string) => void) | null = null;
export function registerSymbolLibrarySetter(fn: ((next: SymbolDef[], label: string) => void) | null): void {
  setter = fn;
}

/**
 * Add to the library the symbols `paths` use that it lacks (shapes imported
 * from an SVG with <symbol>s, or pasted from another drawing), so they stay
 * listed even once their copies are deleted. Call inside the same
 * `batchHistory` as the shapes' arrival.
 */
export function adoptSymbols(paths: readonly PathSpec[]): void {
  const now = lib();
  const next = mergeLibrary(now, [{ paths }]);
  if (next.length > now.length) setter?.(next, 'Symbols');
}
