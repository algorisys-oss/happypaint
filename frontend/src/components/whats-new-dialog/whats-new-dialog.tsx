import type { Component } from 'solid-js';
import { createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import X from 'lucide-solid/icons/x';
import Sparkles from 'lucide-solid/icons/sparkles';
import RotateCw from 'lucide-solid/icons/rotate-cw';
import { WHATS_NEW } from '../../data/whats-new';
import { pushEscape } from '../../utils/escape-stack';
import { flashNotice } from '../../state/ui-store';
import { checkForAppUpdate } from '../pwa-update/pwa-update';
import { checkForDesktopUpdate } from '../desktop-update/desktop-update';
import './whats-new-dialog.css';

/**
 * WhatsNewDialog — the "What's new" changelog popup, opened by tapping the app
 * version in the status bar / gallery footer. Lists the recent releases from
 * `data/whats-new.ts`. Self-contained: open-state and "last seen version" live
 * here as module-level state so any surface can open it and read the unseen dot.
 *
 * Mounted once (globally, in the app shell) so it works on every route.
 */

const SEEN_KEY = 'happypaint-whatsnew-seen';

const [open, setOpen] = createSignal(false);
/** Reactive: is the What's-New popup open? */
export const isWhatsNewOpen = open;
export function openWhatsNew(): void {
  setOpen(true);
}
export function closeWhatsNew(): void {
  setOpen(false);
}

function lastSeenVersion(): string | null {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}

function markWhatsNewSeen(version: string): void {
  try {
    localStorage.setItem(SEEN_KEY, version);
  } catch {
    /* storage unavailable */
  }
}

/**
 * Whether to nudge the user (the "new" dot) about unseen changes. First-time
 * visitors (no stored value) are silently marked seen and NOT nudged — the tour
 * greets them instead; the dot is for returning users who upgraded.
 */
export function hasUnseenWhatsNew(currentVersion: string): boolean {
  const seen = lastSeenVersion();
  if (seen === null) {
    markWhatsNewSeen(currentVersion);
    return false;
  }
  return seen !== currentVersion;
}

const WhatsNewDialog: Component = () => {
  // Claim Escape ONLY while the popup is actually showing. Unlike every other
  // dialog, this one is mounted for the whole app lifetime (app.tsx) and gates
  // only its markup on `open()` — so registering here unconditionally parked a
  // closer on the escape stack forever. The stack is LIFO and consumes the key,
  // so that one dead closer swallowed Escape app-wide: cancelling a shape, a
  // pen path, a selection draft, a transform or a measurement all silently
  // stopped working (found 2026-08-31).
  createEffect(() => {
    if (open()) onCleanup(pushEscape(() => closeWhatsNew()));
  });
  // Opening the popup means you've seen the current build's notes.
  createEffect(() => {
    if (open()) markWhatsNewSeen(__APP_VERSION__);
  });

  const [checking, setChecking] = createSignal(false);
  const checkUpdates = async () => {
    setChecking(true);
    flashNotice('Checking for updates…');
    if (import.meta.env.MODE === 'desktop') {
      // Desktop: the updater shows its own card when it finds a version.
      const result = await checkForDesktopUpdate();
      if (result === 'available') closeWhatsNew();
      else if (result === 'current') flashNotice('You’re on the latest version');
      else if (result === 'failed') flashNotice('Couldn’t check for updates. Are you online?');
      else flashNotice('Updates unavailable here');
      setChecking(false);
      return;
    }
    const result = await checkForAppUpdate();
    if (result === 'updating') flashNotice('Update found — reloading…');
    else if (result === 'current') flashNotice('You’re on the latest version');
    else flashNotice('Updates unavailable here');
    setChecking(false);
  };

  return (
    <Show when={open()}>
      <div
        class="dialog-backdrop"
        onPointerDown={(e) => e.target === e.currentTarget && closeWhatsNew()}
      >
        <div class="whatsnew" role="dialog" aria-label="What's new">
          <header class="whatsnew__head">
            <Sparkles size={18} class="whatsnew__spark" />
            <h2 class="whatsnew__title">What’s new</h2>
            <span class="whatsnew__vpill">v{__APP_VERSION__}</span>
            <button
              class="whatsnew__close"
              onClick={() => closeWhatsNew()}
              aria-label="Close"
              data-tip="Close"
            >
              <X size={18} />
            </button>
          </header>

          <div class="whatsnew__body">
            <For each={WHATS_NEW}>
              {(entry) => (
                <section class="whatsnew__entry">
                  <div class="whatsnew__meta">
                    <span
                      class="whatsnew__badge"
                      classList={{ 'is-current': entry.version === __APP_VERSION__ }}
                    >
                      v{entry.version}
                    </span>
                    <Show when={entry.title}>
                      <span class="whatsnew__entry-title">{entry.title}</span>
                    </Show>
                    <span class="whatsnew__date">{entry.date}</span>
                  </div>
                  <ul class="whatsnew__list">
                    <For each={entry.items}>{(item) => <li>{item}</li>}</For>
                  </ul>
                </section>
              )}
            </For>
          </div>

          <footer class="whatsnew__foot">
            <Show when={import.meta.env.MODE !== 'desktop' || !import.meta.env.DEV}>
              <button
                class="button whatsnew__update"
                onClick={checkUpdates}
                disabled={checking()}
                data-tip="Check for a newer version"
              >
                <RotateCw size={15} classList={{ 'whatsnew__spin': checking() }} />
                Check for updates
              </button>
            </Show>
            <button class="button button--primary" onClick={() => closeWhatsNew()}>
              Close
            </button>
          </footer>
        </div>
      </div>
    </Show>
  );
};

export default WhatsNewDialog;
