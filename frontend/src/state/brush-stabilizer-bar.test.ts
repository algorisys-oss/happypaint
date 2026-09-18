import { describe, expect, test } from 'bun:test';
import {
  brushState,
  setOpacity,
  setPreset,
  setStabilizer,
  setStabilizerAmount,
  setStabilizerStrength,
} from './brush-store';
import { BRUSH_PRESETS } from '../engine/brush/brush-presets';

/**
 * The topbar Stabilizer slider (artist feedback round 17): one 0–100 control
 * that both sets the strength and switches the stabilizer, plus the NaN guards
 * its editable number field (and Opacity's) rely on.
 */
describe('topbar stabilizer amount', () => {
  test('dragging above 0 turns the stabilizer on at that strength', () => {
    setPreset(BRUSH_PRESETS[0].id);
    setStabilizer(false);
    setStabilizerAmount(0.3);
    expect(brushState.stabilizer).toBe(true);
    expect(brushState.stabilizerStrength).toBeCloseTo(0.3);
  });

  test('0 turns it off but keeps the last strength for the toggle', () => {
    setStabilizerAmount(0.4);
    setStabilizerAmount(0);
    expect(brushState.stabilizer).toBe(false);
    expect(brushState.stabilizerStrength).toBeCloseTo(0.4);
    setStabilizer(true);
    expect(brushState.stabilizerStrength).toBeCloseTo(0.4);
  });

  test('clamps, and ignores a half-typed number field', () => {
    setStabilizerAmount(2);
    expect(brushState.stabilizerStrength).toBe(1);
    setStabilizerAmount(NaN);
    expect(brushState.stabilizer).toBe(true);
    expect(brushState.stabilizerStrength).toBe(1);
    setStabilizerStrength(NaN);
    expect(brushState.stabilizerStrength).toBe(1);
  });

  test('opacity ignores NaN from its number field', () => {
    setOpacity(0.5);
    setOpacity(NaN);
    expect(brushState.opacity).toBe(0.5);
  });
});
