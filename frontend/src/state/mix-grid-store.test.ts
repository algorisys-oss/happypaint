import { describe, expect, test } from 'bun:test';
import { MIX_DEFAULTS, parseMixSettings } from './mix-grid-store';

describe('parseMixSettings', () => {
  test('nothing saved → defaults', () => {
    expect(parseMixSettings(null)).toEqual(MIX_DEFAULTS);
  });

  test('corrupted JSON → defaults', () => {
    expect(parseMixSettings('{oops')).toEqual(MIX_DEFAULTS);
  });

  test('the defaults are the four-corner grid, with all six wells filled', () => {
    expect(MIX_DEFAULTS.count).toBe(4);
    for (const hex of Object.values(MIX_DEFAULTS.wells)) expect(hex).toMatch(/^#[0-9a-f]{6}$/);
  });

  test('keeps valid saved values', () => {
    const wells = { tl: '#000000', tm: '#111111', tr: '#FFFFFF', bl: '#ff0000', bm: '#222222', br: '#00ff00' };
    const saved = { wells, count: 6, rows: 1, cols: 15, space: 'rgb' };
    expect(parseMixSettings(JSON.stringify(saved))).toEqual({
      wells: { ...wells, tr: '#ffffff' },
      count: 6,
      rows: 1,
      cols: 15,
      space: 'rgb',
    });
  });

  test('a bad well takes that well’s default only', () => {
    const s = parseMixSettings(JSON.stringify({ wells: { tl: '#000000', tr: 'red', bm: 42 } }));
    expect(s.wells).toEqual({ ...MIX_DEFAULTS.wells, tl: '#000000' });
  });

  test('clamps sizes and the colour count, and rejects an unknown space', () => {
    const s = parseMixSettings(JSON.stringify({ rows: 0, cols: 400, count: 9, space: 'hsl' }));
    expect(s.rows).toBe(1);
    expect(s.cols).toBe(15);
    expect(s.count).toBe(6);
    expect(s.space).toBe('oklab');
    expect(parseMixSettings(JSON.stringify({ count: 1 })).count).toBe(2);
  });

  test('non-numeric sizes take the defaults', () => {
    const s = parseMixSettings(JSON.stringify({ rows: '9', cols: null, count: 'six' }));
    expect(s.rows).toBe(MIX_DEFAULTS.rows);
    expect(s.cols).toBe(MIX_DEFAULTS.cols);
    expect(s.count).toBe(MIX_DEFAULTS.count);
  });
});
