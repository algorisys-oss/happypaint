/**
 * Clipboard store — dispatches image-insert and copy/cut/paste to the active
 * canvas (which owns the engine). The canvas registers a handler on mount; the
 * toolbar and keyboard call these triggers.
 */

export interface ClipboardHandler {
  /** Open a file picker and insert the chosen image as a new layer. */
  insertImageFile(): void;
  /** Insert an already-decoded image (e.g. a camera capture) as a new layer. */
  insertImageBlob(blob: Blob): void;
  /**
   * Read an image off the *system* clipboard (async Clipboard API) and insert
   * it as a new layer. Works on touch-only iPadOS Safari, where there's no
   * Cmd+V and the canvas isn't an editable field. Falls back to the file
   * picker when the clipboard holds no image or the API is unavailable/denied.
   */
  pasteImageFromSystem(): void;
  copy(): void;
  cut(): void;
  paste(): void;
  /** Whether there is something on the internal clipboard (for UI enabling). */
  hasClipboard(): boolean;
}

/**
 * The copied pixels themselves, held HERE rather than inside the canvas.
 *
 * This used to be a local in `PaintCanvas`'s `onMount` closure, which was fine
 * while a canvas outlived everything. Now that switching documents tears the
 * canvas down and builds a new one (v0.168.2), a clipboard living there is
 * destroyed on the way out — so copy-here-paste-there, the whole point of
 * having several documents open, could not work. Module scope outlives the
 * canvas; the engine crops and converts the region to fit whatever document it
 * is finally pasted into.
 */
export interface ClipboardRegion {
  rect: { x: number; y: number; width: number; height: number };
  pixels: Uint8Array | Float32Array;
  /** The document it was copied from — for "pasted from another drawing" UI. */
  sourceDocumentId: string | null;
}

let region: ClipboardRegion | null = null;

export function setClipboardRegion(r: ClipboardRegion | null): void {
  region = r;
}

export function clipboardRegion(): ClipboardRegion | null {
  return region;
}

let handler: ClipboardHandler | null = null;

export function registerClipboardHandler(h: ClipboardHandler | null): void {
  handler = h;
}

export const insertImageFile = (): void => handler?.insertImageFile();
export const insertImageBlob = (blob: Blob): void => handler?.insertImageBlob(blob);
export const pasteImageFromSystem = (): void => handler?.pasteImageFromSystem();
export const copySelection = (): void => handler?.copy();
export const cutSelection = (): void => handler?.cut();
export const pasteClipboard = (): void => handler?.paste();
export const hasClipboard = (): boolean => handler?.hasClipboard() ?? false;
