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
