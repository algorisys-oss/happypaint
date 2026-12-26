import { describe, expect, test } from 'bun:test';
import { noteRouteProgress, noteRouteStep, routeStalled, routeStepReport } from './route-progress';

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

describe('route steps (what a stuck navigation was waiting on)', () => {
  test('a named step counts as progress', () => {
    noteRouteProgress(0);
    noteRouteStep('reading the drawing', 20_000);
    expect(routeStalled(12_000, 25_000)).toBe(false);
  });

  test('the report names the last step and how long it has run', () => {
    noteRouteStep('loading fonts', 3_000);
    expect(routeStepReport(15_500)).toBe('loading fonts, 12500 ms ago');
  });

  test('plain progress keeps the step it belongs to', () => {
    noteRouteStep('decoding layers', 1_000);
    noteRouteProgress(9_000); // one more layer decoded
    expect(routeStepReport(10_000)).toBe('decoding layers, 9000 ms ago');
  });
});
