import { describe, expect, test } from 'bun:test';
import { browserAxes } from './font-axes';

const inter = { opsz: { min: 14, default: 14, max: 32 }, wght: { min: 100, default: 400, max: 900 } };
const ubuntu = { wdth: { min: 75, default: 100, max: 100 }, wght: { min: 100, default: 400, max: 800 } };

describe('browserAxes', () => {
  test('bold is wght 700; regular at the default is no change', () => {
    expect(browserAxes(ubuntu, { bold: true, italic: false, size: 72 })).toEqual({ wdth: 100, wght: 700 });
    expect(browserAxes(ubuntu, { bold: false, italic: false, size: 72 })).toBeNull();
  });
  test('opsz follows the size in px, clamped to the axis', () => {
    expect(browserAxes(inter, { bold: false, italic: false, size: 20 })).toEqual({ wght: 400, opsz: 20 });
    expect(browserAxes(inter, { bold: false, italic: false, size: 64 })).toEqual({ wght: 400, opsz: 32 });
    expect(browserAxes(inter, { bold: false, italic: false, size: 10 })).toBeNull();
  });
  test('a weight the axis lacks is clamped', () => {
    expect(browserAxes({ wght: { min: 300, default: 300, max: 600 } }, { bold: true, italic: false, size: 12 })).toEqual({ wght: 600 });
  });
  test('italic sets ital; other axes keep their defaults', () => {
    expect(browserAxes({ ital: { min: 0, default: 0, max: 1 }, GRAD: { min: -1, default: 0, max: 1 } }, { bold: false, italic: true, size: 12 })).toEqual({ ital: 1 });
  });
  test('a static font has no axes', () => {
    expect(browserAxes({}, { bold: true, italic: true, size: 30 })).toBeNull();
  });
});
