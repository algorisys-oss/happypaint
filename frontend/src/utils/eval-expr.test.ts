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
