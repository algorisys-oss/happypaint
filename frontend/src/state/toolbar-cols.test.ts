import { describe, expect, it } from 'bun:test';
import { colsFromLegacySize } from './ui-store';

describe('colsFromLegacySize (tool strip widths saved before v0.258.5)', () => {
  it('turns a width snapped to 34 px buttons back into its column count', () => {
    expect(colsFromLegacySize(10 + 1 * 38)).toBe(1);
    expect(colsFromLegacySize(10 + 2 * 38)).toBe(2);
    expect(colsFromLegacySize(10 + 3 * 38)).toBe(3);
    expect(colsFromLegacySize(352)).toBe(9);
  });
  it('keeps odd or broken values in range', () => {
    expect(colsFromLegacySize(0)).toBe(1);
    expect(colsFromLegacySize(-50)).toBe(1);
    expect(colsFromLegacySize(99999)).toBe(20);
  });
});
