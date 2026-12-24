/**
 * Delete the selected text object (user request 2026-12-24): the Text tool's
 * trash button and the Delete key, as Select Shape has for shapes.
 *
 * Before this, the only way was to select all of the text, delete it and
 * commit, which removes an empty object; Delete with a text box selected said
 * "Convert text layer to a paint layer first" instead. The layer goes with its
 * last text (an empty text layer is a blank paint layer, nothing you want);
 * either way one undo brings it back.
 *
 * The canvas owns the text editor, so it registers how to close it without
 * committing (`setTextEditorHooks`): deleting while typing removes the object
 * and drops the edit, or, for a new text not yet placed, just drops it.
 */
import { createSignal } from 'solid-js';
import { deleteLayer, findLayerMeta, removeTextObject } from './document-store';
import { setActiveText, toolState } from './tool-store';
import { flashNotice } from './ui-store';

interface TextEditorHooks {
  /** Close the editor without committing. */
  cancel: () => void;
}

let hooks: TextEditorHooks | null = null;
/** Whether the editor is open (reactive, so the toolbar can show the button). */
const [editorOpen, setEditorOpen] = createSignal(false);

export function setTextEditorHooks(h: TextEditorHooks | null): void {
  hooks = h;
}
export function noteTextEditorOpen(open: boolean): void {
  setEditorOpen(open);
}

/** True when the Text tool has something to delete. */
export function canDeleteText(): boolean {
  if (toolState.tool !== 'text') return false;
  if (editorOpen()) return true;
  const sel = toolState.activeText;
  return !!(sel && findLayerMeta(sel.layerId)?.texts?.[sel.objIndex]);
}

/** Delete the selected text object (or drop the text being typed). */
export function deleteSelectedText(): boolean {
  const sel = toolState.activeText;
  const meta = sel ? findLayerMeta(sel.layerId) : null;
  const texts = meta?.texts;
  if (!sel || !texts?.[sel.objIndex]) {
    // A new text that was never placed: nothing to remove but the edit.
    if (editorOpen()) {
      hooks?.cancel();
      return true;
    }
    return false;
  }
  if (meta!.locked) {
    flashNotice('Layer is locked', 2000);
    return false;
  }
  hooks?.cancel();
  setActiveText(null);
  if (texts.length === 1) deleteLayer(sel.layerId);
  else removeTextObject(sel.layerId, sel.objIndex);
  return true;
}
