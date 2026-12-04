import { describe, expect, test } from 'bun:test';
import { averagePremultiplied } from './paint-engine';

describe('averagePremultiplied (eyedropper sample size)', () => {
  test('a dark fleck among paper pixels pulls the mean only by its share', () => {
    const paper = [200, 180, 160, 255];
    const fleck = [120, 100, 90, 255];
    const px = [...Array(24).fill(paper).flat(), ...fleck];
    const [r, , , a] = averagePremultiplied(px)!;
    expect(a).toBe(255);
    expect(r).toBeCloseTo((200 * 24 + 120) / 25, 6);
  });

  test('transparent pixels do not grey the colour', () => {
    // Half the square is empty: the mean, un-premultiplied, is still pure red.
    const px = [255, 0, 0, 255, 0, 0, 0, 0];
    const [r, g, b, a] = averagePremultiplied(px)!;
    expect(r / a).toBe(1);
    expect(g).toBe(0);
    expect(b).toBe(0);
  });

  test('all transparent: nothing to pick', () => {
    expect(averagePremultiplied([0, 0, 0, 0, 0, 0, 0, 0])).toBeNull();
    expect(averagePremultiplied([])).toBeNull();
  });
});
