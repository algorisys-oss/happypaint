/**
 * Path operations (artist feedback round 21: Photoshop's path menu — Make
 * Selection, Fill Path, Stroke Path, Create Vector Mask, Delete Path, Free
 * Transform Path). The canvas owns the engine, so it registers a handler; the
 * toolbar, the right-click menu and the layer menu call these.
 *
 * Every operation acts on the ACTIVE path layer. Pixel operations land on the
 * paint layer directly below it (see `PaintEngine.pathOpTarget`).
 */
import { createSignal } from 'solid-js';

export type StrokePathTool = 'brush' | 'eraser' | 'smudge' | 'mixer';

export interface PathOpsHandler {
  makeSelection(): void;
  fillPath(): void;
  strokePath(tool: StrokePathTool, simulatePressure: boolean): void;
  vectorMask(): void;
  deletePath(): void;
  transformPath(): void;
  /** Name of the layer pixel operations will land on, or null when there is
   *  no paint layer directly below the path. */
  targetName(): string | null;
}

let handler: PathOpsHandler | null = null;

export function registerPathOpsHandler(h: PathOpsHandler | null): void {
  handler = h;
}

export const makeSelectionFromPath = (): void => handler?.makeSelection();
export const fillPath = (): void => handler?.fillPath();
export const strokePath = (tool: StrokePathTool, simulatePressure: boolean): void =>
  handler?.strokePath(tool, simulatePressure);
export const vectorMaskFromPath = (): void => handler?.vectorMask();
export const deletePath = (): void => handler?.deletePath();
export const transformPath = (): void => handler?.transformPath();
export const pathOpTargetName = (): string | null => handler?.targetName() ?? null;

/** The path menu, open at a screen point (right-click on the canvas, or the
 *  Pen strip's Path button). */
export const [pathMenuAt, setPathMenuAt] = createSignal<{ x: number; y: number } | null>(null);

/** The Stroke Path dialog. Remembers its last choices, like Photoshop's. */
export const [strokePathDialogOpen, setStrokePathDialogOpen] = createSignal(false);
export const [strokePathTool, setStrokePathTool] = createSignal<StrokePathTool>('brush');
export const [strokePathPressure, setStrokePathPressure] = createSignal(false);
