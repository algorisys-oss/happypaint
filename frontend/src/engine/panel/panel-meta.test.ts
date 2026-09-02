import { describe, expect, test } from 'bun:test';
import { clonePanelMeta, PANEL_META_FIELDS, panelMetaOf, type PanelNodeMeta } from './panel-meta';

/**
 * The panel fields a group serializer must carry.
 *
 * This exists before the serializers do, on purpose. P6 is the phase that pays
 * the ~30-site registration tax, and every group branch is written by hand — the
 * precise shape that lost `holdFrames`/`animRole`/`animTrack` from `.happypaint`
 * at five points, and `paths` from five carriers for the Pen tool's whole life.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const spec = () => ({ outline: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], gutter: 12, border: 4 });

describe('panelMetaOf', () => {
  test('carries every panel field a node has', () => {
    const node: PanelNodeMeta = { panel: spec() };
    expect(panelMetaOf(node)).toEqual(node);
  });

  test('adds nothing to a document with no panels', () => {
    expect(panelMetaOf({})).toEqual({});
    expect(Object.keys(panelMetaOf({}))).toHaveLength(0);
  });

  /**
   * The list and the copier are the two halves of "add a field once". If one
   * gains a field and the other does not, this fails — which is the point.
   */
  test('the declared field list is exactly what gets copied', () => {
    const all: PanelNodeMeta = { panel: spec() };
    expect(Object.keys(panelMetaOf(all)).sort()).toEqual([...PANEL_META_FIELDS].sort());
    expect(Object.keys(clonePanelMeta(all)).sort()).toEqual([...PANEL_META_FIELDS].sort());
  });

  test('unrelated group fields are not dragged along', () => {
    expect(panelMetaOf({ panel: spec(), name: 'Page 1' } as PanelNodeMeta)).toEqual({ panel: spec() });
  });
});

describe('clonePanelMeta', () => {
  test('the copy is deep — outline points are not shared', () => {
    const node: PanelNodeMeta = { panel: spec() };
    const copy = clonePanelMeta(node);
    copy.panel!.outline[0].x = 999;
    copy.panel!.gutter = 99;
    expect(node.panel!.outline[0].x).toBe(0);
    expect(node.panel!.gutter).toBe(12);
  });

  test('the arrays themselves are fresh', () => {
    const node: PanelNodeMeta = { panel: spec() };
    expect(clonePanelMeta(node).panel!.outline).not.toBe(node.panel!.outline);
  });

  test('panelMetaOf shares by reference — the documented difference', () => {
    const node: PanelNodeMeta = { panel: spec() };
    expect(panelMetaOf(node).panel).toBe(node.panel);
  });

  test('no panel, nothing to clone', () => {
    expect(clonePanelMeta({})).toEqual({});
  });
});

/**
 * The mask is derived from the outline and rebuilt on change, resize and
 * context restore — never stored. Keeping it out of the metadata is what keeps
 * group-mask persistence, history and UI out of P6's scope entirely.
 */
describe('only the recipe travels', () => {
  test('no mask, texture or framebuffer field exists to be serialized', () => {
    const keys = [...PANEL_META_FIELDS] as string[];
    for (const forbidden of ['mask', 'maskTexture', 'maskFramebuffer', 'texture', 'framebuffer']) {
      expect(keys).not.toContain(forbidden);
    }
  });
});
