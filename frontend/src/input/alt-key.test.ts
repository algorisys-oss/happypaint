import { describe, expect, test } from 'bun:test';
import { createAltKey, isAltPress, releaseWasLost } from './alt-key';

const key = (k: string, altKey = false) => ({ key: k, altKey });

describe('alt-key: the Alt-eyedropper trusts the keyboard, not a stale altKey', () => {
  test('a pointer event claiming Alt is not an Alt-press after Alt was released', () => {
    const alt = createAltKey();
    alt.keyDown(key('Alt', true));
    expect(isAltPress({ altKey: true }, alt)).toBe(true);
    alt.keyUp(key('Alt'));
    // Windows menu mode: the browser still says altKey on the next pen press.
    expect(isAltPress({ altKey: true }, alt)).toBe(false);
  });

  test('a lone Alt release asks for preventDefault; Alt+key does not', () => {
    const alt = createAltKey();
    alt.keyDown(key('Alt', true));
    expect(alt.keyUp(key('Alt'))).toBe(true);
    alt.keyDown(key('Alt', true));
    alt.keyDown(key('e', true));
    expect(alt.keyUp(key('Alt'))).toBe(false);
  });

  test('any key event resyncs the state; blur resets it', () => {
    const alt = createAltKey();
    alt.keyDown(key('Alt', true));
    alt.keyDown(key('-', false)); // the keyup was lost, but this event knows
    expect(alt.held).toBe(false);
    alt.keyDown(key('Alt', true));
    alt.reset();
    expect(alt.held).toBe(false);
  });

  test('releaseWasLost: hovers with nothing pressed, never touch or a contact', () => {
    expect(releaseWasLost({ pointerType: 'pen', buttons: 0, pressure: 0 })).toBe(true);
    expect(releaseWasLost({ pointerType: 'mouse', buttons: 0, pressure: 0 })).toBe(true);
    expect(releaseWasLost({ pointerType: 'pen', buttons: 1, pressure: 0.4 })).toBe(false);
    expect(releaseWasLost({ pointerType: 'pen', buttons: 0, pressure: 0.3 })).toBe(false);
    expect(releaseWasLost({ pointerType: 'mouse', buttons: 1, pressure: 0.5 })).toBe(false);
    expect(releaseWasLost({ pointerType: 'touch', buttons: 0, pressure: 0 })).toBe(false);
  });
});
