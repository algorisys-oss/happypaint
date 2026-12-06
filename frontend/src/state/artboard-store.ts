import { createSignal } from 'solid-js';
import type { Artboard } from '../engine/artboards';

/**
 * artboard-store — the UI's mirror of the engine's artboards (the engine owns
 * them; `onArtboardsChanged` keeps this list current) plus the Artboard
 * tool's own state. Actions that change artboards go through the canvas,
 * which registers them here.
 */

const [boards, setBoards] = createSignal<Artboard[]>([]);
const [selected, setSelected] = createSignal<string | null>(null);
/** Moving a board carries the vector shapes and text on it. */
const [moveArt, setMoveArtSignal] = createSignal(loadMoveArt());

function loadMoveArt(): boolean {
  try {
    return localStorage.getItem('happypaint:artboard-move-art') !== '0';
  } catch {
    return true;
  }
}

export const artboardList = boards;
export const selectedArtboardId = selected;
export const artboardMovesArt = moveArt;

export function setArtboardList(list: Artboard[]): void {
  setBoards(list);
  const s = selected();
  if (s && !list.some((b) => b.id === s)) setSelected(null);
}

export function selectArtboard(id: string | null): void {
  setSelected(id);
}

export function selectedArtboard(): Artboard | null {
  const s = selected();
  return s ? (boards().find((b) => b.id === s) ?? null) : null;
}

export function setArtboardMovesArt(on: boolean): void {
  setMoveArtSignal(on);
  try {
    localStorage.setItem('happypaint:artboard-move-art', on ? '1' : '0');
  } catch {
    /* non-fatal */
  }
}

export interface ArtboardActions {
  /** A new board of this size beside the others; the canvas grows to fit. */
  add(width: number, height: number): void;
  /** Change the selected board (name, size or place). */
  update(id: string, patch: Partial<Omit<Artboard, 'id'>>): void;
  remove(id: string): void;
  /** Resize the canvas to the boards plus a margin. */
  fitCanvas(): void;
  /** A copy of the board (and, with Move artwork on, its artwork) beside the others. */
  duplicate(id: string): void;
  /** Move a board earlier (-1) or later (+1) in the list (the export order). */
  reorder(id: string, dir: -1 | 1): void;
  /** Move a board to `index` in the list (the Layers panel's drag). */
  moveTo(id: string, index: number): void;
  /** Select a board and bring it to the middle of the view. */
  reveal(id: string): void;
}

let actions: ArtboardActions | null = null;
export function registerArtboardActions(a: ArtboardActions | null): void {
  actions = a;
}
export const artboardActions = (): ArtboardActions | null => actions;

/** Export every board (or only `id`) as files; registered by the editor route. */
/** 'pdf' keeps vector layers as paths (v0.232.0); 'pdf-image' is one flattened image per page. */
export type ArtboardFormat = 'png' | 'jpeg' | 'svg' | 'pdf' | 'pdf-image';
/** Export scales offered for the raster formats (Figma / Xcode's @2x, @3x). */
export const ARTBOARD_SCALES = [1, 2, 3] as const;
export type ArtboardExport = (format: ArtboardFormat, id?: string, scale?: number) => Promise<void>;
let exporter: ArtboardExport | null = null;
export function registerArtboardExport(fn: ArtboardExport | null): void {
  exporter = fn;
}
export const exportArtboards = (format: ArtboardFormat, id?: string, scale = 1): Promise<void> =>
  exporter ? exporter(format, id, scale) : Promise.resolve();
