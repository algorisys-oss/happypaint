/**
 * leave-gate — which navigations away from the editor must save first.
 *
 * Switching to another drawing already saves before the switch (`loadDoc` →
 * `leaveDocument`, round 21). Every other way out — the gallery button, closing
 * the last tab, the menu's Gallery item, the browser's Back button — just
 * unmounted the editor and left a teardown save that nobody awaited, so a
 * failure there lost the work silently (review F02, 2026-11-11). The editor's
 * before-leave hook asks this helper, saves, and only then lets the router go.
 */

/**
 * True when leaving for `to` must save the open drawing first. A move to
 * another drawing is left to the editor's own switch (it shows the tab
 * spinner); a history step (a number) may go anywhere, so it saves.
 */
export function leaveNeedsSave(to: string | number, openId: string | null): boolean {
  if (!openId) return false;
  if (typeof to === 'number') return to !== 0;
  const path = to.replace(/^#/, '').split(/[?#]/)[0];
  return !/^\/editor\/[^/]+\/?$/.test(path);
}
