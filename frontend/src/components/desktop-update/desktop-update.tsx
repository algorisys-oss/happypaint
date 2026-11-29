import { onCleanup, onMount, Show, type Component } from 'solid-js';
import { leaveDocument, stayOnDocument } from '../../state/document-store';
import {
  checkDesktopUpdate,
  desktopUpdatesAvailable,
  dismissedVersion,
  dismissUpdate,
  installDesktopUpdate,
  tauriCore,
  updatePhase,
} from './desktop-update-state';

/** First check this long after start, so it never competes with opening a drawing. */
const FIRST_CHECK_MS = 10_000;
/** Then again this often, for an app left open for days. */
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

const deps = { core: tauriCore, leave: leaveDocument, stay: stayOnDocument };

/** Manual check (What's New ▸ Check for updates on desktop). */
export const checkForDesktopUpdate = () => checkDesktopUpdate(deps, true);

const mb = (bytes: number) => (bytes / (1024 * 1024)).toFixed(1);

/**
 * DesktopUpdate — the desktop app's update card. Checks the GitHub release
 * feed in the background and, when a newer version exists, offers to install
 * it. Nothing installs without the artist's click. Renders nothing in the
 * browser. A dev build (`cargo tauri dev`) never finds an update: the Rust
 * `check_update` answers "current" in debug builds.
 * Mounted once in the app shell.
 */
const DesktopUpdate: Component = () => {
  if (!desktopUpdatesAvailable()) return null;

  onMount(() => {
    const first = setTimeout(() => void checkDesktopUpdate(deps), FIRST_CHECK_MS);
    const every = setInterval(() => void checkDesktopUpdate(deps), CHECK_EVERY_MS);
    onCleanup(() => {
      clearTimeout(first);
      clearInterval(every);
    });
  });

  const visible = () => {
    const p = updatePhase();
    if (p.kind === 'idle') return false;
    // While it downloads or installs, the card stays: there is no going back.
    if (p.kind === 'downloading' || p.kind === 'installing') return true;
    return dismissedVersion() !== p.info.version;
  };

  return (
    <Show when={visible()}>
      {(() => {
        const p = updatePhase;
        const info = () => {
          const v = p();
          return v.kind === 'idle' ? null : v.info;
        };
        return (
          <div class="update-card" role="status" aria-live="polite">
            <p class="update-card__title">HappyPaint {info()?.version} is available</p>
            <Show when={p().kind === 'available'}>
              <p>
                You have {info()?.current_version}. Installing saves your drawing first, then restarts HappyPaint.
                What's New shows the changes after the restart.
              </p>
              <div class="update-card__actions">
                <button type="button" class="button button--primary" onClick={() => void installDesktopUpdate(deps)}>
                  Install and restart
                </button>
                <button type="button" class="button" onClick={dismissUpdate}>
                  Later
                </button>
              </div>
            </Show>
            <Show when={p().kind === 'downloading'}>
              {(() => {
                const d = () => p() as Extract<ReturnType<typeof p>, { kind: 'downloading' }>;
                return (
                  <>
                    <p>
                      Downloading…{' '}
                      {d().total ? `${mb(d().downloaded)} of ${mb(d().total!)} MB` : `${mb(d().downloaded)} MB`}
                    </p>
                    {/* Two elements, not one with an optional value: setting
                        `value` to undefined throws ("non-finite"), and that
                        throw happened inside the phase change, before the
                        install was ever called (found in the v0.214.0 e2e). */}
                    <Show when={d().total} fallback={<progress class="update-card__progress" />}>
                      {(total) => <progress class="update-card__progress" max={total()} value={d().downloaded} />}
                    </Show>
                  </>
                );
              })()}
            </Show>
            <Show when={p().kind === 'installing'}>
              <p>Installing… HappyPaint restarts in a moment.</p>
            </Show>
            <Show when={p().kind === 'failed'}>
              <p class="update-card__error">
                The update did not install. {(p() as Extract<ReturnType<typeof p>, { kind: 'failed' }>).message}
              </p>
              <div class="update-card__actions">
                <button type="button" class="button button--primary" onClick={() => void installDesktopUpdate(deps)}>
                  Try again
                </button>
                <button type="button" class="button" onClick={dismissUpdate}>
                  Later
                </button>
              </div>
            </Show>
          </div>
        );
      })()}
    </Show>
  );
};

export default DesktopUpdate;
