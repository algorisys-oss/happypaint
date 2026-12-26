import { describe, expect, test } from 'bun:test';
import { scrollEdges } from './scroll-edges';

describe('scrollEdges', () => {
  test('a row that fits hides nothing', () => {
    expect(scrollEdges({ scrollLeft: 0, scrollWidth: 500, clientWidth: 500 })).toEqual({ start: false, end: false });
  });
  test('at the start, more is hidden at the end', () => {
    expect(scrollEdges({ scrollLeft: 0, scrollWidth: 900, clientWidth: 500 })).toEqual({ start: false, end: true });
  });
  test('scrolled to the end, more is hidden at the start', () => {
    expect(scrollEdges({ scrollLeft: 400, scrollWidth: 900, clientWidth: 500 })).toEqual({ start: true, end: false });
  });
  test('in the middle, both', () => {
    expect(scrollEdges({ scrollLeft: 200, scrollWidth: 900, clientWidth: 500 })).toEqual({ start: true, end: true });
  });
  test('a sub-pixel remainder (zoomed page) does not count', () => {
    expect(scrollEdges({ scrollLeft: 399.4, scrollWidth: 900, clientWidth: 500 })).toEqual({ start: true, end: false });
    expect(scrollEdges({ scrollLeft: 0.6, scrollWidth: 900, clientWidth: 500 })).toEqual({ start: false, end: true });
  });
});
