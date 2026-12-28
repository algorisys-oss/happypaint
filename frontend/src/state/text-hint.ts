import { createSignal } from 'solid-js';

/**
 * The Text tool's hint chip on the canvas (v0.267.0): how to add text, and how
 * to get out again — nothing on screen said so before. Its × hides it for good
 * in this browser; the same words stay in Properties ▸ Text.
 */
const KEY = 'happypaint:text-hint-off';

function load(): boolean {
  try {
    return localStorage.getItem(KEY) !== '1';
  } catch {
    return true;
  }
}

const [shown, setShown] = createSignal(load());
export const textHintShown = shown;

export function hideTextHint(): void {
  setShown(false);
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    /* non-fatal: hidden for this session only */
  }
}

/** The chip's words: typing, or not, and touch (no Esc key) or not. */
export function textHintWords(editing: boolean, coarse: boolean): string {
  if (editing) return coarse ? '✓ keeps the text · ✕ cancels' : 'Esc or ✓ keeps the text · ✕ cancels';
  return coarse
    ? 'Tap to add text · tap a text to edit · pick another tool to leave'
    : 'Click to add text · click a text to edit · Esc leaves Text';
}
