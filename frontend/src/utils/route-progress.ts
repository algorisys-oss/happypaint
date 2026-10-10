/**
 * route-progress — lets slow-but-working route loads tell the stuck-navigation
 * watchdog (app.tsx) that they are still moving.
 *
 * The watchdog reloads a tab whose navigation is still pending after 12 s,
 * which is right for a hung chunk and wrong for a big drawing that simply
 * takes longer to decode: a 50-layer 2048² drawing opened in 19.5 s, the
 * reload at 12 s threw that work away and the open took 43 s (2026-10-10).
 * A loader calls noteRouteProgress() as it goes (the editor does, once per
 * decoded layer); the watchdog only acts after a full window with none.
 */

let lastProgress = Date.now();

/** Something the pending route is waiting on just moved forward. */
export function noteRouteProgress(now = Date.now()): void {
  lastProgress = now;
}

/** True when nothing has reported progress for `windowMs`. */
export function routeStalled(windowMs: number, now = Date.now()): boolean {
  return now - lastProgress >= windowMs;
}
