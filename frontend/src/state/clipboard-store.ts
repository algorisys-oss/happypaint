/**
 * Clipboard store — dispatches image-insert and copy/cut/paste to the active
 * canvas (which owns the engine). The canvas registers a handler on mount; the
 * toolbar and keyboard call these triggers.
 */

export interface ClipboardHandler {
  /** Open a file picker and insert the chosen image as a new layer. */
  insertImageFile(): void;
  copy(): void;
  cut(): void;
  paste(): void;
  /** Whether there is something on the internal clipboard (for UI enabling). */
  hasClipboard(): boolean;
}

let handler: ClipboardHandler | null = null;

export function registerClipboardHandler(h: ClipboardHandler | null): void {
  handler = h;
}

export const insertImageFile = (): void => handler?.insertImageFile();
export const copySelection = (): void => handler?.copy();
export const cutSelection = (): void => handler?.cut();
export const pasteClipboard = (): void => handler?.paste();
