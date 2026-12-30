/**
 * float-stack — which floating panel is on top (v0.271.4, Shriraj's
 * feedback 2026-12-29). Before, each floating window had a fixed z-index from
 * its CSS (Layers/Brush/Color 60, Properties/Align/Navigator/History/Reference
 * 70, the tool dock 25–30), so a panel you clicked could stay under another.
 * Now touching a floating window (mouse, pen or finger, anywhere on it) moves
 * it to the top of one shared order, as in Photoshop, Krita and Clip Studio.
 *
 * Keys: a panel id (`layers`, `brush`, …), `group:<gid>` for a floating panel
 * group, and `tools` for the tool dock. The order is a band of z-indexes,
 * FLOAT_Z_BASE … FLOAT_Z_BASE + MAX_STACK: above the canvas overlays (≤ 50),
 * below menus, flyouts, popovers and dialogs (≥ 80), so a raised panel never
 * covers an open menu. It persists to localStorage, so the order survives a
 * reload.
 */
import { createSignal } from 'solid-js';

export const FLOAT_Z_BASE = 60;
/** How many keys hold their own level; older ones share the base. */
export const MAX_STACK = 19;
const KEY = 'happypaint.floatStack.v1';

/** A stored order → a clean list of unique string keys, newest last. */
export function parseStack(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    const out: string[] = [];
    for (const k of v) if (typeof k === 'string' && k.length > 0 && k.length < 200 && !out.includes(k)) out.push(k);
    return out.slice(-MAX_STACK);
  } catch {
    return [];
  }
}

/** `order` with `key` moved to the top (the end), trimmed to MAX_STACK. */
export function raised(order: readonly string[], key: string): string[] {
  if (order[order.length - 1] === key) return order as string[];
  return [...order.filter((k) => k !== key), key].slice(-MAX_STACK);
}

/** z-index of `key` in `order`: a key never raised sits at the base. */
export function zOf(order: readonly string[], key: string): number {
  const i = order.indexOf(key);
  return i < 0 ? FLOAT_Z_BASE : FLOAT_Z_BASE + 1 + i;
}

function load(): string[] {
  try {
    return parseStack(localStorage.getItem(KEY));
  } catch {
    return [];
  }
}

const [order, setOrder] = createSignal<string[]>(load());

/** The current order, bottom first (for tests and the debug hooks). */
export const floatStack = order;

/** Bring a floating window to the front. */
export function raiseFloat(key: string): void {
  const next = raised(order(), key);
  if (next === order()) return;
  setOrder(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode / quota: the order just isn't remembered */
  }
}

/** Reactive z-index for a floating window's inline style. */
export const floatZ = (key: string): string => String(zOf(order(), key));

/** The stack key of the floating window an event landed in, if any. */
export function floatKeyAt(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null;
  // A group first: its member panels carry data-float-panel too.
  const group = target.closest<HTMLElement>('[data-float-group]');
  if (group?.dataset.floatGroup) return `group:${group.dataset.floatGroup}`;
  const panel = target.closest<HTMLElement>('[data-float-panel]');
  if (panel?.dataset.floatPanel && panel.dataset.floatStack !== 'off') return panel.dataset.floatPanel;
  if (target.closest('[data-float-tools]')) return 'tools';
  return null;
}

let installed = false;
/**
 * Listen once, on the document, in the capture phase: a window comes to the
 * front on pointerdown, before its own handlers run (a drag, a button), so
 * even a press that a child stops still raises it.
 */
export function installFloatStack(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  document.addEventListener(
    'pointerdown',
    (e) => {
      const key = floatKeyAt(e.target);
      if (key) raiseFloat(key);
    },
    { capture: true },
  );
}
