/**
 * A unit test's timing budget, judged only when the machine is quiet.
 *
 * A clock measures the machine as well as the code. Under load (other builds,
 * the browser suite, a second session) the vector performance tests failed 4–6
 * at a time at load 22–24 on 12 cores (2026-12-18) with no code change, and the
 * earlier answer, widening limits "for a loaded machine", let a 0.3 ms
 * operation keep a 500 ms budget. So the limit stays what the code needs, and
 * on a busy machine (1-minute load above half the cores, as the browser suite
 * judges it) the result is printed as NOT JUDGED instead of passing or failing.
 * Re-run on a quiet machine to judge it.
 */
import { expect } from 'bun:test';
import { cpus, loadavg } from 'node:os';

export const machineBusy = (): boolean => loadavg()[0] > cpus().length * 0.5;

export function expectWithinBudget(label: string, ms: number, limitMs: number): void {
  if (machineBusy()) {
    console.log(`NOT JUDGED (busy, load ${loadavg()[0].toFixed(1)} on ${cpus().length} cores): ${label}: ${ms.toFixed(1)} ms (limit ${limitMs} ms)`);
    return;
  }
  expect(ms).toBeLessThan(limitMs);
}
