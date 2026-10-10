import { describe, expect, test } from 'bun:test';
import { shrinkWetBounds } from './wet-extent';

const box = (minX: number, minY: number, maxX: number, maxY: number) => ({ minX, minY, maxX, maxY });

describe('shrinkWetBounds', () => {
  test('shrinks to the measured cells plus the spread since the request', () => {
    // Measured 2 steps ago: pad = reach·(2+1) + reach = 16 with reach 4.
    const r = shrinkWetBounds(box(0, 0, 1000, 800), { x: 300, y: 200, width: 100, height: 50 }, null, 2, 4);
    expect(r).toEqual(box(284, 184, 416, 266));
  });

  test('never grows the rect', () => {
    const r = shrinkWetBounds(box(290, 190, 420, 260), { x: 300, y: 200, width: 100, height: 50 }, null, 2, 4);
    expect(r).toEqual(box(290, 190, 416, 260));
  });

  test('keeps deposits made after the request', () => {
    const r = shrinkWetBounds(box(0, 0, 1000, 800), { x: 300, y: 200, width: 100, height: 50 }, box(700, 600, 760, 640), 0, 4);
    expect(r).toEqual(box(292, 192, 768, 648));
  });

  test('nothing wet and nothing fresh collapses to the centre point', () => {
    expect(shrinkWetBounds(box(100, 100, 300, 500), null, null, 3, 4)).toEqual(box(200, 300, 200, 300));
  });

  test('nothing measured but fresh deposits keeps just those', () => {
    expect(shrinkWetBounds(box(0, 0, 1000, 800), null, box(10, 20, 30, 40), 1, 4)).toEqual(box(0, 8, 42, 52));
  });
});
