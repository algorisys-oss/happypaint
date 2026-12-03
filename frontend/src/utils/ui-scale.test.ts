import { afterEach, describe, expect, test } from 'bun:test';
import { applyUiScale, canScaleUi, clampUiScale } from './ui-scale';

const g = globalThis as { __TAURI__?: unknown };
afterEach(() => { delete g.__TAURI__; });

describe('ui scale', () => {
  test('clamps to 75–200% and rejects junk', () => {
    expect(clampUiScale(1.25)).toBe(1.25);
    expect(clampUiScale(5)).toBe(2);
    expect(clampUiScale(0.1)).toBe(0.75);
    expect(clampUiScale('big')).toBe(1);
    expect(clampUiScale(NaN)).toBe(1);
  });

  test('does nothing in a browser tab', async () => {
    expect(canScaleUi()).toBe(false);
    expect(await applyUiScale(1.5)).toBe(false);
  });

  test('asks the desktop shell, clamped', async () => {
    const calls: unknown[] = [];
    g.__TAURI__ = { core: { invoke: async (cmd: string, args: unknown) => { calls.push([cmd, args]); } } };
    expect(canScaleUi()).toBe(true);
    expect(await applyUiScale(9)).toBe(true);
    expect(calls).toEqual([['set_ui_scale', { scale: 2 }]]);
  });

  test('an older desktop build without the command is not an error', async () => {
    g.__TAURI__ = { core: { invoke: async () => { throw new Error('unknown command'); } } };
    expect(await applyUiScale(1.25)).toBe(false);
  });
});
