import { describe, expect, test } from 'bun:test';
import { PAINT_ONLY_TOOLS, toolForDock } from './tool-dock';

describe('toolForDock (vector toolbar, v0.259.0)', () => {
  test('a paint-only tool becomes Select Shape on the first visit to a vector layer', () => {
    expect(toolForDock('vector', 'brush', null)).toBe('vselect');
    expect(toolForDock('vector', 'liquify', null)).toBe('vselect');
  });
  test('a paint-only tool becomes the vector layer\'s last tool', () => {
    expect(toolForDock('vector', 'brush', 'pen')).toBe('pen');
    expect(toolForDock('vector', 'fill', 'shape')).toBe('shape');
  });
  test('a tool that works on both kinds always stays', () => {
    expect(toolForDock('vector', 'move', 'pen')).toBeNull();
    expect(toolForDock('vector', 'shape', 'pen')).toBeNull();
    expect(toolForDock('paint', 'shape', 'brush', null)).toBeNull();
    expect(toolForDock('paint', 'text', 'brush', 'vselect')).toBeNull();
  });
  test('a paint layer gets its tool back only after a swap the dock made and you kept', () => {
    expect(toolForDock('paint', 'vselect', 'brush', 'vselect')).toBe('brush');
    expect(toolForDock('paint', 'pen', 'brush', 'pen')).toBe('brush');
    expect(toolForDock('paint', 'pen', 'brush', 'vselect')).toBeNull();
    expect(toolForDock('paint', 'brush', 'brush', 'brush')).toBeNull();
  });
  test('a remembered paint-only tool is never restored on a vector layer', () => {
    expect(toolForDock('vector', 'eraser', 'smudge')).toBe('vselect');
  });
  test('the paint-only set holds exactly the pixel tools', () => {
    expect([...PAINT_ONLY_TOOLS].sort()).toEqual(['brush', 'eraser', 'fill', 'gradient', 'liquify', 'mixer', 'smudge']);
  });
});
