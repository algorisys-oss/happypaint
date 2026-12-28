import { describe, expect, test } from 'bun:test';
import { parseLayout } from './dock-store';
import { leaveTextTool, setTool, toolState } from './tool-store';
import { textHintWords } from './text-hint';

/**
 * Text tool UX (v0.267.0): the Text window became a section of Properties,
 * and Esc gained a way out of the tool.
 *
 * Run with `bun run test` (from `frontend/`).
 */

describe('leaving the Text tool', () => {
  test('goes back to the tool used before Text', () => {
    setTool('eraser');
    setTool('text');
    leaveTextTool();
    expect(toolState.tool).toBe('eraser');
  });

  test('re-choosing Text while in it keeps the tool it came from', () => {
    setTool('pen');
    setTool('text');
    setTool('text');
    leaveTextTool();
    expect(toolState.tool).toBe('pen');
  });

  test('does nothing under another tool', () => {
    setTool('brush');
    leaveTextTool();
    expect(toolState.tool).toBe('brush');
  });

  test('clears the selected text box', () => {
    setTool('brush');
    setTool('text');
    leaveTextTool();
    expect(toolState.activeText).toBeNull();
  });
});

describe('hint words', () => {
  test('say how to leave, and use no Esc on touch', () => {
    expect(textHintWords(false, false)).toContain('Esc leaves Text');
    expect(textHintWords(false, true)).not.toContain('Esc');
    expect(textHintWords(true, false)).toContain('Esc or ✓ keeps the text');
    expect(textHintWords(true, true)).toBe('✓ keeps the text · ✕ cancels');
  });
});

describe('a saved layout from before v0.267.0', () => {
  test('a docked Text panel drops out; the other panels keep their places', () => {
    const l = parseLayout(
      JSON.stringify({
        text: { kind: 'dock', side: 'right' },
        layers: { kind: 'dock', side: 'right' },
        order: { left: [], right: ['layers', 'text'] },
      }),
    );
    expect('text' in l).toBe(false);
    expect(l.order.right).toEqual(['layers']);
    expect(l.layers).toEqual({ kind: 'dock', side: 'right' });
  });

  test('a floating group with Text loses only that member', () => {
    const l = parseLayout(
      JSON.stringify({
        text: { kind: 'group', group: 'g1' },
        align: { kind: 'group', group: 'g1' },
        properties: { kind: 'group', group: 'g1' },
        groups: { g1: { x: 40, y: 50, members: ['text', 'align', 'properties'], active: 'text' } },
      }),
    );
    expect(l.groups.g1?.members).toEqual(['align', 'properties']);
    expect(l.groups.g1?.active === 'text').toBe(false);
  });
});
