import { describe, expect, test } from 'bun:test';
import { buildAllCommands, searchCommands } from './command-items';
import { toolState } from '../../state/tool-store';

describe('command palette dictionary and search', () => {
  const dummyCtx = {
    goGallery: () => {},
    saveDocument: () => {},
    saveDocumentAs: () => {},
    saveBook: null,
    openCloud: null,
    openExport: () => {},
    openCamera: null,
    openReplays: () => {},
    openManual: () => {},
  };

  const allItems = buildAllCommands(dummyCtx);

  test('all items dictionary is populated with tools, actions, and adjustments', () => {
    expect(allItems.length).toBeGreaterThan(50);
    const categories = new Set(allItems.map((i) => i.category));
    expect(categories.has('TOOLS')).toBe(true);
    expect(categories.has('ACTIONS')).toBe(true);
    expect(categories.has('FILE')).toBe(true);
    expect(categories.has('LAYERS')).toBe(true);
    expect(categories.has('VIEW')).toBe(true);
    expect(categories.has('ADJUSTMENTS')).toBe(true);
  });

  test('every primary tool exists in the palette catalogue', () => {
    const toolIds = allItems.filter((i) => i.category === 'TOOLS').map((i) => i.id);
    expect(toolIds).toContain('tool:brush');
    expect(toolIds).toContain('tool:eraser');
    expect(toolIds).toContain('tool:fill');
    expect(toolIds).toContain('tool:eyedropper');
    expect(toolIds).toContain('tool:move');
    expect(toolIds).toContain('tool:pan');
    expect(toolIds).toContain('tool:smudge');
    expect(toolIds).toContain('tool:mixer');
    expect(toolIds).toContain('tool:text');
    expect(toolIds).toContain('tool:pen');
    expect(toolIds).toContain('tool:shape');
    expect(toolIds).toContain('tool:panel');
    expect(toolIds).toContain('tool:select-rect');
    expect(toolIds).toContain('tool:select-lasso');
    expect(toolIds).toContain('tool:select-wand');
  });

  test('running a tool item switches the active tool in toolState', () => {
    const eraserItem = allItems.find((i) => i.id === 'tool:eraser');
    expect(eraserItem).toBeDefined();
    eraserItem!.run();
    expect(toolState.tool).toBe('eraser');

    const brushItem = allItems.find((i) => i.id === 'tool:brush');
    expect(brushItem).toBeDefined();
    brushItem!.run();
    expect(toolState.tool).toBe('brush');
  });

  test('search: empty query returns all items', () => {
    const res = searchCommands(allItems, '');
    expect(res.length).toBe(allItems.length);
  });

  test('search: exact tool name ranks at the very top', () => {
    const res = searchCommands(allItems, 'Eraser');
    expect(res.length).toBeGreaterThan(0);
    expect(res[0].id).toBe('tool:eraser');
  });

  test('search: prefix matches accurately', () => {
    const res = searchCommands(allItems, 'lasso');
    expect(res.length).toBeGreaterThan(0);
    expect(res.some((i) => i.title.toLowerCase().includes('lasso'))).toBe(true);
  });

  test('search: keyword matching works (e.g. bucket -> Fill)', () => {
    const res = searchCommands(allItems, 'bucket');
    expect(res.length).toBeGreaterThan(0);
    expect(res[0].id).toBe('tool:fill');
  });

  test('search: adjustment filter search', () => {
    const res = searchCommands(allItems, 'gaussian blur');
    expect(res.length).toBeGreaterThan(0);
    expect(res[0].title.toLowerCase()).toContain('gaussian blur');
    expect(res[0].category).toBe('ADJUSTMENTS');
  });

  test('search: shortcut query matches (e.g. ctrl+z -> Undo)', () => {
    const res = searchCommands(allItems, 'ctrl+z');
    expect(res.length).toBeGreaterThan(0);
    expect(res[0].id).toBe('action:undo');
  });

  test('search: unknown term returns empty list', () => {
    const res = searchCommands(allItems, 'xyznonexistentquery999');
    expect(res.length).toBe(0);
  });
});

describe('palette shortcuts follow the bindings (review N7)', () => {
  const ctx = {
    goGallery: () => {}, saveDocument: () => {}, saveDocumentAs: () => {}, saveBook: null,
    openCloud: null, openExport: () => {}, openCamera: null, openReplays: () => {}, openManual: () => {},
  };

  test('a rebound tool shows its new key, and its old letter is no exact match', async () => {
    const { setKeybinding, resetKeybinding } = await import('../../state/settings-store');
    setKeybinding('tool-brush', 'n');
    try {
      const items = buildAllCommands(ctx);
      const brush = items.find((i) => i.category === 'TOOLS' && i.title === 'Brush Tool');
      expect(brush?.shortcut).toBe('N');
      const top = searchCommands(items, 'b')[0];
      expect(top?.shortcut?.toLowerCase()).not.toBe('b');
    } finally {
      resetKeybinding('tool-brush');
    }
  });
});
