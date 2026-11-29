/**
 * Desktop auto-update — the state and the two calls into the Rust side
 * (`check_update` / `install_update` in desktop/src-tauri/src/lib.rs, which
 * drive tauri-plugin-updater).
 *
 * The web build updates through its service worker (pwa-update); this file is
 * the desktop's equivalent. It does nothing outside the desktop app.
 *
 * Install order matters: the open drawing is saved first (`leave`, the same
 * step the web update and switching drawings use), and only then does the app
 * download and install. On a failed save nothing is installed. The download
 * itself is verified against the updater's public key on the Rust side.
 */
import { createSignal } from 'solid-js';

export interface UpdateInfo {
  version: string;
  current_version: string;
  notes?: string | null;
}

export type UpdatePhase =
  | { kind: 'idle' }
  | { kind: 'available'; info: UpdateInfo }
  | { kind: 'downloading'; info: UpdateInfo; downloaded: number; total: number | null }
  | { kind: 'installing'; info: UpdateInfo }
  | { kind: 'failed'; info: UpdateInfo; message: string };

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
interface TauriChannel<T> {
  onmessage: (message: T) => void;
}
interface TauriCore {
  invoke?: Invoke;
  Channel?: new <T>() => TauriChannel<T>;
}

export interface UpdateDeps {
  core: () => TauriCore | undefined;
  /** Save the open drawing and stop input (document-store `leaveDocument`). */
  leave: () => Promise<boolean>;
  /** Undo a leave (document-store `stayOnDocument`). */
  stay: () => void;
}

const [phase, setPhase] = createSignal<UpdatePhase>({ kind: 'idle' });
/** What the update card shows. */
export const updatePhase = phase;
/** "Later" hides the card for the rest of the session. */
const [dismissed, setDismissed] = createSignal<string | null>(null);
export const dismissedVersion = dismissed;
export function dismissUpdate(): void {
  const p = phase();
  if (p.kind !== 'idle') setDismissed(p.info.version);
}

export const tauriCore = (): TauriCore | undefined =>
  (globalThis as { __TAURI__?: { core?: TauriCore } }).__TAURI__?.core;

/** True inside the desktop app, where updates come from the updater. */
export const desktopUpdatesAvailable = (core: () => TauriCore | undefined = tauriCore): boolean =>
  typeof core()?.invoke === 'function';

export type CheckResult = 'available' | 'current' | 'unavailable' | 'failed';

/** Ask for a newer version. `manual` shows the card again even if dismissed. */
export async function checkDesktopUpdate(
  deps: Pick<UpdateDeps, 'core'>,
  manual = false,
): Promise<CheckResult> {
  const invoke = deps.core()?.invoke;
  if (!invoke) return 'unavailable';
  const busy = phase().kind;
  if (busy === 'downloading' || busy === 'installing') return 'available';
  try {
    const info = (await invoke('check_update')) as UpdateInfo | null;
    if (!info) {
      setPhase({ kind: 'idle' });
      return 'current';
    }
    if (manual) setDismissed(null);
    setPhase({ kind: 'available', info });
    return 'available';
  } catch (err) {
    console.warn('[update] check failed:', err);
    return 'failed';
  }
}

/** Save the drawing, then download, install and restart. */
export async function installDesktopUpdate(deps: UpdateDeps): Promise<boolean> {
  const p = phase();
  const core = deps.core();
  if ((p.kind !== 'available' && p.kind !== 'failed') || !core?.invoke || !core.Channel) return false;
  const info = p.info;
  if (!(await deps.leave())) {
    deps.stay();
    setPhase({ kind: 'failed', info, message: 'Your drawing could not be saved, so the update was not installed. Try again in a moment.' });
    return false;
  }
  setPhase({ kind: 'downloading', info, downloaded: 0, total: null });
  const channel = new core.Channel<{ downloaded: number; total: number | null }>();
  channel.onmessage = (m) => {
    const done = m.total != null && m.downloaded >= m.total;
    setPhase(done ? { kind: 'installing', info } : { kind: 'downloading', info, downloaded: m.downloaded, total: m.total });
  };
  try {
    // On success the app restarts (or, on Windows, the installer takes over),
    // so this call does not come back.
    await core.invoke('install_update', { onProgress: channel });
    return true;
  } catch (err) {
    deps.stay();
    setPhase({ kind: 'failed', info, message: String(err) });
    // The Rust side consumed the found update; look it up again so "Try
    // again" has one to install. (Not via checkDesktopUpdate: that would
    // replace the failed card with a plain offer and hide the reason.)
    await core.invoke('check_update').catch(() => {});
    return false;
  }
}

/** Test-only. */
export function resetDesktopUpdateForTests(): void {
  setPhase({ kind: 'idle' });
  setDismissed(null);
}
