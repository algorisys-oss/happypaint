import { describe, expect, test } from 'bun:test';
import { MIX_DEFAULTS, parseMixSettings } from './mix-grid-store';

describe('parseMixSettings', () => {
  test('nothing saved → defaults', () => {
    expect(parseMixSettings(null)).toEqual(MIX_DEFAULTS);
  });

  test('corrupted JSON → defaults', () => {
    expect(parseMixSettings('{oops')).toEqual(MIX_DEFAULTS);
  });

  test('keeps valid saved values', () => {
    const saved = { corners: ['#000000', '#FFFFFF', '#ff0000', '#00ff00'], rows: 1, cols: 15, space: 'rgb' };
    expect(parseMixSettings(JSON.stringify(saved))).toEqual({
      corners: ['#000000', '#ffffff', '#ff0000', '#00ff00'],
      rows: 1,
      cols: 15,
      space: 'rgb',
    });
  });

  test('a bad corner takes that corner’s default only', () => {
    const s = parseMixSettings(JSON.stringify({ corners: ['#000000', 'red', 42] }));
    expect(s.corners).toEqual(['#000000', MIX_DEFAULTS.corners[1], MIX_DEFAULTS.corners[2], MIX_DEFAULTS.corners[3]]);
  });

  test('clamps sizes and rejects an unknown space', () => {
    const s = parseMixSettings(JSON.stringify({ rows: 0, cols: 400, space: 'hsl' }));
    expect(s.rows).toBe(1);
    expect(s.cols).toBe(15);
    expect(s.space).toBe('oklab');
  });

  test('non-numeric sizes take the defaults', () => {
    const s = parseMixSettings(JSON.stringify({ rows: '9', cols: null }));
    expect(s.rows).toBe(MIX_DEFAULTS.rows);
    expect(s.cols).toBe(MIX_DEFAULTS.cols);
  });
});
