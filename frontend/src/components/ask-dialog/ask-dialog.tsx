import type { Component } from 'solid-js';
import { createEffect, onCleanup, Show } from 'solid-js';
import { pushEscape } from '../../utils/escape-stack';
import { answerAsk, currentAsk } from './ask';

/**
 * AskDialog — renders the question from `askConfirm` / `askText` (see ask.ts).
 * Mounted once in the app shell, so every route can ask. Self-gated: renders
 * nothing while no question is open.
 */
const AskDialog: Component = () => {
  // Claim Escape only while open (same rule as AboutDialog). The escape stack
  // ignores keys typed into a text field, so the input handles its own Escape.
  createEffect(() => {
    if (currentAsk()) onCleanup(pushEscape(() => answerAsk(null)));
  });

  return (
    <Show when={currentAsk()} keyed>
      {(ask) => {
        let input: HTMLInputElement | undefined;
        const submit = () => answerAsk(ask.kind === 'text' ? (input?.value ?? '') : true);
        return (
          <div class="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && answerAsk(null)}>
            <form
              class="dialog dialog--ask"
              role={ask.kind === 'confirm' ? 'alertdialog' : 'dialog'}
              aria-modal="true"
              aria-label={ask.title}
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              <h2 class="dialog__title">{ask.title}</h2>
              <Show when={ask.message}>
                <p class="dialog__message">{ask.message}</p>
              </Show>
              <Show when={ask.kind === 'text'}>
                <input
                  ref={(el) => {
                    input = el;
                    // Focus + select once mounted, like the native prompt.
                    queueMicrotask(() => el.select());
                  }}
                  class="dialog__input"
                  type="text"
                  value={ask.initial ?? ''}
                  placeholder={ask.placeholder}
                  aria-label={ask.title}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      answerAsk(null);
                    }
                  }}
                />
              </Show>
              <div class="dialog__actions">
                <button
                  type="button"
                  class="button"
                  // A destructive confirm starts on Cancel, so a stray Enter can't delete.
                  ref={(el) => ask.kind === 'confirm' && ask.danger && queueMicrotask(() => el.focus())}
                  onClick={() => answerAsk(null)}
                >
                  {ask.cancelLabel ?? 'Cancel'}
                </button>
                <button
                  type="submit"
                  class={`button ${ask.danger ? 'button--danger' : 'button--primary'}`}
                  ref={(el) => ask.kind === 'confirm' && !ask.danger && queueMicrotask(() => el.focus())}
                >
                  {ask.confirmLabel ?? 'OK'}
                </button>
              </div>
            </form>
          </div>
        );
      }}
    </Show>
  );
};

export default AskDialog;
