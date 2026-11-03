import { describe, expect, test } from 'bun:test';
import { ACTION_BY_ID, KEY_ACTIONS, browserZoomAction, eventToCombo, formatCombo } from './keybindings';

/**
 * The registry is the source of truth for every configurable shortcut, and its
 * one real failure mode is a *clash*: two actions shipping the same default
 * combo, where one silently never fires (first match wins in `comboToAction`).
 * The settings UI flags duplicates for the user's own overrides, but nothing
 * guarded the defaults we ship — so this does.
 *
 * Run with `bun run test` (from `frontend/`).
 */

/** A KeyboardEvent stand-in — `eventToCombo` only reads these five fields. */
function key(
  k: string,
  mods: { ctrl?: boolean; meta?: boolean; alt?: boolean; shift?: boolean } = {},
): KeyboardEvent {
  return {
    key: k,
    ctrlKey: !!mods.ctrl,
    metaKey: !!mods.meta,
    altKey: !!mods.alt,
    shiftKey: !!mods.shift,
  } as KeyboardEvent;
}

describe('keybinding defaults', () => {
  test('no two actions ship the same default combo', () => {
    const owner = new Map<string, string>();
    const clashes: string[] = [];
    for (const action of KEY_ACTIONS) {
      for (const combo of action.defaults) {
        const held = owner.get(combo);
        if (held) clashes.push(`${combo}: ${held} vs ${action.id}`);
        else owner.set(combo, action.id);
      }
    }
    expect(clashes).toEqual([]);
  });

  test('every action has at least one default and a unique id', () => {
    for (const a of KEY_ACTIONS) expect(a.defaults.length).toBeGreaterThan(0);
    expect(Object.keys(ACTION_BY_ID)).toHaveLength(KEY_ACTIONS.length);
  });
});

describe('Settings shortcut', () => {
  test('Settings is a rebindable View action on Ctrl+,', () => {
    const action = ACTION_BY_ID['toggle-settings'];
    expect(action.category).toBe('View');
    expect(action.defaults[0]).toBe('ctrl+,');
  });

  test('both Ctrl+, and Cmd+, resolve to it — one binding, both platforms', () => {
    expect(eventToCombo(key(',', { ctrl: true }))).toBe('ctrl+,');
    expect(eventToCombo(key(',', { meta: true }))).toBe('ctrl+,');
  });

  test('a bare comma still means "flip back a frame", not Settings', () => {
    expect(eventToCombo(key(','))).toBe(',');
    expect(ACTION_BY_ID['anim-prev-frame'].defaults).toContain(',');
  });

  test('it displays as a readable chord', () => {
    expect(formatCombo('ctrl+,')).toBe('Ctrl + ,');
  });
});

describe('Brush angle shortcut', () => {
  // Artist round 26: turn the nib while painting without opening the panel.
  test('Shift+[ / Shift+] (which arrive as { and }) turn the brush angle', () => {
    expect(eventToCombo(key('{', { shift: true }))).toBe('{');
    expect(eventToCombo(key('}', { shift: true }))).toBe('}');
    expect(ACTION_BY_ID['brush-angle-down'].defaults).toContain('{');
    expect(ACTION_BY_ID['brush-angle-up'].defaults).toContain('}');
    expect(ACTION_BY_ID['brush-angle-up'].category).toBe('Brush');
  });

  test('plain [ and ] stay brush size', () => {
    expect(ACTION_BY_ID['brush-size-down'].defaults).toEqual(['[']);
    expect(ACTION_BY_ID['brush-size-up'].defaults).toEqual([']']);
  });
});

/**
 * Tablet express keys (XP-Pen, Wacom, Huion) default to Ctrl+= / Ctrl+- for
 * zoom. Unbound, those reach the browser and zoom the whole page, panels and
 * all (field round 32). They must resolve to canvas zoom on every layout:
 * the key may come through as '=', '+' (Shift held) or a numpad key.
 */
describe('browserZoomAction', () => {
  const k = (kk: string, code: string, mods: Parameters<typeof key>[1] = { ctrl: true }) =>
    ({ ...key(kk, mods), code }) as KeyboardEvent;

  test('Ctrl/Cmd with = or + zooms in', () => {
    expect(browserZoomAction(k('=', 'Equal'))).toBe('zoom-in');
    expect(browserZoomAction(k('+', 'Equal', { ctrl: true, shift: true }))).toBe('zoom-in');
    expect(browserZoomAction(k('+', 'NumpadAdd'))).toBe('zoom-in');
    expect(browserZoomAction(k('=', 'Equal', { meta: true }))).toBe('zoom-in');
  });

  test('Ctrl with - zooms out, Ctrl+0 fits', () => {
    expect(browserZoomAction(k('-', 'Minus'))).toBe('zoom-out');
    expect(browserZoomAction(k('_', 'Minus', { ctrl: true, shift: true }))).toBe('zoom-out');
    expect(browserZoomAction(k('-', 'NumpadSubtract'))).toBe('zoom-out');
    expect(browserZoomAction(k('0', 'Digit0'))).toBe('zoom-fit');
    expect(browserZoomAction(k('0', 'Numpad0'))).toBe('zoom-fit');
  });

  test('a layout that types = elsewhere still matches by key', () => {
    expect(browserZoomAction(k('=', 'Digit0', { ctrl: true, shift: true }))).toBe('zoom-in');
  });

  test('without Ctrl/Cmd, or with Alt, it is not browser zoom', () => {
    expect(browserZoomAction(k('=', 'Equal', {}))).toBeNull();
    expect(browserZoomAction(k('-', 'Minus', { ctrl: true, alt: true }))).toBeNull();
    expect(browserZoomAction(k('z', 'KeyZ'))).toBeNull();
  });
});
