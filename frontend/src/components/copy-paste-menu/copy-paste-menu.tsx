import { type Component, onCleanup, onMount } from 'solid-js';
import Scissors from 'lucide-solid/icons/scissors';
import Copy from 'lucide-solid/icons/copy';
import CopyPlus from 'lucide-solid/icons/copy-plus';
import ClipboardPaste from 'lucide-solid/icons/clipboard-paste';
import { copySelection, cutSelection, hasClipboard, pasteClipboard, selectionToLayer } from '../../state/clipboard-store';
import { documentState } from '../../state/document-store';
import { toggleCopyPaste } from '../../state/ui-store';
import './copy-paste-menu.css';

/**
 * CopyPasteMenu — Procreate's three-finger-swipe-down pill: Cut / Copy /
 * Duplicate / Paste on the current selection (or the whole active layer).
 * Duplicate copies the selection to a new layer (Ctrl+J).
 * Opened by the gesture (or another swipe closes it); an action, an outside
 * tap, or Esc dismisses it. Cut/Copy honour the active selection exactly like
 * the keyboard shortcuts — they share the same clipboard handler.
 */
const CopyPasteMenu: Component = () => {
  const close = () => toggleCopyPaste(false);
  const act = (fn: () => void) => () => {
    fn();
    close();
  };

  const onOutside = (e: PointerEvent) => {
    if (!(e.target as HTMLElement).closest('.copy-paste-menu')) close();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  onMount(() => {
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener('keydown', onKey);
  });
  onCleanup(() => {
    document.removeEventListener('pointerdown', onOutside);
    document.removeEventListener('keydown', onKey);
  });

  return (
    <div class="copy-paste-menu" role="menu" aria-label="Copy and paste">
      <button role="menuitem" onClick={act(cutSelection)}>
        <Scissors size={14} />
        <span>Cut</span>
      </button>
      <button role="menuitem" onClick={act(copySelection)}>
        <Copy size={14} />
        <span>Copy</span>
      </button>
      {/* Procreate's "Copy & Paste": the selection onto its own layer, or the
          whole layer when nothing is selected (round 21). */}
      <button
        role="menuitem"
        disabled={!documentState.activeLayerId}
        onClick={act(() => selectionToLayer(false))}
      >
        <CopyPlus size={14} />
        <span>Duplicate</span>
      </button>
      <button role="menuitem" disabled={!hasClipboard()} onClick={act(pasteClipboard)}>
        <ClipboardPaste size={14} />
        <span>Paste</span>
      </button>
    </div>
  );
};

export default CopyPasteMenu;
