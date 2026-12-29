import { describe, expect, test } from 'bun:test';
import { panelAt, panelOf, panelStrokeTarget, type PanelTargetNode } from './panel-target';

const rect = (x: number, y: number, w: number, h: number) => [
  { x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h },
];
const layer = (id: string, extra: Partial<PanelTargetNode> = {}): PanelTargetNode => ({ id, kind: 'layer', visible: true, locked: false, ...extra });
const panel = (id: string, x: number, children: PanelTargetNode[], extra: Partial<PanelTargetNode> = {}): PanelTargetNode => ({
  id, kind: 'group', visible: true, locked: false, panel: { outline: rect(x, 0, 100, 100), gutter: 10 }, children, ...extra,
});

// Two panels side by side (x 0-100 and 200-300), a page layer on top.
const page = (): PanelTargetNode[] => [
  layer('paper'),
  panel('p1', 0, [layer('a1'), layer('ink1'), layer('b1', { locked: true, panelBorder: true })]),
  panel('p2', 200, [layer('a2'), layer('ink2'), layer('b2', { locked: true, panelBorder: true })]),
  layer('speed'),
];
const none = new Map<string, string>();

describe('panel stroke target', () => {
  test('a stroke in another panel goes to its top paint layer', () => {
    expect(panelStrokeTarget(page(), 'ink1', { x: 250, y: 50 }, none)).toBe('ink2');
  });

  test('the layer last drawn on in that panel wins over the top one', () => {
    expect(panelStrokeTarget(page(), 'ink1', { x: 250, y: 50 }, new Map([['p2', 'a2']]))).toBe('a2');
  });

  test('a remembered layer that is gone or locked is skipped', () => {
    expect(panelStrokeTarget(page(), 'ink1', { x: 250, y: 50 }, new Map([['p2', 'gone']]))).toBe('ink2');
    const layers = page();
    layers[2].children![0].locked = true;
    expect(panelStrokeTarget(layers, 'ink1', { x: 250, y: 50 }, new Map([['p2', 'a2']]))).toBe('ink2');
  });

  test('the same panel keeps the picked layer', () => {
    expect(panelStrokeTarget(page(), 'a1', { x: 50, y: 50 }, new Map([['p1', 'ink1']]))).toBeNull();
  });

  test('the locked border in the panel under the pen hands over to its art', () => {
    expect(panelStrokeTarget(page(), 'b1', { x: 50, y: 50 }, none)).toBe('ink1');
  });

  test('a gutter or margin stroke keeps the picked layer', () => {
    expect(panelStrokeTarget(page(), 'ink1', { x: 150, y: 50 }, none)).toBeNull();
    // Inside the frame but in its half of the gutter (inset 5 px).
    expect(panelStrokeTarget(page(), 'ink1', { x: 202, y: 50 }, none)).toBeNull();
    expect(panelStrokeTarget(page(), 'ink1', { x: 210, y: 50 }, none)).toBe('ink2');
  });

  test('a page layer outside every panel is never switched away from', () => {
    expect(panelStrokeTarget(page(), 'speed', { x: 250, y: 50 }, none)).toBeNull();
    expect(panelStrokeTarget(page(), 'paper', { x: 50, y: 50 }, none)).toBeNull();
  });

  test('a picked panel group counts as being in that panel', () => {
    expect(panelStrokeTarget(page(), 'p1', { x: 250, y: 50 }, none)).toBe('ink2');
    expect(panelStrokeTarget(page(), 'p1', { x: 50, y: 50 }, none)).toBe('ink1');
  });

  test('hidden or locked panels, and panels with nothing to draw on, are left alone', () => {
    const hidden = page();
    hidden[2].visible = false;
    expect(panelStrokeTarget(hidden, 'ink1', { x: 250, y: 50 }, none)).toBeNull();
    const locked = page();
    locked[2].locked = true;
    expect(panelStrokeTarget(locked, 'ink1', { x: 250, y: 50 }, none)).toBeNull();
    const bare = page();
    bare[2].children = [layer('t', { texts: [{}] }), layer('v', { paths: [] }), layer('b2', { locked: true, panelBorder: true })];
    expect(panelStrokeTarget(bare, 'ink1', { x: 250, y: 50 }, none)).toBeNull();
  });

  test('layers in a sub-group of a panel count; a hidden sub-group does not', () => {
    const layers = page();
    layers[2].children = [layer('a2'), { id: 'g', kind: 'group', visible: true, locked: false, children: [layer('deep')] }];
    expect(panelStrokeTarget(layers, 'ink1', { x: 250, y: 50 }, none)).toBe('deep');
    layers[2].children[1].visible = false;
    expect(panelStrokeTarget(layers, 'ink1', { x: 250, y: 50 }, none)).toBe('a2');
  });

  test('panelAt picks the topmost of overlapping panels; panelOf finds the holder', () => {
    const layers = [panel('under', 0, [layer('u')]), panel('over', 50, [layer('o')])];
    expect(panelAt(layers, { x: 75, y: 50 })?.id).toBe('over');
    expect(panelAt(layers, { x: 20, y: 50 })?.id).toBe('under');
    expect(panelOf(layers, 'o')?.id).toBe('over');
    expect(panelOf(page(), 'speed')).toBeNull();
  });
});
