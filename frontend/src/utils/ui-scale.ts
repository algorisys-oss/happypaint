/**
 * Interface size (Settings ▸ Interface; artist round 44: "global interface
 * scaling", as Krita and Photoshop have).
 *
 * In the desktop app it is the webview's own page zoom (`set_ui_scale` in
 * desktop/src-tauri/src/lib.rs): everything scales together, the page sees a
 * new devicePixelRatio and the canvas keeps drawing at full resolution, so
 * nothing else needs to know. CSS `zoom` was the alternative and was turned
 * down: popovers placed from getBoundingClientRect drift under it.
 *
 * In a browser tab the browser's own zoom does exactly this already, so the
 * setting only points there.
 */

/** The steps offered, as fractions. */
export const UI_SCALES = [0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const;

export function clampUiScale(v: unknown): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : 1;
  return Math.min(2, Math.max(0.75, Math.round(n * 100) / 100));
}

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
const tauriInvoke = (): Invoke | undefined =>
  (globalThis as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__?.core?.invoke;

/** True in the desktop app, where the setting can act. */
export const canScaleUi = (): boolean => !!tauriInvoke();

/** Apply a scale; false (and nothing done) outside the desktop app. */
export async function applyUiScale(scale: number): Promise<boolean> {
  const invoke = tauriInvoke();
  if (!invoke) return false;
  try {
    await invoke('set_ui_scale', { scale: clampUiScale(scale) });
    return true;
  } catch {
    return false; // an older desktop build without the command
  }
}
