import { describe, expect, test } from 'bun:test';
import type { LayerMeta } from '../engine/paint-engine';
import {
  columnCount,
  isTracksDoc,
  sheetAtColumn,
  sheetsAtColumn,
  trackOfLayer,
  tracksOf,
} from './animation-tracks';

/**
 * The exposure-sheet model (docs/animation-tracks-spec.md): layers are tracks,
 * columns are frames of time. Pure maths over layer metadata — no store, no
 * engine, no pixels — so every rule here is checkable in isolation.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const layer = (id: string, extra: Partial<LayerMeta> = {}): LayerMeta =>
  ({
    id,
    name: id,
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
  }) as LayerMeta;

const track = (id: string, children: LayerMeta[], extra: Partial<LayerMeta> = {}): LayerMeta =>
  layer(id, { kind: 'group', children, animTrack: true, ...extra });

describe('is this a tracks document?', () => {
  test('a plain flipbook is not', () => {
    expect(isTracksDoc([layer('a'), layer('b')])).toBe(false);
  });

  test('a group that is not marked as a track is not enough', () => {
    expect(isTracksDoc([layer('a', { kind: 'group', children: [layer('x')] })])).toBe(false);
  });

  test('one track group is enough', () => {
    expect(isTracksDoc([layer('bg'), track('line', [layer('l1')])])).toBe(true);
  });
});

describe('tracks and their sheets', () => {
  test('sheets pack end to end when they carry no explicit start', () => {
    const ts = tracksOf([track('line', [layer('a'), layer('b', { holdFrames: 3 }), layer('c')])]);
    expect(ts[0].sheets).toEqual([
      { id: 'a', start: 0, hold: 1 },
      { id: 'b', start: 1, hold: 3 },
      { id: 'c', start: 4, hold: 1 },
    ]);
  });

  test('an explicit start places a sheet, and later packing continues after it', () => {
    const ts = tracksOf([track('line', [layer('a'), layer('b', { animStart: 5, holdFrames: 2 }), layer('c')])]);
    expect(ts[0].sheets).toEqual([
      { id: 'a', start: 0, hold: 1 },
      { id: 'b', start: 5, hold: 2 },
      { id: 'c', start: 7, hold: 1 },
    ]);
  });

  test('a top-level layer becomes a static track that shows on every column', () => {
    const ts = tracksOf([layer('bg'), track('line', [layer('a')])]);
    expect(ts[0]).toMatchObject({ id: 'bg', kind: 'static' });
    expect(ts[1]).toMatchObject({ id: 'line', kind: 'sheets' });
  });

  test('tracks keep document order, bottom-first', () => {
    const ts = tracksOf([track('colour', [layer('c1')]), track('line', [layer('l1')])]);
    expect(ts.map((t) => t.id)).toEqual(['colour', 'line']);
  });

  test('an empty track contributes no sheets', () => {
    const ts = tracksOf([track('empty', [])]);
    expect(ts[0].sheets).toEqual([]);
  });
});

describe('columns', () => {
  test('the timeline is as long as its longest track', () => {
    const ts = tracksOf([
      track('line', [layer('a'), layer('b')]),
      track('colour', [layer('c', { holdFrames: 6 })]),
    ]);
    expect(columnCount(ts)).toBe(6);
  });

  test('a static track alone has no length of its own', () => {
    expect(columnCount(tracksOf([layer('bg')]))).toBe(0);
  });

  test('a gap at the end still counts toward the length', () => {
    const ts = tracksOf([track('line', [layer('a', { animStart: 4 })])]);
    expect(columnCount(ts)).toBe(5);
  });
});

describe('what shows at a column', () => {
  const doc = [
    layer('bg'),
    track('colour', [layer('c1', { holdFrames: 4 })]),
    track('line', [layer('l1', { holdFrames: 2 }), layer('l2', { holdFrames: 2 })]),
  ];

  test('each track contributes the sheet covering that column', () => {
    expect(sheetsAtColumn(tracksOf(doc), 0)).toEqual([
      { trackId: 'bg', sheetId: 'bg' },
      { trackId: 'colour', sheetId: 'c1' },
      { trackId: 'line', sheetId: 'l1' },
    ]);
  });

  test('a track on a longer hold keeps showing while a faster one changes', () => {
    const at2 = sheetsAtColumn(tracksOf(doc), 2);
    expect(at2.find((s) => s.trackId === 'colour')?.sheetId).toBe('c1');
    expect(at2.find((s) => s.trackId === 'line')?.sheetId).toBe('l2');
  });

  test('a gap contributes nothing for that track, and the rest still draw', () => {
    const gappy = [layer('bg'), track('line', [layer('l1'), layer('l2', { animStart: 3 })])];
    const at1 = sheetsAtColumn(tracksOf(gappy), 1);
    expect(at1.some((s) => s.trackId === 'line')).toBe(false);
    expect(at1).toEqual([{ trackId: 'bg', sheetId: 'bg' }]);
  });

  test('a static track shows on every column, including past the end', () => {
    expect(sheetsAtColumn(tracksOf(doc), 99)).toContainEqual({ trackId: 'bg', sheetId: 'bg' });
  });

  test('sheetAtColumn covers its whole hold and not one column more', () => {
    const t = tracksOf([track('line', [layer('a', { holdFrames: 3 })])])[0];
    expect(sheetAtColumn(t, 2)?.id).toBe('a');
    expect(sheetAtColumn(t, 3)).toBeNull();
  });
});

describe('finding a layer’s track', () => {
  const doc = [layer('bg'), track('line', [layer('l1'), layer('l2')])];

  test('a sheet resolves to the track holding it', () => {
    expect(trackOfLayer(doc, 'l2')?.id).toBe('line');
  });

  test('the track group itself resolves to itself', () => {
    expect(trackOfLayer(doc, 'line')?.id).toBe('line');
  });

  test('a static track resolves to itself', () => {
    expect(trackOfLayer(doc, 'bg')?.id).toBe('bg');
  });

  test('an unknown id resolves to nothing', () => {
    expect(trackOfLayer(doc, 'nope')).toBeNull();
  });
});

describe('odd data from a file', () => {
  /**
   * `animStart` rides in .happypaint now, so the model can be handed starts the
   * UI would never produce — hand-edited, or written by a future version. None
   * of it may throw or silently swallow a drawing; the timeline just reads the
   * way the data says.
   */
  test('a negative start is pulled back to the first column', () => {
    const ts = tracksOf([track('line', [layer('a', { animStart: -5 })])]);
    expect(ts[0].sheets[0].start).toBe(0);
  });

  test('starts out of order still resolve a sheet at every column they cover', () => {
    const t = tracksOf([track('line', [layer('a', { animStart: 4 }), layer('b', { animStart: 1 })])])[0];
    expect(sheetAtColumn(t, 4)?.id).toBe('a');
    expect(sheetAtColumn(t, 1)?.id).toBe('b');
    expect(columnCount([t])).toBe(5);
  });

  test('overlapping sheets resolve to the first one, and nothing is lost', () => {
    const t = tracksOf([
      track('line', [layer('a', { animStart: 0, holdFrames: 4 }), layer('b', { animStart: 2 })]),
    ])[0];
    expect(t.sheets).toHaveLength(2);
    expect(sheetAtColumn(t, 2)?.id).toBe('a'); // first match wins, deterministically
  });

  test('a fractional start is rounded rather than smearing a sheet across columns', () => {
    const t = tracksOf([track('line', [layer('a', { animStart: 2.6 })])])[0];
    expect(t.sheets[0].start).toBe(3);
  });

  test('a hold of zero or less still occupies its own column', () => {
    const t = tracksOf([track('line', [layer('a', { holdFrames: 0 }), layer('b')])])[0];
    expect(t.sheets.map((s) => [s.start, s.hold])).toEqual([
      [0, 1],
      [1, 1],
    ]);
  });
});

describe('a flipbook document read as tracks', () => {
  /**
   * The compatibility promise: with no track groups, every top-level layer is
   * its own single-sheet track packed end to end — the same timeline the
   * flipbook path produces, which is why tracks can be additive.
   */
  test('reads as one sheet per layer, in order, same length as the flipbook', () => {
    const doc = [layer('a'), layer('b', { holdFrames: 2 }), layer('c')];
    const ts = tracksOf(doc, { flipbook: true });
    expect(ts.map((t) => t.sheets[0])).toEqual([
      { id: 'a', start: 0, hold: 1 },
      { id: 'b', start: 1, hold: 2 },
      { id: 'c', start: 3, hold: 1 },
    ]);
    expect(columnCount(ts)).toBe(4);
  });
});
