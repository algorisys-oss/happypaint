import { describe, expect, test } from 'bun:test';
import { BRUSH_PRESETS, getPreset, type BrushSettings } from '../brush/brush-presets';
import type { PathSpec } from './bezier-path';
import { customAssetIds, freezeStroke, snapshotBrush, strokeBrush, type BrushResolver } from './path-brush';

const spec = (stroke: PathSpec['stroke']): PathSpec => ({ subpaths: [], stroke }) as unknown as PathSpec;
const library: BrushSettings & { id: string; name: string } = {
  ...getPreset('ink'),
  id: 'lib-1',
  name: 'My inker',
  tipId: 'custom:lib-1',
  hardness: 0.37,
  grain: { id: 'grain-mine', scale: 50, strength: 0.6 },
};
/** The app's resolver: library brushes, then built-in presets; null when unknown. */
const resolve: BrushResolver = (id) => (id === library.id ? library : (BRUSH_PRESETS.find((p) => p.id === id) ?? null));

describe('a path keeps the brush it was drawn with', () => {
  test('it draws with its own copy, whatever its id resolves to now', () => {
    const own = { ...snapshotBrush(library), hardness: 0.11 };
    const s = { brushId: 'ink', size: 4, color: [0, 0, 0] as [number, number, number], opacity: 1, brush: own };
    expect(strokeBrush(s, resolve, BRUSH_PRESETS[0]).hardness).toBe(0.11);
  });

  test('without a copy it resolves its id — a library brush is found, not replaced by the first preset', () => {
    const s = { brushId: 'lib-1', size: 4, color: [0, 0, 0] as [number, number, number], opacity: 1 };
    expect(strokeBrush(s, resolve, BRUSH_PRESETS[0]).hardness).toBe(0.37);
  });

  test('the copy has no library identity and shares nothing with the brush', () => {
    const copy = snapshotBrush(library) as BrushSettings & { id?: string };
    expect(copy.id).toBeUndefined();
    expect(copy.grain).toEqual(library.grain);
    copy.grain!.strength = 0;
    expect(library.grain!.strength).toBe(0.6);
  });
});

describe('paths saved before are frozen when opened', () => {
  const stroke = (brushId: string) => ({ brushId, size: 4, color: [0, 0, 0] as [number, number, number], opacity: 1 });

  test('to their library brush, with its edits', () => {
    const frozen = freezeStroke(spec(stroke('lib-1')), resolve)!;
    expect(frozen.stroke!.brush!.hardness).toBe(0.37);
    expect(frozen.stroke!.brush!.tipId).toBe('custom:lib-1');
  });

  test('to a built-in preset as it is today', () => {
    expect(freezeStroke(spec(stroke('ink')), resolve)!.stroke!.brush!.hardness).toBe(getPreset('ink').hardness);
  });

  test('an id that resolves to nothing here is left alone, not frozen to a fallback', () => {
    expect(freezeStroke(spec(stroke('deleted-brush')), resolve)).toBeNull();
  });

  test('a path with a copy, a plain stroke or no stroke is left alone', () => {
    expect(freezeStroke(spec({ ...stroke('ink'), brush: snapshotBrush(getPreset('ink')) }), resolve)).toBeNull();
    expect(freezeStroke(spec({ ...stroke('plain'), kind: 'plain' }), resolve)).toBeNull();
    expect(freezeStroke(spec(undefined), resolve)).toBeNull();
  });
});

describe('the custom tips and grains a drawing must carry', () => {
  test('only those its brush strokes name, and only custom ones', () => {
    const specs = [
      spec({ brushId: 'lib-1', size: 4, color: [0, 0, 0], opacity: 1, brush: snapshotBrush(library) }),
      spec({ brushId: 'ink', size: 4, color: [0, 0, 0], opacity: 1, brush: snapshotBrush(getPreset('ink')) }),
      spec({ brushId: 'plain', kind: 'plain', size: 4, color: [0, 0, 0], opacity: 1 }),
    ];
    const ids = customAssetIds(specs, (id) => !id.startsWith('custom:'), (id) => id !== 'grain-mine');
    expect([...ids.tips]).toEqual(['custom:lib-1']);
    expect([...ids.grains]).toEqual(['grain-mine']);
  });
});
