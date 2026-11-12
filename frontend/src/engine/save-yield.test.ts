import { describe, expect, test } from 'bun:test';
import { saveMustRush, yieldToMain } from './save-yield';

describe('save yielding (review N2)', () => {
  test('a hidden tab or a leaving save does not yield', () => {
    expect(saveMustRush(false, 'hidden')).toBe(true);
    expect(saveMustRush(true, 'visible')).toBe(true);
    expect(saveMustRush(false, 'visible')).toBe(false);
    expect(saveMustRush(false, undefined)).toBe(false);
  });

  test('yieldToMain resolves every waiter, in order', async () => {
    const order: number[] = [];
    await Promise.all([0, 1, 2].map((i) => yieldToMain().then(() => order.push(i))));
    expect(order).toEqual([0, 1, 2]);
  });

  test('yieldToMain resolves on a new task, after pending microtasks', async () => {
    const seen: string[] = [];
    const y = yieldToMain().then(() => seen.push('yield'));
    void Promise.resolve().then(() => Promise.resolve()).then(() => seen.push('microtasks'));
    await y;
    expect(seen).toEqual(['microtasks', 'yield']);
  });
});
