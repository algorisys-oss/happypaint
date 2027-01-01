import { describe, expect, test } from 'bun:test';
import {
  BRUSH_CATEGORIES,
  BRUSH_FAVORITES,
  BRUSH_PRESETS,
  DEFAULT_ERASER_PRESET,
  getPreset,
  withoutTaper,
  type BrushCategory,
} from './brush-presets';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BRUSH_TIPS } from './brush-tips';
import { dabDiameterAt } from './brush-engine';

/**
 * Library invariants for the preset table.
 *
 * Presets are plain data, which is exactly why nothing checks them: a duplicate
 * id, a category that isn't in the display order, or a `tipId` that doesn't
 * exist all load without complaint and simply misbehave — a preset in an
 * unlisted category never appears in the library at all, and an unknown tip
 * silently falls back to a different dab shape. These are pure-data checks,
 * so they need no GL context.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const ids = BRUSH_PRESETS.map((p) => p.id);

/**
 * The tip universe is the built-in generated tips PLUS the imported Procreate
 * assets, which `procreate-presets.ts` registers with `registerImageTip`. The
 * asset ids are read out of the generated file as *text* rather than imported —
 * that module is ~1 MB of base64, and this test only needs its ids.
 */
const assetTipIds = [
  ...readFileSync(join(import.meta.dir, 'presets-procreate.generated.ts'), 'utf8').matchAll(/"id":"([^"]+)"/g),
].map((m) => m[1]);
const tipIds = new Set([...BRUSH_TIPS.map((t) => t.id), ...assetTipIds]);

describe('preset table invariants', () => {
  test('ids are unique', () => {
    const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
    expect(dupes).toEqual([]);
  });

  test('names are unique — the library lists them by name', () => {
    const names = BRUSH_PRESETS.map((p) => p.name);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  });

  test('every preset sits in a category the library actually renders', () => {
    // brush-library.tsx walks BRUSH_CATEGORIES; a preset in a category missing
    // from that list is unreachable in the UI while looking perfectly fine here.
    const known = new Set<BrushCategory>(BRUSH_CATEGORIES);
    expect(BRUSH_PRESETS.filter((p) => !known.has(p.category)).map((p) => p.id)).toEqual([]);
  });

  test('every listed category has at least one preset', () => {
    expect(BRUSH_CATEGORIES.filter((c) => !BRUSH_PRESETS.some((p) => p.category === c))).toEqual([]);
  });

  test('every tipId names a real tip', () => {
    // An unknown tip does not throw — the stamp falls back to a different dab
    // shape, so the brush simply draws wrong.
    expect(assetTipIds.length).toBeGreaterThan(0); // guard: the regex still matches
    expect(BRUSH_PRESETS.filter((p) => !tipIds.has(p.tipId)).map((p) => `${p.id}:${p.tipId}`)).toEqual([]);
  });

  test('favorites and the default eraser point at presets that exist', () => {
    const known = new Set(ids);
    expect(BRUSH_FAVORITES.filter((f) => !known.has(f))).toEqual([]);
    expect(known.has(DEFAULT_ERASER_PRESET)).toBe(true);
  });

  test('core numeric ranges are sane', () => {
    const bad = BRUSH_PRESETS.filter(
      (p) =>
        !(p.size > 0) ||
        !(p.spacing > 0) ||
        p.hardness < 0 || p.hardness > 1 ||
        p.flow <= 0 || p.flow > 1 ||
        p.opacity <= 0 || p.opacity > 1 ||
        p.sizePressure < 0 || p.sizePressure > 1 ||
        p.flowPressure < 0 || p.flowPressure > 1 ||
        p.pressureCurve < 0.3 || p.pressureCurve > 3,
    );
    expect(bad.map((p) => p.id)).toEqual([]);
  });
});

/**
 * The Clip Studio nib lineup (docs/manga-spec.md P1). What separates these is
 * pressure *behaviour*, not size, so the ordering asserted below is the actual
 * design — soft-and-dramatic through firm-and-fine to entirely unresponsive.
 */
describe('manga pens', () => {
  const byId = (id: string) => BRUSH_PRESETS.find((p) => p.id === id)!;
  const manga = BRUSH_PRESETS.filter((p) => p.category === 'Manga');

  test('the lineup is present', () => {
    expect(manga.map((p) => p.name).sort()).toEqual([
      'G-pen', 'Kabura Pen', 'Maru Pen', 'Millipen', 'School Pen', 'Tone Fade', 'Tone Scraper',
    ]);
  });

  test('the pens do not build up on themselves', () => {
    // Ink is opaque: crossing your own line must stay solid, not darken.
    for (const id of ['manga-g-pen', 'manga-maru-pen', 'manga-kabura-pen', 'manga-school-pen', 'manga-millipen']) {
      expect(byId(id).wash).toBe(false);
    }
  });

  test('pressure response runs soft → firm across the nibs', () => {
    // The G-pen opens up under a light touch (curve < 1); Maru makes you press
    // for it (curve > 1). If these ever converge the set stops being a set.
    expect(byId('manga-g-pen').pressureCurve).toBeLessThan(1);
    expect(byId('manga-maru-pen').pressureCurve).toBeGreaterThan(1);
    expect(byId('manga-g-pen').sizePressure).toBeGreaterThan(byId('manga-maru-pen').sizePressure);
    expect(byId('manga-maru-pen').size).toBeLessThan(byId('manga-kabura-pen').size);
    expect(byId('manga-kabura-pen').size).toBeLessThan(byId('manga-g-pen').size);
  });

  /**
   * Load-bearing, not stylistic: manga-spec P6 strokes panel borders through
   * this preset. A border that tapered at its ends, or thinned under a light
   * hand, would not read as a frame.
   */
  test('the Millipen is perfectly uniform', () => {
    const mp = byId('manga-millipen');
    expect(mp.sizePressure).toBe(0);
    expect(mp.flowPressure).toBe(0);
    expect(mp.taper).toBeUndefined();
    expect(mp.speedSize ?? 0).toBe(0);
    expect(mp.hardness).toBe(1);
  });

  test('a scrape is all-or-nothing, a fade builds', () => {
    // Going back over a scrape must not deepen it; a fade is felt out in passes.
    expect(byId('manga-tone-scraper').wash).toBe(true);
    expect(byId('manga-tone-scraper').sizePressure).toBe(0);
    expect(byId('manga-tone-fade').wash).toBe(false);
    expect(byId('manga-tone-fade').flowPressure).toBeGreaterThan(0.5);
    expect(byId('manga-tone-fade').hardness).toBeLessThan(0.5);
  });
});

/**
 * Crowquill nib (user request 2026-12-24, "Crowquill nib preset in the Inking
 * section"). A real crowquill is a fine, very flexible steel nib: a hairline
 * under a light hand that only opens up when pressed hard, with a sharp
 * lift-off. The numbers below are the mark's widths through the real size
 * path (`dabDiameterAt`), so a retune that loses that character fails here.
 */
test('Soft Airbrush flow is 0.20 (user pick from a side-by-side, 2026-12-24)', () => {
  expect(BRUSH_PRESETS.find((x) => x.id === 'soft-airbrush')!.flow).toBe(0.2);
});

test('RGBA Oil paints the picked colour by default (user decision 2026-12-22 / 12-24)', () => {
  // Baked tip colours ignore the picked colour, which read as a bug; Tip
  // colour On in the toolbar still gives them.
  const p = BRUSH_PRESETS.find((x) => x.id === 'rgba-oil')!;
  expect(p.useTipColor ?? false).toBe(false);
  expect(BRUSH_PRESETS.filter((x) => x.useTipColor).map((x) => x.id)).toEqual([]);
});

describe('lettering pen', () => {
  const pen = () => BRUSH_PRESETS.find((p) => p.id === 'lettering-pen')!;

  test('has nothing that spoils a 10–40 px stroke: no taper, no stabilizer, little smoothing', () => {
    expect(pen().category).toBe('Ink');
    expect(pen().taper).toBeUndefined();
    expect(pen().stabilizer).toBeUndefined();
    expect(pen().smoothing).toBeLessThanOrEqual(0.15);
  });

  test('stays even: a light touch is at least 70% of a full press', () => {
    expect(dabDiameterAt(pen(), 0.25) / dabDiameterAt(pen(), 1)).toBeGreaterThan(0.7);
  });
});

/**
 * Brush Pen (user request 2027-01-01: a brush pen as comic and sketchbook
 * artists use, "very dynamic"). A pocket brush pen is a soft pointed tip
 * full of black ink: the ink never pales, one stroke runs from a hairline to a
 * wedge, and a tap leaves a dot (the user: "in Procreate/Krita I can use any
 * pen to draw the smallest dots").
 */
describe('brush pen', () => {
  const bp = () => BRUSH_PRESETS.find((p) => p.id === 'brush-pen')!;
  const sumi = () => BRUSH_PRESETS.find((p) => p.id === 'sumi-e')!;

  test('is an Ink preset whose ink stays black: pressure and speed never thin the paint', () => {
    expect(bp()).toBeDefined();
    expect(bp().name).toBe('Brush Pen');
    expect(bp().category).toBe('Ink');
    expect(bp().flow).toBe(1);
    expect(bp().opacity).toBe(1);
    expect(bp().flowPressure).toBe(0);
    expect(bp().speedFlow ?? 0).toBe(0);
    expect(bp().dynamics?.flow).toBeUndefined();
    expect(bp().paperResponse).toBe(0);
    // A grain cuts holes into a single dab, so a tap would be speckled.
    expect(bp().grain).toBeUndefined();
    // Sumi-e is the ink wash: it pales under a light hand.
    expect(sumi().flowPressure).toBeGreaterThan(0);
  });

  test('one stroke runs from a hairline to a wedge', () => {
    const w = (p: number) => dabDiameterAt(bp(), p);
    expect(w(1)).toBe(28);
    expect(w(0.05)).toBeLessThan(2.6); // a hairline under a light hand …
    expect(w(0)).toBeGreaterThanOrEqual(1.9); // … that a tap can still mark with
    expect(w(0.3) / w(1)).toBeLessThan(0.15); // it opens late …
    expect(w(0.6) / w(1)).toBeGreaterThan(0.3); // … and then fast
    expect(w(0.6) / w(1)).toBeLessThan(0.5);
    for (let p = 0.05; p < 1; p += 0.05) expect(w(p + 0.05)).toBeGreaterThan(w(p));
    // Wider range than the other ink pens: the lightest mark under 10% of the widest.
    expect(w(0.05) / w(1)).toBeLessThan(0.1);
    expect(dabDiameterAt(sumi(), 0.05) / dabDiameterAt(sumi(), 1)).toBeGreaterThan(0.1);
  });

  test('dots and short flicks keep their ink: no fixed taper, no stabilizer, little smoothing', () => {
    expect(bp().taper).toBeUndefined();
    expect(bp().stabilizer).toBeUndefined();
    expect(bp().smoothing).toBeLessThanOrEqual(0.2);
  });

  test('the tip lies down into a broad side stroke when the pen leans', () => {
    expect(bp().tiltShade).toBeDefined();
    expect(bp().tiltShade!.size).toBeGreaterThanOrEqual(2);
    expect(bp().tiltShade!.flow).toBe(1); // broader, not paler
    expect(bp().tiltShade!.from).toBeGreaterThanOrEqual(0.5); // a normal hold is 0.35–0.45
  });
});

describe('crowquill nib', () => {
  const cq = () => BRUSH_PRESETS.find((p) => p.id === 'crowquill')!;
  const maru = () => BRUSH_PRESETS.find((p) => p.id === 'manga-maru-pen')!;

  test('is an Ink preset with a round tip that does not build up on itself', () => {
    expect(cq()).toBeDefined();
    expect(cq().name).toBe('Crowquill');
    expect(cq().category).toBe('Ink');
    expect(cq().tipId).toBe('round');
    expect(cq().wash).toBe(false);
    expect(cq().hardness).toBe(1);
    expect(cq().flowPressure).toBe(0);
  });

  test('a light touch is a hairline; only a hard press swells', () => {
    const w = (p: number) => dabDiameterAt(cq(), p);
    const full = w(1);
    expect(w(0.25) / full).toBeLessThan(0.25);
    expect(w(0.5) / full).toBeLessThan(0.35);
    // The hairline stays at least 2 px: thinner, a hard dab covers less than a
    // pixel and the line reads grey (alpha 132 of 255 at 1.35 px, browser test).
    expect(w(0)).toBeGreaterThanOrEqual(2 - 1e-9);
    expect(w(0.8) / full).toBeGreaterThan(0.5);
    // Firmer than the Maru pen at mid pressure, and a wider range overall.
    expect(cq().pressureCurve).toBeGreaterThan(maru().pressureCurve);
    expect(w(1) / w(0.25)).toBeGreaterThan(dabDiameterAt(maru(), 1) / dabDiameterAt(maru(), 0.25));
  });

  test('fast strokes thin a little; the exit taper is sharper than the entry', () => {
    expect(cq().speedSize ?? 0).toBeGreaterThan(0);
    expect(cq().speedSize ?? 0).toBeLessThanOrEqual(0.3);
    expect(cq().taper).toBeDefined();
    expect(cq().taper!.exit).toBeGreaterThan(cq().taper!.entry);
  });
});

describe('withoutTaper (closed outlines, user report 2026-12-02)', () => {
  test('turns a taper off and leaves the rest of the brush alone', () => {
    const g = getPreset('manga-g-pen');
    expect((g.taper?.entry ?? 0) + (g.taper?.exit ?? 0)).toBeGreaterThan(0); // the brush the report used
    const off = withoutTaper(g);
    expect(off.taper).toEqual({ entry: 0, exit: 0 });
    expect(off.size).toBe(g.size);
    expect(g.taper?.entry ?? 0).toBeGreaterThanOrEqual(0); // the preset itself is untouched
    expect(withoutTaper(getPreset('hard-round'))).toBe(getPreset('hard-round')); // no taper: same object
  });
});
