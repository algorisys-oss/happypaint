import { describe, expect, test } from 'bun:test';
import type { BrushSettings } from '../brush/brush-presets';
import { replayBrush } from './replay-brush';

const b = (stabilizer?: BrushSettings['stabilizer']) => ({ size: 10, stabilizer }) as unknown as BrushSettings;

describe('replayBrush (review N4)', () => {
  test('an old recording without viewScale replays at the scale it was drawn with: 1', () => {
    expect(replayBrush(b({ enabled: true, strength: 0.5 })).stabilizer?.viewScale).toBe(1);
  });
  test('a recorded viewScale is kept', () => {
    expect(replayBrush(b({ enabled: true, strength: 0.5, viewScale: 2.5 })).stabilizer?.viewScale).toBe(2.5);
  });
  test('no stabilizer, nothing changes', () => {
    const brush = b({ enabled: false, strength: 0.5 });
    expect(replayBrush(brush)).toBe(brush);
    const none = b();
    expect(replayBrush(none)).toBe(none);
  });
});
