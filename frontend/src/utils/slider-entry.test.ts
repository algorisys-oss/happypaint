import { describe, expect, test } from 'bun:test';
import { formatEntry, parseEntry } from './slider-entry';

const size = { min: 1, max: 1000, decimals: 1 };
const pct = { min: 1, max: 100, decimals: 0 };

describe('parseEntry', () => {
  test('plain numbers, with or without the unit', () => {
    expect(parseEntry('12', size)).toBe(12);
    expect(parseEntry(' 12 px ', size)).toBe(12);
    expect(parseEntry('40%', pct)).toBe(40);
  });

  test('a decimal comma reads as a point', () => {
    expect(parseEntry('2,5', size)).toBe(2.5);
  });

  test('rounds to the field’s precision', () => {
    expect(parseEntry('2.46', size)).toBe(2.5);
    expect(parseEntry('33.6', pct)).toBe(34);
  });

  test('clamps to the range instead of refusing', () => {
    expect(parseEntry('0', size)).toBe(1);
    expect(parseEntry('5000', size)).toBe(1000);
    expect(parseEntry('-20', pct)).toBe(1);
    expect(parseEntry('150', pct)).toBe(100);
  });

  test('empty or non-numeric input is no value (the edit is dropped)', () => {
    expect(parseEntry('', size)).toBeNull();
    expect(parseEntry('   ', size)).toBeNull();
    expect(parseEntry('abc', size)).toBeNull();
    expect(parseEntry('1e3', size)).toBeNull();
    expect(parseEntry('1.2.3', size)).toBeNull();
  });
});

describe('formatEntry', () => {
  test('drops a trailing .0 and rounds to the precision', () => {
    expect(formatEntry(12, size)).toBe('12');
    expect(formatEntry(2.46, size)).toBe('2.5');
    expect(formatEntry(33.4, pct)).toBe('33');
  });
});
