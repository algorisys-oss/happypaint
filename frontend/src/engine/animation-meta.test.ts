import { describe, expect, test } from 'bun:test';
import { ANIM_META_FIELDS, animMetaOf, type AnimNodeMeta } from './animation-meta';

/**
 * The animation fields a serializer must carry. Every persistence path walks
 * the layer tree in two branches (group / layer) and writes the fields by
 * hand, which is how `.happypaint` came to drop holds, roles and `animTrack`
 * silently — a saved exposure sheet reopened as a flipbook, no error anywhere.
 * The serializers now spread `animMetaOf`, so these tests stand in for all of
 * them without needing a GL context.
 *
 * Run with `bun run test` (from `frontend/`).
 */

describe('animMetaOf', () => {
  test('carries every animation field a node has', () => {
    const node: AnimNodeMeta = { holdFrames: 4, animTrack: true, animStart: 7, animRole: 'background' };
    expect(animMetaOf(node)).toEqual(node);
  });

  test('adds nothing to a document that never used animation', () => {
    // Spread into a serializer's output, this must not invent keys — an empty
    // object keeps non-animated files byte-identical to before.
    expect(animMetaOf({})).toEqual({});
    expect(Object.keys(animMetaOf({}))).toHaveLength(0);
  });

  test('a zero is kept — column 0 is a pin, not an absent field', () => {
    // The trap in every hand-written copy: `if (n.animStart)` drops a sheet
    // pinned to the first column, so it silently becomes packed instead.
    expect(animMetaOf({ animStart: 0 })).toEqual({ animStart: 0 });
    expect(animMetaOf({ animTrack: false })).toEqual({ animTrack: false });
  });

  test('the copy is fresh — a serializer can’t write back into the document', () => {
    const node: AnimNodeMeta = { holdFrames: 2 };
    const copy = animMetaOf(node);
    copy.holdFrames = 99;
    expect(node.holdFrames).toBe(2);
  });

  /**
   * The list and the function are the two halves of "add a field once". If a
   * field joins one and not the other, this fails — which is the whole point,
   * since the real bug was a field that existed everywhere except a writer.
   */
  test('the declared field list is exactly what gets copied', () => {
    const all: Record<string, unknown> = {
      holdFrames: 3,
      animTrack: true,
      animStart: 1,
      animRole: 'foreground',
      animMotion: { x: [{ t: 0, v: 1 }] },
    };
    expect(Object.keys(animMetaOf(all as AnimNodeMeta)).sort()).toEqual([...ANIM_META_FIELDS].sort());
  });

  test('unrelated layer fields are not dragged along', () => {
    const copied = animMetaOf({ holdFrames: 1, name: 'line', opacity: 0.5 } as AnimNodeMeta);
    expect(copied).toEqual({ holdFrames: 1 });
  });
});
