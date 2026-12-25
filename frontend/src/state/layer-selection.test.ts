import { describe, expect, test } from 'bun:test';
import type { LayerMeta } from '../engine/paint-engine';
import { panelMoveIds, subjectIds, transformableIds } from './layer-selection';

/**
 * `transformableIds` decides what the Move tool is allowed to pick up. Getting
 * it wrong either drops a layer the artist selected (a transform that silently
 * leaves part of the drawing behind) or grabs one they locked on purpose.
 *
 * Run with `bun run test` (from `frontend/`).
 */

let n = 0;
function layer(name: string, extra: Partial<LayerMeta> = {}): LayerMeta {
  return {
    id: name,
    name,
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    kind: 'layer',
    clipped: false,
    locked: false,
    alphaLock: false,
    inheritAlpha: false,
    hasMask: false,
    maskActive: false,
    maskEnabled: true,
    ...extra,
  };
}
const group = (name: string, children: LayerMeta[], extra: Partial<LayerMeta> = {}): LayerMeta =>
  layer(name, { kind: 'group', children, ...extra });

const tree = (): LayerMeta[] => [
  layer('bg'),
  group('folder', [layer('inner1'), layer('inner2')]),
  layer('locked', { locked: true }),
  layer('hidden', { visible: false }),
  layer('top'),
];

describe('transformableIds', () => {
  test('an empty selection transforms nothing', () => {
    expect(transformableIds(tree(), new Set())).toEqual([]);
  });

  test('picks the selected paint layers, in engine order', () => {
    expect(transformableIds(tree(), new Set(['top', 'bg']))).toEqual(['bg', 'top']);
  });

  test('a locked layer is never picked up', () => {
    expect(transformableIds(tree(), new Set(['locked', 'bg']))).toEqual(['bg']);
  });

  test('a hidden layer is never picked up', () => {
    expect(transformableIds(tree(), new Set(['hidden', 'bg']))).toEqual(['bg']);
  });

  test('selecting a group transforms its children, not the group itself', () => {
    expect(transformableIds(tree(), new Set(['folder']))).toEqual(['inner1', 'inner2']);
  });

  test('a child of a selected group comes through only once', () => {
    expect(transformableIds(tree(), new Set(['folder', 'inner1']))).toEqual(['inner1', 'inner2']);
  });

  test('a child selected without its group comes on its own', () => {
    expect(transformableIds(tree(), new Set(['inner2']))).toEqual(['inner2']);
  });

  test('a locked child inside a selected group still drops out', () => {
    const t = [group('folder', [layer('a'), layer('b', { locked: true })])];
    expect(transformableIds(t, new Set(['folder']))).toEqual(['a']);
  });

  test('a hidden group takes none of its children (review N8: nothing visible would move)', () => {
    const t = [group('folder', [layer('a'), layer('b', { visible: false })], { visible: false })];
    expect(transformableIds(t, new Set(['folder']))).toEqual([]);
  });

  test('a visible group takes only its eligible children', () => {
    const t = [group('folder', [layer('a'), layer('b', { visible: false })])];
    expect(transformableIds(t, new Set(['folder']))).toEqual(['a']);
  });

  test('ids that no longer exist are simply absent', () => {
    expect(transformableIds(tree(), new Set(['ghost', 'top']))).toEqual(['top']);
  });

  test('selecting everything yields every eligible layer, once each', () => {
    const all = new Set(['bg', 'folder', 'inner1', 'inner2', 'locked', 'hidden', 'top']);
    expect(transformableIds(tree(), all)).toEqual(['bg', 'inner1', 'inner2', 'top']);
  });
});

/**
 * `subjectIds` is what Align acts on. Artist round 28: tapping a layer made it
 * active but not selected, so every Align button stayed disabled on a tablet.
 */
describe('subjectIds', () => {
  test('nothing multi-selected → the active layer', () => {
    expect(subjectIds(tree(), new Set(), 'top')).toEqual(['top']);
  });

  test('a multi-selection wins over the active layer', () => {
    expect(subjectIds(tree(), new Set(['bg', 'inner1']), 'top')).toEqual(['bg', 'inner1']);
  });

  test('an active group means its children', () => {
    expect(subjectIds(tree(), new Set(), 'folder')).toEqual(['inner1', 'inner2']);
  });

  test('an active layer that is locked or hidden gives nothing to move', () => {
    expect(subjectIds(tree(), new Set(), 'locked')).toEqual([]);
    expect(subjectIds(tree(), new Set(), 'hidden')).toEqual([]);
  });

  test('no active layer and no selection → nothing', () => {
    expect(subjectIds(tree(), new Set(), null)).toEqual([]);
  });
});

describe('a hidden group (review N8)', () => {
  const hiddenTree = (): LayerMeta[] => [
    group("folder", [layer("inner1"), layer("inner2")], { visible: false }),
    layer("top"),
  ];

  test('a plain tap on a hidden group moves nothing', () => {
    expect(subjectIds(hiddenTree(), new Set(), 'folder')).toEqual([]);
  });

  test('selecting a hidden group moves nothing inside it', () => {
    expect(transformableIds(hiddenTree(), new Set(['folder']))).toEqual([]);
  });

  test('a visible layer inside a hidden group stays put even when picked', () => {
    expect(transformableIds(hiddenTree(), new Set(['inner1', 'top']))).toEqual(['top']);
  });
});

describe('panelMoveIds (manga frames that follow a Move, v0.256.4)', () => {
  const frame = { outline: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], gutter: 0, border: 4 };
  const page = (): LayerMeta[] => [
    layer('bg'),
    group('p1', [layer('b1', { locked: true, panelBorder: true }), layer('a1')], { panel: frame }),
    group('p2', [layer('b2', { locked: true, panelBorder: true }), layer('a2')], { panel: frame }),
    group('folder', [group('p3', [layer('a3')], { panel: frame })]),
    group('hiddenPanel', [layer('a4')], { panel: frame, visible: false }),
  ];
  test('the active panel group moves its own frame, and its art moves with it', () => {
    expect(panelMoveIds(page(), new Set(), 'p1')).toEqual(['p1']);
    expect(transformableIds(page(), new Set(['p1']))).toEqual(['a1']);
  });
  test('its Border moves the frame alone: the locked border lifts no pixels', () => {
    expect(panelMoveIds(page(), new Set(), 'b2')).toEqual(['p2']);
    expect(transformableIds(page(), new Set(['b2']))).toEqual([]);
  });
  test('an Art layer moves only its pixels', () => {
    expect(panelMoveIds(page(), new Set(), 'a1')).toEqual([]);
  });
  test('a selected folder carries the frames of the panels in it', () => {
    expect(panelMoveIds(page(), new Set(['folder']), null)).toEqual(['p3']);
  });
  test('other panels and hidden ones stay put', () => {
    expect(panelMoveIds(page(), new Set(['p2']), 'p1')).toEqual(['p2']);
    expect(panelMoveIds(page(), new Set(['hiddenPanel']), null)).toEqual([]);
  });
});
