import { describe, expect, test } from 'bun:test';
import { SETTINGS_VERSION, compactLayersFrom, documentTabsFrom } from './settings-store';

/**
 * The one migration in the settings blob: `documentTabs` went from off to on
 * in v0.171.0. `persist()` writes the whole state, so a stored `false` is
 * ambiguous — it is the *old default* for everyone who never opened the
 * setting, and a real choice only for someone who turned it off after v1.
 * The version key is what tells those apart, and getting it wrong either
 * strands every existing user on the old default or overrides a deliberate
 * "off". Both are silent, so they are pinned here.
 *
 * Run with `bun run test` (from `frontend/`).
 */

describe('documentTabsFrom', () => {
  test('a fresh install (nothing stored) gets the strip', () => {
    expect(documentTabsFrom(null)).toBe(true);
    expect(documentTabsFrom(undefined)).toBe(true);
  });

  test('a pre-v1 blob ignores its inherited false', () => {
    expect(documentTabsFrom({ keybindings: {}, documentTabs: false })).toBe(true);
  });

  test('a pre-v1 blob that somehow had it on stays on', () => {
    expect(documentTabsFrom({ keybindings: {}, documentTabs: true })).toBe(true);
  });

  test('from v1 on, an explicit off is obeyed', () => {
    expect(documentTabsFrom({ version: 1, documentTabs: false })).toBe(false);
  });

  test('from v1 on, an explicit on is obeyed', () => {
    expect(documentTabsFrom({ version: 1, documentTabs: true })).toBe(true);
  });

  test('a future version still obeys the stored choice', () => {
    expect(documentTabsFrom({ version: SETTINGS_VERSION + 5, documentTabs: false })).toBe(false);
  });

  test('a corrupt version is treated as pre-v1, not as a decision', () => {
    expect(documentTabsFrom({ version: 'nonsense', documentTabs: false })).toBe(true);
  });

  test('a non-object blob does not throw', () => {
    expect(documentTabsFrom('garbage')).toBe(true);
    expect(documentTabsFrom(42)).toBe(true);
  });
});

describe('compactLayersFrom', () => {
  test('on for a fresh install and for blobs saved before the setting existed', () => {
    expect(compactLayersFrom(null)).toBe(true);
    expect(compactLayersFrom({ keybindings: {}, autosave: 'pause' })).toBe(true);
  });
  test('an explicit off is obeyed, an explicit on kept', () => {
    expect(compactLayersFrom({ compactLayers: false })).toBe(false);
    expect(compactLayersFrom({ compactLayers: true })).toBe(true);
  });
});
