import { describe, expect, test } from 'bun:test';
import { fitWithin, PATTERN_IMPORT_MAX } from './pattern-import';

/** Imported pattern tiles are stored in the layer, so they are capped in size. */
describe('fitWithin', () => {
  test('a small image is kept at its own size', () => {
    expect(fitWithin(128, 64)).toEqual({ w: 128, h: 64 });
  });
  test(`a large one fits ${PATTERN_IMPORT_MAX} on its longer side, aspect kept`, () => {
    expect(fitWithin(2048, 1024)).toEqual({ w: 512, h: 256 });
    expect(fitWithin(300, 1200)).toEqual({ w: 128, h: 512 });
  });
  test('degenerate sizes never produce a zero-size canvas', () => {
    expect(fitWithin(0, 0)).toEqual({ w: 1, h: 1 });
    expect(fitWithin(5000, 1)).toEqual({ w: 512, h: 1 });
  });
});
