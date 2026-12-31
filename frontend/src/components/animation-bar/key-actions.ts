/**
 * key-actions — copy, cut, paste and delete of motion keys with the notice each
 * one shows, and the keyboard shortcuts for them (v0.272.3).
 *
 * Ctrl/Cmd+C and Delete already mean pixels: Delete on the canvas clears the
 * layer. So the shortcuts mean keys only while the timeline is the last thing
 * touched AND keys are selected or being selected. A press on the canvas, or on
 * any other panel, hands them back.
 */

import {
  clearKeySelection,
  copySelectedKeys,
  deleteSelectedKeys,
  keyRows,
  pasteKeysAtPlayhead,
  selectAllKeys,
  selectedKeyCount,
  selectingKeys,
  setSelectingKeys,
} from '../../state/animation-motion';
import { animationState } from '../../state/animation-store';
import { noteKeysCopied } from '../../state/clipboard-store';
import { flashNotice } from '../../state/ui-store';

const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

function putOnClipboard(): number {
  const n = copySelectedKeys();
  if (!n) return 0;
  noteKeysCopied();
  // Ctrl/Cmd+V prefers an image on the system clipboard, so an old one there
  // would win over the keys. This replaces it; refused, the old image stays.
  void navigator.clipboard?.writeText('HappyPaint motion keys').catch(() => {});
  return n;
}

export function copyKeys(): void {
  const n = putOnClipboard();
  flashNotice(n ? `${plural(n, 'key')} copied` : 'No keys selected');
}

export function cutKeys(): void {
  const n = putOnClipboard();
  if (n) deleteSelectedKeys('Cut keyframes');
  flashNotice(n ? `${plural(n, 'key')} cut` : 'No keys selected');
}

export function deleteKeys(): void {
  const n = deleteSelectedKeys();
  flashNotice(n ? `${plural(n, 'key')} deleted` : 'No keys selected');
}

export function pasteKeys(): void {
  const rows = keyRows().some((k) => k.part) ? 'rows' : 'tracks';
  const r = pasteKeysAtPlayhead();
  const parts = [`${plural(r.pasted, 'key')} pasted${r.tracks > 1 ? ` on ${r.tracks} ${rows}` : ''}`];
  if (r.grewTo) parts.push(`the timeline is now ${r.grewTo} frames`);
  if (r.tracksLeft) parts.push(`${plural(r.tracksLeft, `copied ${rows.slice(0, -1)}`)} had no ${rows.slice(0, -1)} to go on`);
  if (r.keysLeft) parts.push(`${plural(r.keysLeft, 'key')} past the longest hold left out`);
  flashNotice(parts.join(' · '), parts.length > 1 ? 4000 : undefined);
}

let timelineTouched = false;

/** Follow whether the timeline (`bar`) was the last thing touched or focused. */
export function trackTimelineTouch(bar: HTMLElement): () => void {
  const onDown = (e: PointerEvent) => {
    timelineTouched = e.target instanceof Node && bar.contains(e.target);
  };
  const onFocus = () => {
    timelineTouched = true;
  };
  window.addEventListener('pointerdown', onDown, true);
  bar.addEventListener('focusin', onFocus);
  return () => {
    window.removeEventListener('pointerdown', onDown, true);
    bar.removeEventListener('focusin', onFocus);
    timelineTouched = false;
  };
}

/** Run the motion-key shortcut `e` stands for; false when it is not one. */
export function handleKeyShortcut(e: KeyboardEvent): boolean {
  if (!timelineTouched || !animationState.enabled || e.altKey || e.shiftKey) return false;
  if (!selectingKeys() && !selectedKeyCount()) return false;
  if (e.ctrlKey || e.metaKey) {
    switch (e.key.toLowerCase()) {
      case 'a':
        selectAllKeys(true);
        return true;
      case 'c':
        copyKeys();
        return true;
      case 'x':
        cutKeys();
        return true;
      default:
        return false;
    }
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    deleteKeys();
    return true;
  }
  if (e.key === 'Escape') {
    if (selectedKeyCount()) clearKeySelection();
    else setSelectingKeys(false);
    return true;
  }
  return false;
}
