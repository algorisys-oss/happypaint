import { beforeEach, describe, expect, test } from 'bun:test';
import {
  addGuide,
  applyStoredGuides,
  clearGuides,
  DEFAULT_GUIDE_COLOR,
  guidesForSave,
  guidesState,
  pruneGuidesOutside,
  resetGuides,
  setGridEnabled,
  setGuideLineColor,
  setGuideUnits,
  setGuidesEditing,
  setRulers,
  setSymmetryMode,
  perspectiveOrigin,
  setPerspectiveOrigin,
  setPerspectivePreset,
} from './guides-store';

/**
 * Saving and restoring a document's guides. The coercion here is the whole
 * point: this data comes off disk, or out of a `.happypaint` file written by
 * someone else's build, and a bad `points` array reaches the overlay's draw
 * loop on the next frame.
 *
 * Run with `bun run test` (from `frontend/`).
 */

beforeEach(() => resetGuides());

describe('guidesForSave', () => {
  test('an untouched document saves nothing', () => {
    expect(guidesForSave()).toBeUndefined();
  });

  test('one guide is enough to be worth saving', () => {
    addGuide(100, 200, 0);
    expect(guidesForSave()?.lines).toHaveLength(1);
  });

  test('turning the rulers on is enough on its own', () => {
    setRulers(true);
    expect(guidesForSave()).toBeDefined();
  });

  test('so is a grid, so an existing setup starts being kept', () => {
    setGridEnabled(true);
    expect(guidesForSave()?.grid?.enabled).toBe(true);
  });

  test('transient edit modes are never saved', () => {
    addGuide(10, 10, 0);
    setGuidesEditing(true);
    expect(JSON.stringify(guidesForSave())).not.toContain('linesEditing');
    expect(JSON.stringify(guidesForSave())).not.toContain('measuring');
  });

  test('the Perspective Grid origin is saved and restored (v0.270.0)', () => {
    setPerspectiveOrigin(0.4, 0.7);
    const saved = guidesForSave();
    expect(saved?.perspective?.origin).toEqual({ x: 0.4, y: 0.7 });
    resetGuides();
    expect(guidesState.perspective.origin).toBeNull();
    applyStoredGuides(saved);
    expect(perspectiveOrigin()).toEqual({ x: 0.4, y: 0.7 });
  });

  test('1P / 3P points alone are worth saving (the grid uses them with the guide off)', () => {
    setPerspectivePreset(3);
    expect(guidesForSave()?.perspective?.points).toHaveLength(3);
  });

  test('no origin saved: the default spot, off to the side in 1P', () => {
    applyStoredGuides({ perspective: { enabled: false, points: [{ x: 0.5, y: 0.5 }], snap: 'off', curved: false, density: 6, color: '#000000' } });
    expect(guidesState.perspective.origin).toBeNull();
    expect(perspectiveOrigin().x).not.toBe(0.5);
  });

  test('the saved copy does not alias the store', () => {
    addGuide(100, 200, 0);
    const saved = guidesForSave()!;
    clearGuides();
    expect(saved.lines).toHaveLength(1);
  });
});

describe('applyStoredGuides', () => {
  test('round-trips a full setup', () => {
    addGuide(100, 200, 0);
    addGuide(50, 0, Math.PI / 2);
    setGridEnabled(true);
    setSymmetryMode('radial');
    setRulers(true);
    setGuideUnits('cm');
    const saved = guidesForSave();

    resetGuides();
    expect(guidesState.lines).toHaveLength(0);

    applyStoredGuides(saved);
    expect(guidesState.lines).toHaveLength(2);
    expect(guidesState.lines[0].x).toBe(100);
    expect(guidesState.grid.enabled).toBe(true);
    expect(guidesState.symmetry.mode).toBe('radial');
    expect(guidesState.rulers).toBe(true);
    expect(guidesState.units).toBe('cm');
  });

  test('opening a document with no guides clears the previous one’s', () => {
    addGuide(100, 200, 0);
    setGridEnabled(true);
    applyStoredGuides(undefined);
    expect(guidesState.lines).toHaveLength(0);
    expect(guidesState.grid.enabled).toBe(false);
  });

  test('never restores an edit mode, even if one is in the blob', () => {
    setGuidesEditing(true);
    applyStoredGuides({ lines: [{ id: 'a', x: 1, y: 2, angle: 0 }] });
    expect(guidesState.linesEditing).toBe(false);
    expect(guidesState.measuring).toBe(false);
  });

  test('garbage lines are dropped, not drawn', () => {
    applyStoredGuides({
      lines: [
        { id: 'ok', x: 10, y: 20, angle: 0 },
        { id: 'bad', x: NaN, y: 5, angle: 0 },
        { id: 'bad2', x: 1, y: 2, angle: Number.POSITIVE_INFINITY },
      ] as never,
    });
    expect(guidesState.lines).toHaveLength(1);
    expect(guidesState.lines[0].id).toBe('ok');
  });

  test('a line with no id still gets one', () => {
    applyStoredGuides({ lines: [{ x: 1, y: 2, angle: 0 }] as never });
    expect(guidesState.lines[0].id).toBeTruthy();
  });

  test('an empty perspective point list falls back to the preset', () => {
    applyStoredGuides({ perspective: { enabled: true, points: [], snap: 'hard', curved: false, density: 6, color: '#fff' } });
    expect(guidesState.perspective.points.length).toBeGreaterThan(0);
  });

  test('fish-eye is refused without its five poles', () => {
    applyStoredGuides({
      perspective: {
        enabled: true,
        points: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        snap: 'hard',
        curved: true,
        density: 6,
        color: '#fff',
      },
    });
    expect(guidesState.perspective.curved).toBe(false);
  });

  test('out-of-range numbers are clamped, not trusted', () => {
    applyStoredGuides({
      grid: { enabled: true, size: 99999, subdivisions: 400, snap: true, color: '#123456' },
      symmetry: { mode: 'vertical', cx: 5, cy: -3, radialCount: 999, angle: 0 },
    });
    expect(guidesState.grid.size).toBeLessThanOrEqual(512);
    expect(guidesState.grid.subdivisions).toBeLessThanOrEqual(8);
    expect(guidesState.symmetry.cx).toBe(1);
    expect(guidesState.symmetry.cy).toBe(0);
    expect(guidesState.symmetry.radialCount).toBeLessThanOrEqual(24);
  });

  test('an unknown units / mode / snap string falls back', () => {
    applyStoredGuides({
      units: 'furlongs' as never,
      symmetry: { mode: 'spiral' as never, cx: 0.5, cy: 0.5, radialCount: 6, angle: 0 },
      perspective: { enabled: true, points: [{ x: 0, y: 0 }], snap: 'wild' as never, curved: false, density: 6, color: '#fff' },
    });
    expect(guidesState.units).toBe('px');
    expect(guidesState.symmetry.mode).toBe('off');
    expect(guidesState.perspective.snap).toBe('hard');
  });

  test('a non-object blob does not throw', () => {
    expect(() => applyStoredGuides('nope' as never)).not.toThrow();
    expect(guidesState.lines).toHaveLength(0);
  });
});

describe('pruneGuidesOutside', () => {
  test('drops guides the document no longer reaches', () => {
    addGuide(100, 100, 0);
    addGuide(0, 5000, 0);
    pruneGuidesOutside(800, 600);
    expect(guidesState.lines).toHaveLength(1);
    expect(guidesState.lines[0].y).toBe(100);
  });

  test('keeps the array identity when nothing is dropped', () => {
    addGuide(100, 100, 0);
    const before = guidesState.lines;
    pruneGuidesOutside(800, 600);
    expect(guidesState.lines).toBe(before);
  });
});

describe('guide-line colour', () => {
  test('defaults to the guide blue', () => {
    expect(guidesState.lineColor).toBe(DEFAULT_GUIDE_COLOR);
  });

  test('a colour on its own is worth saving — nothing else need be set', () => {
    setGuideLineColor('#ff0066');
    expect(guidesForSave()?.lineColor).toBe('#ff0066');
  });

  test('the default colour alone does not make an untouched document worth saving', () => {
    setGuideLineColor(DEFAULT_GUIDE_COLOR);
    expect(guidesForSave()).toBeUndefined();
  });

  test('round-trips through a stored document', () => {
    setGuideLineColor('#12ab34');
    const stored = guidesForSave();
    resetGuides();
    expect(guidesState.lineColor).toBe(DEFAULT_GUIDE_COLOR);
    applyStoredGuides(stored);
    expect(guidesState.lineColor).toBe('#12ab34');
  });

  test('opening a document with no saved colour resets to the default', () => {
    setGuideLineColor('#12ab34');
    applyStoredGuides({ rulers: true });
    expect(guidesState.lineColor).toBe(DEFAULT_GUIDE_COLOR);
  });

  test('normalizes case', () => {
    setGuideLineColor('#AABBCC');
    expect(guidesState.lineColor).toBe('#aabbcc');
  });

  test('junk off disk is ignored rather than reaching the overlay', () => {
    for (const bad of ['red', '#fff', '', 'rgb(1,2,3)', '#12345g', '#1234567']) {
      setGuideLineColor(bad);
      expect(guidesState.lineColor).toBe(DEFAULT_GUIDE_COLOR);
    }
  });

  test('a bad stored colour leaves the default standing', () => {
    applyStoredGuides({ rulers: true, lineColor: 'chartreuse' });
    expect(guidesState.lineColor).toBe(DEFAULT_GUIDE_COLOR);
  });
});
