import { describe, expect, test } from 'bun:test';
import { applyBrush, effectiveBrush, setPreset } from './brush-store';
import { routeBrush } from '../engine/brush/brush-route';

/**
 * The watercolours' dense wet dabs (v0.256.3) must reach the engine through
 * the brush store: effectiveBrush rebuilds `wet` field by field, and the first
 * version of the fix was lost there (the strokes kept their beads).
 */
describe('watercolour wet dab spacing through the brush store', () => {
  test('a watercolour preset carries its dab spacing to the stroke', () => {
    setPreset('watercolor');
    const eb = effectiveBrush();
    expect(eb.wet?.dabSpacing).toBe(0.1);
    const r = routeBrush(eb, { fluid: true });
    expect(r.kind).toBe('wet');
    if (r.kind === 'wet') expect(r.wet.dabSpacing).toBe(0.1);
  });

  test('an oil brush does not', () => {
    setPreset('oil-paint');
    expect(effectiveBrush().wet?.dabSpacing).toBeUndefined();
  });

  test('a custom brush saved from a watercolour keeps it', () => {
    setPreset('watercolor');
    const saved = JSON.parse(JSON.stringify(effectiveBrush()));
    setPreset('oil-paint');
    applyBrush(saved);
    expect(effectiveBrush().wet?.dabSpacing).toBe(0.1);
  });
});
