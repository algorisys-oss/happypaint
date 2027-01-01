import { describe, expect, test } from 'bun:test';
import { applyBrush, effectiveBrush, setPreset, setTaperEntry, setTaperExit } from './brush-store';
import { BRUSH_PRESETS, getPreset, getPresetAsBefore } from '../engine/brush/brush-presets';
import { freezeStroke, snapshotBrush } from '../engine/stroke/path-brush';

/**
 * Taper fit (v0.276.4): a stroke drawn now shrinks its taper to fit when it is
 * shorter than entry + exit. The marker is added where a new stroke gets its
 * brush (`effectiveBrush`) and nowhere else, so a vector path saved before —
 * its own brush copy, or the preset it is frozen to — redraws as it was.
 */
describe('taper fit in the brush store', () => {
  const tapered = BRUSH_PRESETS.filter((b) => (b.taper?.entry ?? 0) > 0 || (b.taper?.exit ?? 0) > 0);

  test('the eight tapered pens are the ones we expect', () => {
    expect(tapered.map((b) => b.id).sort()).toEqual(
      ['chisel-inker', 'comic-inker', 'crowquill', 'manga-g-pen', 'manga-kabura-pen', 'manga-maru-pen', 'manga-school-pen', 'studio-pen'].sort(),
    );
  });

  test('every stroke drawn now has fit, with the preset lengths unchanged', () => {
    for (const b of tapered) {
      setPreset(b.id);
      expect(effectiveBrush().taper).toEqual({ entry: b.taper!.entry, exit: b.taper!.exit, fit: true });
    }
  });

  test('the preset data has no fit, so a path frozen to its preset keeps the old taper', () => {
    for (const b of tapered) {
      expect('fit' in getPreset(b.id).taper!).toBe(false);
      expect('fit' in getPresetAsBefore(b.id).taper!).toBe(false);
    }
    const old = { subpaths: [], stroke: { kind: 'brush' as const, brushId: 'manga-g-pen', size: 14, color: [0, 0, 0] as [number, number, number], opacity: 1 } };
    const frozen = freezeStroke(old, getPresetAsBefore);
    expect(frozen?.stroke?.brush?.taper).toEqual({ entry: 18, exit: 34 });
  });

  test('a path drawn now keeps fit in its brush copy', () => {
    setPreset('comic-inker');
    expect(snapshotBrush(effectiveBrush()).taper).toEqual({ entry: 16, exit: 26, fit: true });
  });

  test('a brush saved before (no fit in its file) draws new strokes with fit', () => {
    applyBrush({ ...getPreset('manga-g-pen'), id: 'my-old-g-pen', taper: { entry: 18, exit: 34 } });
    expect(effectiveBrush().taper).toEqual({ entry: 18, exit: 34, fit: true });
  });

  test('a brush with no taper has none; Taper sliders bring fit with them', () => {
    setPreset('hard-round');
    expect(effectiveBrush().taper).toBeUndefined();
    setTaperEntry(12);
    setTaperExit(20);
    expect(effectiveBrush().taper).toEqual({ entry: 12, exit: 20, fit: true });
    setTaperEntry(0);
    setTaperExit(0);
    expect(effectiveBrush().taper).toBeUndefined();
  });
});
