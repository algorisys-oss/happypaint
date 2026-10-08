import { describe, expect, test } from 'bun:test';
import { dialAngleDeg } from './angle-dial';

/**
 * The brush Angle dial reads a pointer offset from its centre as a tip angle in
 * the Angle slider's convention: degrees counter-clockwise from "pointing
 * right", 0..360 (Photoshop). Screen y grows downward, which is the sign trap.
 */
describe('dialAngleDeg', () => {
  test('right, up, left, down read 0, 90, 180, 270', () => {
    expect(dialAngleDeg(10, 0)).toBe(0);
    expect(dialAngleDeg(0, -10)).toBe(90);
    expect(dialAngleDeg(-10, 0)).toBe(180);
    expect(dialAngleDeg(0, 10)).toBe(270);
  });

  test('up-right is 45° (a "/" nib), never negative', () => {
    expect(dialAngleDeg(10, -10)).toBe(45);
    expect(dialAngleDeg(10, 10)).toBe(315);
  });

  test('rounds to whole degrees, and snaps to 15° when asked', () => {
    expect(dialAngleDeg(10, -1.9)).toBe(11);
    expect(dialAngleDeg(10, -1.9, true)).toBe(15);
    expect(dialAngleDeg(10, 0.5, true)).toBe(0); // 357° snaps round to 0, not 360
  });

  test('the dead centre has no direction', () => {
    expect(dialAngleDeg(0, 0)).toBeNull();
  });
});
