import { describe, expect, test } from 'bun:test';
import { parseLayout } from './dock-store';

/** The tool dock is docked left by default (2026-10-10). A stored `null` was
 *  written by the old floating default, so it reads as the new default; only
 *  `'float'` — written since — means the artist chose to float it. */
describe('tool dock default', () => {
  test('fresh install: docked left', () => {
    expect(parseLayout(null).toolsDock).toBe('left');
  });

  test('old stored null: docked left', () => {
    expect(parseLayout(JSON.stringify({ toolsDock: null })).toolsDock).toBe('left');
  });

  test('a chosen float or side is kept', () => {
    expect(parseLayout(JSON.stringify({ toolsDock: 'float' })).toolsDock).toBeNull();
    expect(parseLayout(JSON.stringify({ toolsDock: 'right' })).toolsDock).toBe('right');
  });
});
