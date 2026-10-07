import { describe, expect, test } from 'bun:test';
import { defaultGradientState, parseGradientState } from './gradient-store';

/**
 * The gradient preset library is read back from localStorage on every launch,
 * so a corrupt or old entry must degrade field by field, never throw, and
 * never lose the presets that are still well-formed.
 */

const stop = (pos: number, source = 'fg') => ({ pos, source, color: [0, 0, 0], opacity: 1 });

describe('parseGradientState', () => {
  test('first run: linear, Foreground to Transparent — the tool as it always was', () => {
    const s = parseGradientState(null);
    expect(s.shape).toBe('linear');
    expect(s.activePresetId).toBe('fg-transparent');
    expect(s.stops.map((x) => x.opacity)).toEqual([1, 0]);
    expect(s.presets).toEqual([]);
  });

  test('corrupt JSON falls back to the defaults', () => {
    expect(parseGradientState('{nope')).toEqual(defaultGradientState());
  });

  test('round-trips a saved state', () => {
    const saved = {
      shape: 'diamond',
      stops: [stop(0), stop(1, 'bg')],
      presets: [{ id: 'g1', name: 'Sunset', stops: [stop(0, 'fixed'), stop(1, 'fixed')] }],
      activePresetId: 'g1',
    };
    expect(parseGradientState(JSON.stringify(saved))).toEqual(saved as never);
  });

  test('drops a malformed preset but keeps the good ones', () => {
    const raw = JSON.stringify({
      presets: [
        { id: 'bad', name: 'Bad', stops: [stop(0)] },
        { id: 'ok', name: 'Ok', stops: [stop(0), stop(1)] },
      ],
    });
    expect(parseGradientState(raw).presets.map((p) => p.id)).toEqual(['ok']);
  });

  test('an unknown shape or a dangling preset id resets just that field', () => {
    const s = parseGradientState(JSON.stringify({ shape: 'spiral', activePresetId: 'gone', stops: [stop(0), stop(1)] }));
    expect(s.shape).toBe('linear');
    expect(s.activePresetId).toBeNull();
    expect(s.stops).toHaveLength(2);
  });
});
