import { describe, expect, test } from 'bun:test';
import { evaluateNumericExpression as ev } from './eval-expr';

describe('evaluateNumericExpression', () => {
  test('plain numbers, signs and decimals', () => {
    expect(ev('42')).toBe(42);
    expect(ev(' -5 ')).toBe(-5);
    expect(ev('+7')).toBe(7);
    expect(ev('12.5')).toBe(12.5);
    expect(ev('12,5')).toBe(12.5);
    expect(ev(3)).toBe(3);
  });

  test('precedence and parentheses', () => {
    expect(ev('2+3*4')).toBe(14);
    expect(ev('(4+1)*8')).toBe(40);
    expect(ev('10/4')).toBe(2.5);
  });

  test('percent is of the base', () => {
    expect(ev('50%', 200)).toBe(100);
    expect(ev('200-50%', 200)).toBe(100);
    expect(ev('(10+10)%', 50)).toBe(10);
  });

  test('a leading * or / works on the base', () => {
    expect(ev('*2', 120)).toBe(240);
    expect(ev('/3', 90)).toBe(30);
  });

  test('anything else is rejected, never evaluated', () => {
    for (const bad of ['', '   ', 'abc', '2+', '(1+2', '1/0', 'alert(1)', '1e3', '2 2', null, undefined]) {
      expect(ev(bad as string)).toBeNull();
    }
  });
});

describe('units in a number (v0.252.0)', () => {
  // A field shown in mm at 300 DPI: 1 in = 25.4 mm, 1 pt = 25.4/72 mm.
  const mm = (u: string) => ({ mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, px: 25.4 / 300 } as Record<string, number>)[u] ?? null;
  test('a unit after a number converts to the field unit', () => {
    expect(ev('1in', 0, mm)).toBeCloseTo(25.4, 9);
    expect(ev('2 cm', 0, mm)).toBeCloseTo(20, 9);
    expect(ev('72pt + 10mm', 0, mm)).toBeCloseTo(35.4, 9);
    expect(ev('(1in)*2', 0, mm)).toBeCloseTo(50.8, 9);
    expect(ev('300px', 0, mm)).toBeCloseTo(25.4, 9);
  });
  test('a bare number is in the field unit', () => {
    expect(ev('12', 0, mm)).toBe(12);
  });
  test('an unknown unit, or units with no resolver, is not a number', () => {
    expect(ev('2furlongs', 0, mm)).toBeNull();
    expect(ev('10mm')).toBeNull();
  });
});
