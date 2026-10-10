import { describe, expect, test } from 'bun:test';
import { noteRouteProgress, routeStalled } from './route-progress';

describe('route progress', () => {
  test('a route with no progress reports is stalled once the window passes', () => {
    noteRouteProgress(0);
    expect(routeStalled(12_000, 11_999)).toBe(false);
    expect(routeStalled(12_000, 12_000)).toBe(true);
  });

  test('the window starts when the navigation does, not at page load', () => {
    noteRouteProgress(0); // page loaded long ago
    noteRouteProgress(100_000); // the watchdog marks the start of a navigation
    expect(routeStalled(12_000, 105_000)).toBe(false);
  });

  test('each progress report restarts the window', () => {
    noteRouteProgress(1_000);
    noteRouteProgress(20_000); // a slow open still decoding layers
    expect(routeStalled(12_000, 25_000)).toBe(false);
    expect(routeStalled(12_000, 32_000)).toBe(true);
  });
});
