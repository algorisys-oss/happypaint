import { createSignal } from 'solid-js';
import type { StrokeArt } from '../engine/vector/art-brush';

/**
 * art-brush-store — the drawing's own art, scatter and pattern brushes for
 * the UI (v0.265.0). The engine owns the list (saved with the drawing, one
 * undo step per change); this mirrors it for the stroke bar's Brush list.
 * The built-in brushes are in engine/vector/art-brush-presets.ts.
 */
const [list, setList] = createSignal<StrokeArt[]>([]);

/** The drawing's brushes, in the order they were made. */
export const drawingArtBrushes = list;

const [sel, setSel] = createSignal<StrokeArt | null>(null);

/** The brush of the first selected shape (Select Shape tool), or null: what
 *  the stroke bar's Brush options show and edit. */
export const selectedArt = sel;
export function setSelectedArtView(art: StrokeArt | null): void {
  setSel(art);
}

/** The engine's list changed (paint-canvas wires this up). */
export function setArtBrushesView(next: StrokeArt[]): void {
  setList(next);
}
