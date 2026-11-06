import { describe, expect, test } from 'bun:test';
import { AUTOSAVE_MODES, DEFAULT_AUTOSAVE, autosaveMinutes } from './settings-store';

/**
 * The Auto-save setting (v0.205.0). The canvas reads `autosaveMinutes` to pick
 * between "a couple of seconds after a pause" (null), an interval (minutes),
 * and Manual (null, never timed) — a wrong answer here silently changes when
 * an artist's work is written. Run with `bun run test` (from `frontend/`).
 */
describe('auto-save setting', () => {
  test('the default keeps the old behaviour: save when you pause', () => {
    expect(DEFAULT_AUTOSAVE).toBe('pause');
  });

  test('intervals give their minutes; pause and manual are not timed', () => {
    expect(autosaveMinutes('2m')).toBe(2);
    expect(autosaveMinutes('5m')).toBe(5);
    expect(autosaveMinutes('10m')).toBe(10);
    expect(autosaveMinutes('15m')).toBe(15);
    expect(autosaveMinutes('pause')).toBeNull();
    expect(autosaveMinutes('manual')).toBeNull();
  });

  test('the settings list offers every mode once, the requested intervals included', () => {
    const ids = AUTOSAVE_MODES.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(['pause', '2m', '5m', '10m', '15m', 'manual']);
  });
});
