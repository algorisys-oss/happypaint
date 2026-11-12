import { describe, expect, test } from 'bun:test';
import { leaveNeedsSave } from './leave-gate';

describe('leaveNeedsSave (review F02)', () => {
  test('the gallery and other pages save first', () => {
    expect(leaveNeedsSave('/', 'd1')).toBe(true);
    expect(leaveNeedsSave('/docs', 'd1')).toBe(true);
    expect(leaveNeedsSave('#/', 'd1')).toBe(true);
  });

  test('another drawing is the editor switch’s job', () => {
    expect(leaveNeedsSave('/editor/d2', 'd1')).toBe(false);
    expect(leaveNeedsSave('/editor/d2?x=1', 'd1')).toBe(false);
  });

  test('Back and Forward save first', () => {
    expect(leaveNeedsSave(-1, 'd1')).toBe(true);
    expect(leaveNeedsSave(0, 'd1')).toBe(false);
  });

  test('nothing open, nothing to save', () => {
    expect(leaveNeedsSave('/', null)).toBe(false);
  });
});
