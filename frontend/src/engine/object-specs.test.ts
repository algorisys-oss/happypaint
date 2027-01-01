import { describe, expect, test } from 'bun:test';
import { reframeMotion } from './anim/motion';
import { affinePathSpec, type PathSpec } from './stroke/bezier-path';
import type { TextSpec } from './text/text-renderer';
import {
  clearObjectSpecs,
  cloneObjectSpecs,
  clonePathSpec,
  cloneTextSpec,
  hasObjectSpecs,
  OBJECT_SPEC_FIELDS,
  objectSpecsOf,
  setObjectSpecs,
  scaleObjectSpecs,
  translateObjectSpecs,
  type ObjectSpecs,
} from './object-specs';

/**
 * The object specs a layer carrier must not drop. Every op that copies, merges
 * or reframes a layer writes these by hand, which is how `paths` came to be
 * missing from `duplicateLayer`, `mergeDown`, `resizeCanvas`, `scaleImage` and
 * the recording file for the whole life of the Pen tool — all of which handled
 * `texts`. The callers now go through this module, so these tests stand in for
 * all of them without needing a GL context.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const DOC = { width: 200, height: 100 };

const text = (over: Partial<TextSpec> = {}): TextSpec => ({
  text: 'hi',
  fontFamily: 'system-ui, sans-serif',
  fontSizePx: 32,
  color: '#000000',
  align: 'left',
  lineHeight: 1.2,
  bold: false,
  italic: false,
  letterSpacing: 0,
  x: 10,
  y: 20,
  rotation: 0,
  ...over,
});

const path = (over: Partial<PathSpec> = {}): PathSpec => ({
  subpaths: [
    {
      closed: false,
      anchors: [
        { x: 10, y: 20, kind: 'corner', outX: 5, outY: 6 },
        { x: 30, y: 40, kind: 'smooth', inX: -5, inY: -6 },
      ],
    },
  ],
  ...over,
});

describe('objectSpecsOf', () => {
  test('carries every object-spec field a node has', () => {
    const node: ObjectSpecs = { texts: [text()], paths: [path()] };
    expect(objectSpecsOf(node)).toEqual(node);
  });

  test('adds nothing to a document with no object layers', () => {
    // Spread into a serializer's output, this must not invent keys — an empty
    // object keeps paint-only files byte-identical to before.
    expect(objectSpecsOf({})).toEqual({});
    expect(Object.keys(objectSpecsOf({}))).toHaveLength(0);
  });

  test('an empty array is kept — "no objects left" is not "never had any"', () => {
    // A path layer whose last path was deleted still reads as `paths: []`, and
    // a writer that drops it turns the layer back into a paint layer on reload.
    expect(objectSpecsOf({ paths: [] })).toEqual({ paths: [] });
    expect(objectSpecsOf({ texts: [] })).toEqual({ texts: [] });
  });

  /**
   * The list and the functions are the two halves of "add a kind once". If a
   * field joins one and not the other this fails — which is the whole point,
   * since the real bug was a field that existed everywhere except the writers.
   */
  test('the declared field list is exactly what gets copied', () => {
    const all: ObjectSpecs = { texts: [text()], paths: [path()], vectorTree: [{ kind: 'group', group: { id: 'g', name: 'G' }, children: [{ kind: 'shape', id: 'a' }] }] };
    expect(Object.keys(objectSpecsOf(all)).sort()).toEqual([...OBJECT_SPEC_FIELDS].sort());
    expect(Object.keys(cloneObjectSpecs(all)).sort()).toEqual([...OBJECT_SPEC_FIELDS].sort());
  });

  test('unrelated layer fields are not dragged along', () => {
    expect(objectSpecsOf({ texts: [], name: 'ink', opacity: 0.5 } as ObjectSpecs)).toEqual({ texts: [] });
  });
});

describe('cloneObjectSpecs', () => {
  test('the copy is deep — a caller cannot write back into the document', () => {
    const node: ObjectSpecs = { texts: [text({ runs: [{ text: 'hi', fontSizePx: 12 }] })], paths: [path()] };
    const copy = cloneObjectSpecs(node);

    copy.texts![0].x = 999;
    copy.texts![0].runs![0].fontSizePx = 999;
    copy.paths![0].subpaths[0].anchors[0].x = 999;
    copy.paths![0].subpaths[0].closed = true;

    expect(node.texts![0].x).toBe(10);
    expect(node.texts![0].runs![0].fontSizePx).toBe(12);
    expect(node.paths![0].subpaths[0].anchors[0].x).toBe(10);
    expect(node.paths![0].subpaths[0].closed).toBe(false);
  });

  test('the arrays themselves are fresh, not the same references', () => {
    const node: ObjectSpecs = { texts: [text()], paths: [path()] };
    const copy = cloneObjectSpecs(node);
    expect(copy.texts).not.toBe(node.texts);
    expect(copy.paths).not.toBe(node.paths);
    expect(copy.paths![0].subpaths).not.toBe(node.paths![0].subpaths);
    expect(copy.paths![0].subpaths[0].anchors).not.toBe(node.paths![0].subpaths[0].anchors);
  });

  test('objectSpecsOf shares by reference — the documented difference', () => {
    // Cheap and correct for a writer that JSON-encodes immediately; the reason
    // duplicate/undo snapshots must use cloneObjectSpecs instead.
    const node: ObjectSpecs = { paths: [path()] };
    expect(objectSpecsOf(node).paths).toBe(node.paths);
  });

  test('a path stroke/fill colour tuple is copied, not shared', () => {
    const node: ObjectSpecs = {
      paths: [path({ stroke: { brushId: 'ink', size: 8, color: [1, 0, 0], opacity: 1 } })],
    };
    const copy = cloneObjectSpecs(node);
    copy.paths![0].stroke!.color[0] = 0;
    expect(node.paths![0].stroke!.color[0]).toBe(1);
  });

  test('a spec with no stroke or fill gains neither key', () => {
    const copied = clonePathSpec(path());
    expect('stroke' in copied).toBe(false);
    expect('fill' in copied).toBe(false);
  });

  test('a text with no runs gains no runs key', () => {
    expect('runs' in cloneTextSpec(text())).toBe(false);
  });
});

describe('hasObjectSpecs', () => {
  test('text needs a spec; a paths list, even empty, is a vector layer (v0.219.0)', () => {
    expect(hasObjectSpecs({})).toBe(false);
    expect(hasObjectSpecs({ texts: [] })).toBe(false);
    expect(hasObjectSpecs({ paths: [] })).toBe(true);
    expect(hasObjectSpecs({ texts: [text()] })).toBe(true);
    expect(hasObjectSpecs({ paths: [path()] })).toBe(true);
  });
});

describe('clear / restore', () => {
  test('clearing drops every kind, not just the one the caller remembered', () => {
    const node: ObjectSpecs = { texts: [text()], paths: [path()] };
    clearObjectSpecs(node);
    expect(node.texts).toBeUndefined();
    expect(node.paths).toBeUndefined();
  });

  test('restore puts back exactly the snapshot, leaving no leftovers', () => {
    // The merge-down undo: the survivor was a path layer, got merged into and
    // rasterized, and must come back a path layer with no stray texts.
    const snap: ObjectSpecs = cloneObjectSpecs({ paths: [path()] });
    const node: ObjectSpecs = { texts: [text()], paths: undefined };
    setObjectSpecs(node, snap);
    expect(node.paths).toEqual(snap.paths!);
    expect(node.texts).toBeUndefined();
  });
});

describe('translateObjectSpecs', () => {
  test('moves text anchors and path anchors by the same offset', () => {
    const out = translateObjectSpecs({ texts: [text()], paths: [path()] }, 100, -5, DOC);
    expect(out.texts![0].x).toBe(110);
    expect(out.texts![0].y).toBe(15);
    expect(out.paths![0].subpaths[0].anchors[0].x).toBe(110);
    expect(out.paths![0].subpaths[0].anchors[0].y).toBe(15);
  });

  /**
   * The trap: handles are stored relative to their anchor. Translating them
   * too would double the offset and bend every curve, and it looks correct in
   * a single-anchor smoke test.
   */
  test('path handles are anchor-relative and must NOT move', () => {
    const out = translateObjectSpecs({ paths: [path()] }, 100, -5, DOC);
    const a = out.paths![0].subpaths[0].anchors[0];
    expect(a.outX).toBe(5);
    expect(a.outY).toBe(6);
  });

  test('a zero offset is still a copy, not the same object', () => {
    const specs: ObjectSpecs = { paths: [path()] };
    const out = translateObjectSpecs(specs, 0, 0, DOC);
    expect(out.paths![0]).not.toBe(specs.paths![0]);
    expect(out.paths![0]).toEqual(specs.paths![0]);
  });
});

describe('scaleObjectSpecs', () => {
  test('scales path anchors per axis', () => {
    const out = scaleObjectSpecs({ paths: [path()] }, 2, 3, DOC);
    const a = out.paths![0].subpaths[0].anchors[0];
    expect(a.x).toBe(20);
    expect(a.y).toBe(60);
  });

  /** Handles are offsets, so unlike a translation they DO scale. */
  test('path handles scale per axis', () => {
    const out = scaleObjectSpecs({ paths: [path()] }, 2, 3, DOC);
    const [a, b] = out.paths![0].subpaths[0].anchors;
    expect(a.outX).toBe(10);
    expect(a.outY).toBe(18);
    expect(b.inX).toBe(-10);
    expect(b.inY).toBe(-18);
  });

  test('an absent handle stays absent (never becomes NaN or 0)', () => {
    const out = scaleObjectSpecs({ paths: [path()] }, 2, 3, DOC);
    const a = out.paths![0].subpaths[0].anchors[0];
    expect(a.inX).toBeUndefined();
    expect(a.inY).toBeUndefined();
  });

  test('stroke width follows fontSizePx and takes sy', () => {
    const out = scaleObjectSpecs(
      { paths: [path({ stroke: { brushId: 'ink', size: 10, color: [0, 0, 0], opacity: 1 } })] },
      2,
      3,
      DOC,
    );
    expect(out.paths![0].stroke!.size).toBe(30);
  });

  test('text scales exactly as scaleImage always scaled it', () => {
    const out = scaleObjectSpecs(
      {
        texts: [
          text({
            runs: [{ text: 'hi', fontSizePx: 10 }],
            letterSpacing: 4,
            outlineWidth: 2,
            boxWidth: 100,
          }),
        ],
      },
      2,
      3,
      DOC,
    );
    const t = out.texts![0];
    expect(t.x).toBe(20);
    expect(t.y).toBe(60);
    expect(t.fontSizePx).toBe(96);
    expect(t.letterSpacing).toBe(8);
    expect(t.outlineWidth).toBe(6);
    expect(t.boxWidth).toBe(200);
    expect(t.runs![0].fontSizePx).toBe(30);
  });

  test('optional text metrics stay absent rather than becoming NaN', () => {
    const t = scaleObjectSpecs({ texts: [text()] }, 2, 3, DOC).texts![0];
    expect(t.outlineWidth).toBeUndefined();
    expect(t.boxWidth).toBeUndefined();
    expect(t.runs).toBeUndefined();
  });

  test('the source is untouched — scaling reads, it does not mutate', () => {
    const specs: ObjectSpecs = { texts: [text()], paths: [path()] };
    scaleObjectSpecs(specs, 2, 3, DOC);
    expect(specs.texts![0].x).toBe(10);
    expect(specs.paths![0].subpaths[0].anchors[0].x).toBe(10);
  });
});

describe('shape id survives clones and transforms', () => {
  test('clone, translate, scale and affine keep PathSpec.id', () => {
    const p = { ...path(), id: 'keep-me' };
    expect(clonePathSpec(p).id).toBe('keep-me');
    expect(translateObjectSpecs({ paths: [p] }, 5, 5).paths![0].id).toBe('keep-me');
    expect(scaleObjectSpecs({ paths: [p] }, 2, 2).paths![0].id).toBe('keep-me');
    expect(affinePathSpec(clonePathSpec(p), { a: 1, b: 0, c: 0, d: 1, e: 3, f: 4 }).id).toBe('keep-me');
  });
});

describe('clonePathSpec keeps the fill rule', () => {
  test('a non-zero shape stays non-zero through a clone (duplicate, resize)', () => {
    const p = { ...path(), fillRule: 'nonzero' as const };
    expect(clonePathSpec(p).fillRule).toBe('nonzero');
    expect(cloneObjectSpecs({ paths: [p] }).paths![0].fillRule).toBe('nonzero');
  });
});

describe('clonePathSpec keeps hide / lock', () => {
  test('a hidden, locked shape stays so through a clone and a transform', () => {
    const p = { ...path(), hidden: true, locked: true };
    expect(clonePathSpec(p)).toMatchObject({ hidden: true, locked: true });
    expect(affinePathSpec(p, { a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 })).toMatchObject({ hidden: true, locked: true });
  });
});

describe('a copy is the whole shape', () => {
  // Until v0.276.0 the copy listed its fields, and the ones added later were
  // lost by Duplicate layer, Canvas size and Image size.
  const full: PathSpec = {
    ...path({ stroke: { kind: 'plain', brushId: 'ink', size: 8, color: [1, 0, 0], opacity: 1, dash: [4, 2] } }),
    id: 's1',
    fillRule: 'nonzero',
    opacity: 0.5,
    blend: 'multiply',
    hidden: true,
    locked: true,
    labelFor: 'line',
    glue: [{ sub: 0, seg: 0, t: 0.5 }],
    appearance: [{ id: 'a', kind: 'stroke', stroke: { kind: 'plain', brushId: 'ink', size: 4, color: [0, 0, 1], opacity: 1 } }] as unknown as PathSpec['appearance'],
    effects: [{ id: 'e', kind: 'shadow', dx: 3, dy: 4, blur: 2, color: [0, 0, 0], opacity: 0.5 }] as unknown as PathSpec['effects'],
    connector: { route: 'straight', from: { id: 'x', sub: 0, seg: 0, t: 0 } },
    blendStep: { group: 'g', index: 1 } as unknown as PathSpec['blendStep'],
    motion: { x: [{ t: 0, v: 10 }], pivot: [5, 6], route: { anchors: [{ x: 1, y: 2, kind: 'corner' }, { x: 3, y: 4, kind: 'corner', inX: 1, inY: 1 }] } } as unknown as PathSpec['motion'],
  };

  test('duplicated: equal, and sharing nothing', () => {
    const copy = cloneObjectSpecs({ paths: [full] }).paths![0];
    expect(copy).toEqual(full);
    expect(copy.effects).not.toBe(full.effects);
    expect(copy.motion!.x).not.toBe(full.motion!.x);
  });

  test('canvas size: nothing is dropped, and the motion goes along', () => {
    const out = translateObjectSpecs({ paths: [full] }, 100, -5, DOC).paths![0];
    expect(Object.keys(out).sort()).toEqual(Object.keys(full).sort());
    expect([out.opacity, out.blend, out.motion!.pivot, out.motion!.x![0].v]).toEqual([0.5, 'multiply', [105, 1], 10]);
    expect(out.motion!.route!.anchors[1]).toMatchObject({ x: 103, y: -1, inX: 1, inY: 1 });
  });

  test('image size: lengths, moves and groups scale', () => {
    const out = scaleObjectSpecs({
      paths: [full],
      vectorTree: [{ kind: 'group', group: { id: 'g', name: 'G', motion: { rot: [{ t: 0, v: 9 }], pivot: [10, 10] } }, children: [{ kind: 'shape', id: 's1' }] }],
    }, 2, 2, DOC);
    const p = out.paths![0];
    expect([p.stroke!.size, p.stroke!.dash, p.motion!.pivot, p.motion!.x![0].v]).toEqual([16, [8, 4], [10, 12], 20]);
    expect((out.vectorTree![0] as { group: { motion: unknown } }).group.motion).toEqual({ rot: [{ t: 0, v: 9 }], pivot: [20, 20] });
  });

  test('a motion without a pivot goes on turning about the same point', () => {
    const m = { rot: [{ t: 0, v: 90, ease: 'linear' as const }] };
    expect(reframeMotion(m, 1, 1, 10, 20, { width: 100, height: 60 })!.pivot).toEqual([60, 50]);
    expect(reframeMotion(m, 2, 2, 0, 0, { width: 100, height: 60 })!.pivot).toBeUndefined();
  });
});
