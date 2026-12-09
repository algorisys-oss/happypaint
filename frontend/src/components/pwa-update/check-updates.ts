import { checkForAppUpdate } from './pwa-update';
import { checkForDesktopUpdate } from '../desktop-update/desktop-update';
import { desktopUpdatesAvailable } from '../desktop-update/desktop-update-state';

/**
 * A manual "check for updates", on whichever channel this build updates
 * through: the desktop updater (which shows its own card when it finds a
 * version) or the web service worker (which reloads into a new build).
 */
export type UpdateCheck = 'found' | 'current' | 'failed' | 'unavailable';

export async function checkForUpdatesNow(): Promise<UpdateCheck> {
  if (desktopUpdatesAvailable()) {
    const r = await checkForDesktopUpdate();
    return r === 'available' ? 'found' : r;
  }
  const r = await checkForAppUpdate();
  return r === 'updating' ? 'found' : r;
}

/** What to tell the artist after a check (null: the update UI speaks for itself). */
export function updateCheckMessage(r: UpdateCheck, desktop = desktopUpdatesAvailable()): string | null {
  if (r === 'found') return desktop ? null : 'Update found — reloading…';
  if (r === 'current') return 'You’re on the latest version';
  if (r === 'failed') return 'Couldn’t check for updates. Are you online?';
  return 'Updates unavailable here';
}
