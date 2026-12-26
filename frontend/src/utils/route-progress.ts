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
/**
 * The step the pending route is in, and when it began. A stuck navigation
 * logged only "still pending" (2026-12-25: twice in browser-suite runs, never
 * reproduced in ~130 scripted hops at idle, CPU and GPU load), so the
 * watchdog's message now names the step it stalled in.
 */
let step = 'navigation started';
let stepAt = lastProgress;

/** Something the pending route is waiting on just moved forward. */
export function noteRouteProgress(now = Date.now()): void {
  lastProgress = now;
}

/** The pending route begins a named step (also counts as progress). */
export function noteRouteStep(name: string, now = Date.now()): void {
  step = name;
  stepAt = now;
  lastProgress = now;
}

/** "<last step>, <ms> ms ago": for the stuck-navigation log line. */
export function routeStepReport(now = Date.now()): string {
  return `${step}, ${now - stepAt} ms ago`;
}

/** True when nothing has reported progress for `windowMs`. */
export function routeStalled(windowMs: number, now = Date.now()): boolean {
  return now - lastProgress >= windowMs;
}
