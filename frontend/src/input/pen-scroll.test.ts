import { describe, expect, test } from 'bun:test';
import { allowsVerticalPan, penScrollIntent, PEN_SCROLL_SLOP, stylusPansNatively } from './pen-scroll';

describe('allowsVerticalPan', () => {
  test('pans where a finger would', () => {
    for (const v of ['auto', '', 'manipulation', 'pan-y', 'pan-x pan-y', 'pan-up', 'pan-down pinch-zoom']) {
      expect(allowsVerticalPan(v)).toBe(true);
    }
  });
  test('leaves sliders, drag handles and the canvas alone', () => {
    for (const v of ['none', 'pan-x', 'pinch-zoom', 'pan-left pan-right']) expect(allowsVerticalPan(v)).toBe(false);
  });
});

describe('penScrollIntent', () => {
  test('waits inside the slop', () => {
    expect(penScrollIntent(3, 4)).toBe('wait');
    expect(penScrollIntent(0, PEN_SCROLL_SLOP - 0.1)).toBe('wait');
  });
  test('a mostly vertical move scrolls, either way', () => {
    expect(penScrollIntent(2, 12)).toBe('scroll');
    expect(penScrollIntent(-5, -9)).toBe('scroll');
  });
  test('a mostly sideways move lets go (a horizontal slider, a tile drag)', () => {
    expect(penScrollIntent(12, 3)).toBe('abandon');
  });
});

describe('stylusPansNatively', () => {
  test('iPadOS (reports a Mac with touch) and Android pan by themselves', () => {
    expect(stylusPansNatively('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5)).toBe(true);
    expect(stylusPansNatively('Mozilla/5.0 (Linux; Android 14)', 'Linux armv8l', 5)).toBe(true);
  });
  test('desktop Windows, Linux and Mac do not', () => {
    expect(stylusPansNatively('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Win32', 10)).toBe(false);
    expect(stylusPansNatively('Mozilla/5.0 (X11; Linux x86_64)', 'Linux x86_64', 0)).toBe(false);
    expect(stylusPansNatively('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 0)).toBe(false);
  });
});
