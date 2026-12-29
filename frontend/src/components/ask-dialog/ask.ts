import { createSignal } from 'solid-js';

/**
 * ask — in-app replacements for `window.confirm` / `window.prompt`.
 *
 * The native boxes can be switched off by the browser: after a few in a row
 * Chrome offers "Prevent this page from creating additional dialogs", and from
 * then on `prompt()` returns null and `confirm()` false instantly, so a button
 * built on them silently does nothing (the gallery's Rename/Delete, reported
 * 2026-10-10). They also look nothing like the app on iPad. These render
 * through AskDialog, which is mounted once in the app shell.
 *
 * One question at a time: asking again while one is open cancels the old one
 * (it resolves as Cancel), so no caller is left awaiting forever.
 */

export interface AskOptions {
  title: string;
  message?: string;
  /** Label on the confirm button (default "OK"). */
  confirmLabel?: string;
  /** Red confirm button, for destructive actions. */
  danger?: boolean;
  /** Label on the cancel button (default "Cancel"). */
  cancelLabel?: string;
}

export interface TextAskOptions extends AskOptions {
  initial?: string;
  placeholder?: string;
}

export interface OpenAsk extends TextAskOptions {
  kind: 'confirm' | 'text';
}

type Answer = string | true | null;

const [current, setCurrent] = createSignal<OpenAsk | null>(null);
let settle: ((answer: Answer) => void) | null = null;

/** Reactive: the question on screen, or null. */
export const currentAsk = current;

function open(ask: OpenAsk): Promise<Answer> {
  answerAsk(null); // cancel anything still open
  return new Promise((resolve) => {
    settle = resolve;
    setCurrent(ask);
  });
}

/** Close the open question. `null` = Cancel; text for a text ask; `true` to confirm. */
export function answerAsk(answer: Answer): void {
  const resolve = settle;
  settle = null;
  setCurrent(null);
  resolve?.(answer);
}

/** Resolves true on confirm, false on Cancel / Escape / backdrop. */
export async function askConfirm(opts: AskOptions): Promise<boolean> {
  return (await open({ ...opts, kind: 'confirm' })) !== null;
}

/** Resolves the trimmed text, or null on Cancel or when left blank. */
export async function askText(opts: TextAskOptions): Promise<string | null> {
  const answer = await open({ ...opts, kind: 'text' });
  const text = typeof answer === 'string' ? answer.trim() : '';
  return text || null;
}
