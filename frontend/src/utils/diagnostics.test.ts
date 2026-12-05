import { beforeEach, describe, expect, test } from 'bun:test';
import { clearHealthLog, healthLog, logHealth } from './diagnostics';

/**
 * The health log (v0.241.13): kept across reloads, capped, trimmed, and
 * tolerant of a corrupt store. (buildReport needs a DOM; the browser test
 * covers it.)
 */
const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage ??= {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};

describe('health log', () => {
  beforeEach(() => clearHealthLog());

  test('records kind, detail and version, oldest first', () => {
    logHealth('gl-context-lost');
    logHealth('save-failed', 'autosave: QuotaExceededError');
    const log = healthLog();
    expect(log.map((e) => e.kind)).toEqual(['gl-context-lost', 'save-failed']);
    expect(log[1].detail).toBe('autosave: QuotaExceededError');
    expect(typeof log[0].v).toBe('string');
  });

  test('keeps the last 40 and trims long details', () => {
    for (let i = 0; i < 50; i++) logHealth('error', `${i} ${'x'.repeat(500)}`);
    const log = healthLog();
    expect(log.length).toBe(40);
    expect(log[0].detail!.startsWith('10 ')).toBe(true);
    expect(log[0].detail!.length).toBe(300);
  });

  test('a corrupt store reads as empty and is replaced', () => {
    localStorage.setItem('happypaint:health', '{not json');
    expect(healthLog()).toEqual([]);
    logHealth('error', 'after');
    expect(healthLog().length).toBe(1);
  });
});
