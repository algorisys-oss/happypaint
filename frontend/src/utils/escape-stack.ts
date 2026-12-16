/**
 * escape-stack — one global Escape handler that closes the *topmost* open
 * overlay (dialog / popover). Each overlay registers a closer while it's open
 * (`pushEscape`) and unregisters when it closes; Escape pops the most recently
 * registered one (LIFO = what's visually on top), so a single press closes one
 * thing, not all of them.
 *
 * Capture phase + stopPropagation so it runs before the canvas's Escape (which
 * cancels selections/transforms) — that only fires when nothing is open.
 *
 * Guard: ignored while a text field is focused, so per-field Escape handlers
 * (layer rename, the canvas text editor) and native input behaviour still work.
 */

type Closer = () => void;

const stack: Closer[] = [];
let installed = false;

const NOT_TEXT = new Set(['range', 'checkbox', 'radio', 'color', 'button', 'submit', 'reset', 'file']);

function isTextTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el) return false;
  // Sliders, check boxes and the like take no typing: Escape still closes
  // the dialog after one was used (v0.249.0; before, touching a slider in
  // Recolour Artwork left Esc dead until you clicked elsewhere).
  if (el.tagName === 'INPUT') return !NOT_TEXT.has((el as HTMLInputElement).type);
  return el.tagName === 'TEXTAREA' || el.isContentEditable;
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.key !== 'Escape' || e.defaultPrevented || stack.length === 0) return;
  if (isTextTarget(e.target)) return;
  e.preventDefault();
  e.stopPropagation();
  stack[stack.length - 1]();
}

/** Register `close` as the active Escape target; returns an unregister fn. */
export function pushEscape(close: Closer): () => void {
  if (!installed && typeof window !== 'undefined') {
    window.addEventListener('keydown', onKeyDown, true);
    installed = true;
  }
  stack.push(close);
  return () => {
    const i = stack.lastIndexOf(close);
    if (i >= 0) stack.splice(i, 1);
  };
}
