import { describe, expect, test } from 'bun:test';
import {
  backgroundHex,
  colorState,
  currentHex,
  resetColors,
  setBackgroundHex,
  setHex,
  swapColors,
} from './color-store';

/**
 * Foreground / background colours (v0.173.0). The one thing that must never
 * drift is the swap: an artist flips between two colours dozens of times in a
 * session, so a lossy round-trip would rot the pair. HSV is stored on both
 * sides precisely so a grey (which carries no hue) survives the trip.
 *
 * Run with `bun run test` (from `frontend/`).
 */

describe('foreground / background colours', () => {
  test('swap exchanges the two colours', () => {
    setHex('#ff0000');
    setBackgroundHex('#0000ff');
    swapColors();
    expect(currentHex()).toBe('#0000ff');
    expect(backgroundHex()).toBe('#ff0000');
  });

  test('swapping twice lands exactly back where it started', () => {
    setHex('#3b7dd8');
    setBackgroundHex('#808080'); // a grey: no hue to lose on a hex round-trip
    const fg = currentHex();
    const bg = backgroundHex();
    const hue = colorState.h;
    swapColors();
    swapColors();
    expect(currentHex()).toBe(fg);
    expect(backgroundHex()).toBe(bg);
    expect(colorState.h).toBe(hue); // the picker's wheel position, not just the hex
  });

  test('reset restores the black / white default pair', () => {
    setHex('#ff0000');
    setBackgroundHex('#123456');
    resetColors();
    expect(currentHex()).toBe('#000000');
    expect(backgroundHex()).toBe('#ffffff');
  });
});

describe('picker edit target (gradient stops, round 39)', () => {
  test('default: the picker edits the foreground', async () => {
    const m = await import('./color-store');
    m.routePicker('fg');
    m.setPickerHex('#00ff00');
    expect(m.currentHex()).toBe('#00ff00');
    expect(m.pickerHex()).toBe('#00ff00');
  });

  test('a Bg stop: the picker edits the background and leaves the foreground', async () => {
    const m = await import('./color-store');
    m.routePicker('fg');
    m.setHex('#112233');
    m.routePicker('bg', { label: 'background colour (stop 2)' });
    m.setPickerHex('#7a3cc9');
    expect(m.backgroundHex()).toBe('#7a3cc9');
    expect(m.currentHex()).toBe('#112233');
    m.setPickerHsv({ v: 0.5 });
    expect(m.pickerHex()).toBe(m.backgroundHex());
    m.routePicker('fg');
  });

  test('a Colour stop: the picker shows the stop and sends every edit to it', async () => {
    const m = await import('./color-store');
    m.routePicker('fg');
    m.setHex('#112233');
    const got: string[] = [];
    m.routePicker('stop', { hex: '#8dc96a', sink: (h) => got.push(h), label: 'stop 2' });
    expect(m.pickerHex()).toBe('#8dc96a');
    expect(m.pickerTargetLabel()).toBe('stop 2');
    m.setPickerHex('#5a1fa0');
    expect(got.at(-1)).toBe('#5a1fa0');
    m.setPickerHsv({ h: 120 });
    expect(got.at(-1)).toBe(m.pickerHex());
    expect(m.currentHex()).toBe('#112233'); // foreground untouched
    m.routePicker('fg');
    m.setPickerHex('#ffffff');
    expect(got.length).toBe(2); // back on fg: the stop hears nothing
  });

  test('syncing a grey stop keeps the picker hue', async () => {
    const m = await import('./color-store');
    m.routePicker('stop', { hex: '#ff0000', sink: () => {} });
    m.syncPickerStop('#808080');
    expect(m.pickerHsv().h).toBe(0);
    expect(m.pickerHex()).toBe('#808080');
    m.routePicker('fg');
  });
});

test('an effect that syncs the stop does not undo picker edits (round 39 feedback loop)', async () => {
  const { createRoot, createEffect, createSignal } = await import('solid-js');
  const m = await import('./color-store');
  const [stopHex] = createSignal('#33cc33');
  const sunk: string[] = [];
  m.routePicker('stop', { hex: '#33cc33', sink: (h) => sunk.push(h) });
  const dispose = createRoot((d) => {
    createEffect(() => m.syncPickerStop(stopHex()));
    return d;
  });
  m.setPickerHsv({ h: 270 });
  expect(m.pickerHsv().h).toBe(270);
  expect(sunk.at(-1)).toBe(m.pickerHex());
  dispose();
  m.routePicker('fg');
});
