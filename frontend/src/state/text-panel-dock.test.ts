import { beforeEach, describe, expect, test } from 'bun:test';
import { joinFloatGroup, parseLayout, resetPanelLayout, setPanelFloat, setPlacement } from './dock-store';
import { setTextPanelOpen, setTool, textPanelPinned, toggleTextPanel, toolState } from './tool-store';

/**
 * Artist feedback round 36 #1: the Text panel docks, and once docked it stays
 * shown under every tool (Photoshop's Character panel). A floating Text panel
 * keeps its old contract — it belongs to the Text tool, and every tool switch
 * closes it (test-text-panel-restore relies on that for programmatic paths).
 */

beforeEach(() => {
  resetPanelLayout();
  setTool('text');
  setTextPanelOpen(true);
});

describe('Text panel across tool switches', () => {
  test('floating (home): switching tools closes it', () => {
    expect(textPanelPinned()).toBe(false);
    setTool('brush');
    expect(toolState.textPanelOpen).toBe(false);
  });

  test('docked: it stays open under another tool, and back', () => {
    setPlacement('text', { kind: 'dock', side: 'right' });
    expect(textPanelPinned()).toBe(true);
    setTool('brush');
    expect(toolState.textPanelOpen).toBe(true);
    setTool('eraser');
    setTool('text');
    expect(toolState.textPanelOpen).toBe(true);
  });

  test('in a floating panel group: also pinned', () => {
    setPanelFloat('layers', { x: 10, y: 10 });
    joinFloatGroup('text', { panel: 'layers', rect: { x: 400, y: 60, w: 280, h: 500 } });
    setTool('brush');
    expect(toolState.textPanelOpen).toBe(true);
  });

  test('docked but closed stays closed across switches; the menu toggle reopens it', () => {
    setPlacement('text', { kind: 'dock', side: 'left' });
    setTextPanelOpen(false);
    setTool('brush');
    expect(toolState.textPanelOpen).toBe(false);
    toggleTextPanel();
    expect(toolState.textPanelOpen).toBe(true);
  });

  test('torn back out to float: the next tool switch closes it again', () => {
    setPlacement('text', { kind: 'dock', side: 'right' });
    setTool('brush');
    setPanelFloat('text', { x: 50, y: 50 });
    setTool('eraser');
    expect(toolState.textPanelOpen).toBe(false);
  });
});

describe('layout', () => {
  test('a layout saved before the Text panel was dockable opens it floating', () => {
    const l = parseLayout(JSON.stringify({ align: { kind: 'dock', side: 'left' } }));
    expect(l.text).toEqual({ kind: 'home' });
    expect(l.open.text).toBe(false);
  });
});
