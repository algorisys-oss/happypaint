import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defaultParams, fieldBlurMax, isFillKind, isIdentity, isKnownAdjustmentKind, readsBackdrop, type AdjustmentKind } from './adjustment-renderer';
import { isSmartFilterKind } from '../layer';
import {
  ADJUSTMENT_KINDS,
  ADJUSTMENT_LABELS,
  ADJUSTMENT_SECTIONS,
  adjustmentSectionOf,
} from '../../state/adjustments-store';

/**
 * Filter categories (artist feedback round 18): the Photoshop-style Blur /
 * Distort / Pixelate / Stylize batch, and the sectioned menu that files every
 * kind under a named category.
 *
 * The shaders need a GL context, so what is pinned here is the parameter
 * contract, the menu's coverage, and — at source level — that every menu kind
 * has both a panel and (for single-pass kinds) a compiled program.
 */

const read = (rel: string) => readFileSync(join(import.meta.dir, '..', '..', rel), 'utf8');

const NEW_KINDS: AdjustmentKind[] = [
  'radial-blur',
  'twirl',
  'pinch',
  'ripple',
  'polar-coordinates',
  'mosaic',
  'crystallize',
  'emboss',
  'oil-paint',
  'wind',
];

describe('new filter parameters', () => {
  test('every new filter opens showing its effect, not an identity preview', () => {
    // An artist browsing Distort should see a twirl the moment they pick it.
    for (const k of NEW_KINDS) expect(isIdentity(k, defaultParams(k))).toBe(false);
  });

  test('each has a zero setting that leaves the image alone', () => {
    expect(isIdentity('radial-blur', { amount: 0 })).toBe(true);
    expect(isIdentity('twirl', { angle: 0 })).toBe(true);
    expect(isIdentity('pinch', { amount: 0 })).toBe(true);
    expect(isIdentity('ripple', { amplitude: 0 })).toBe(true);
    expect(isIdentity('mosaic', { cellSize: 1 })).toBe(true);
    expect(isIdentity('oil-paint', { radius: 0 })).toBe(true);
    expect(isIdentity('wind', { distance: 0, amount: 0.5 })).toBe(true);
    expect(isIdentity('wind', { distance: 40, amount: 0 })).toBe(true);
  });

  test('polar coordinates always remaps', () => {
    expect(isIdentity('polar-coordinates', { polarMode: 'to-polar' })).toBe(false);
    expect(isIdentity('polar-coordinates', { polarMode: 'to-rect' })).toBe(false);
  });

  test('emboss is a no-op only when it keeps colour at zero strength', () => {
    // Grey relief replaces the image even at zero strength (flat mid-grey).
    expect(isIdentity('emboss', { mono: true, amount: 0 })).toBe(false);
    expect(isIdentity('emboss', { mono: false, amount: 0 })).toBe(true);
  });

  test('centred filters default to the middle of the canvas', () => {
    for (const k of ['radial-blur', 'twirl', 'pinch', 'polar-coordinates'] as AdjustmentKind[]) {
      const p = defaultParams(k);
      expect(p.centerX).toBe(0.5);
      expect(p.centerY).toBe(0.5);
    }
  });

  test('every new filter reads the art beneath it', () => {
    // A filter wrongly marked as not reading its source would render an
    // adjustment layer from a stale scratch texture.
    for (const k of NEW_KINDS) expect(readsBackdrop(k, defaultParams(k))).toBe(true);
  });
});

// Batch 2: the Blur Gallery and the two Render additions.
const GALLERY: AdjustmentKind[] = ['tilt-shift', 'iris-blur', 'field-blur', 'spin-blur'];

describe('Blur Gallery and Render parameters', () => {
  test('each opens showing its effect', () => {
    for (const k of [...GALLERY, 'light-rays', 'lens-flare'] as AdjustmentKind[]) {
      expect(isIdentity(k, defaultParams(k))).toBe(false);
    }
  });

  test('a gallery blur with no blur is a no-op', () => {
    expect(isIdentity('tilt-shift', { radius: 0 })).toBe(true);
    expect(isIdentity('iris-blur', { radius: 0 })).toBe(true);
    expect(isIdentity('field-blur', { pins: [{ x: 0.5, y: 0.5, blur: 0 }] })).toBe(true);
    expect(isIdentity('field-blur', { pins: [] })).toBe(true);
  });

  test('a spin blur with no spin is a no-op', () => {
    expect(isIdentity('spin-blur', { spin: 0 })).toBe(true);
    expect(isIdentity('spin-blur', { spin: 30 })).toBe(false);
  });

  test('Light Bokeh is off by default, so the gallery blurs look as they did', () => {
    for (const k of ['tilt-shift', 'iris-blur', 'field-blur'] as AdjustmentKind[]) {
      expect(defaultParams(k).bokeh ?? 0).toBe(0);
    }
  });

  test('field blur is only as deep as its strongest pin', () => {
    expect(fieldBlurMax({ pins: [{ x: 0, y: 0, blur: 5 }, { x: 1, y: 1, blur: 40 }] })).toBe(40);
    expect(fieldBlurMax({})).toBe(0);
  });

  test('Field Blur defaults to a sharp foreground and a soft distance', () => {
    const pins = defaultParams('field-blur').pins!;
    const near = pins.reduce((a, b) => (a.y > b.y ? a : b)); // lowest on the canvas
    const far = pins.reduce((a, b) => (a.y < b.y ? a : b));
    expect(near.blur).toBe(0);
    expect(far.blur).toBeGreaterThan(0);
  });

  test('a lens flare never counts as identity (it would copy the source into its layer)', () => {
    expect(isIdentity('lens-flare', { amount: 0 })).toBe(false);
  });

  test('light rays read the art below; a lens flare is generated', () => {
    expect(readsBackdrop('light-rays', defaultParams('light-rays'))).toBe(true);
    for (const k of GALLERY) expect(readsBackdrop(k, defaultParams(k))).toBe(true);
    expect(readsBackdrop('lens-flare', defaultParams('lens-flare'))).toBe(false);
  });

  test('the Blur Gallery sits under Blur, Light Rays and Lens Flare under Render', () => {
    for (const k of GALLERY) expect(adjustmentSectionOf(k)).toBe('Blur');
    expect(adjustmentSectionOf('light-rays')).toBe('Render');
    expect(adjustmentSectionOf('lens-flare')).toBe('Render');
  });
});

describe('sectioned filter menu', () => {
  test('every menu kind sits in exactly one section', () => {
    const seen = ADJUSTMENT_SECTIONS.flatMap((s) => s.kinds);
    expect(new Set(seen).size).toBe(seen.length);
    expect(ADJUSTMENT_KINDS).toEqual(seen);
  });

  test('the menu lists every kind except Screentone (an adjustment layer only) and the fill layers', () => {
    const all = Object.keys(ADJUSTMENT_LABELS)
      .filter((k) => k !== 'tone' && !isFillKind(k as AdjustmentKind))
      .sort();
    expect([...ADJUSTMENT_KINDS].sort()).toEqual(all);
  });

  test("the sections carry Photoshop's category names", () => {
    const titles = ADJUSTMENT_SECTIONS.map((s) => s.title);
    for (const t of ['Blur', 'Distort', 'Pixelate', 'Render', 'Stylize']) expect(titles).toContain(t);
  });

  test('Liquify is reachable from Distort', () => {
    const distort = ADJUSTMENT_SECTIONS.find((s) => s.title === 'Distort');
    expect(distort?.tools).toContain('liquify');
  });

  test('the generators are filed under Render, Line Art under Stylize', () => {
    for (const k of ['clouds', 'fog', 'smoke', 'nebula', 'starfield', 'lightning'] as AdjustmentKind[]) {
      expect(adjustmentSectionOf(k)).toBe('Render');
    }
    expect(adjustmentSectionOf('line-art')).toBe('Stylize');
  });

  test('Screentone still gets a section for the adjustment-layer menu', () => {
    expect(adjustmentSectionOf('tone')).toBe('Pixelate');
  });
});

describe('every menu kind is wired end to end', () => {
  const panel = read('components/adjustments/adjustments.tsx');
  const layerSpecs = read('components/properties-panel/adjustment-editor.tsx');
  const renderer = read('engine/adjustments/adjustment-renderer.ts');

  test('the destructive panel has controls for every kind', () => {
    // Kinds drawn from their field list (FieldsPanel) are named in FIELD_KINDS.
    const fieldKinds = panel.match(/const FIELD_KINDS = new Set<AdjustmentKind>\(\[([^\]]*)\]/)?.[1] ?? '';
    for (const k of ADJUSTMENT_KINDS) {
      // Generators share one Match, so accept the kind anywhere in a Match guard.
      expect(panel.includes(`props.kind === '${k}'`) || fieldKinds.includes(`'${k}'`)).toBe(true);
    }
  });

  test('the new kinds can be added as adjustment layers', () => {
    for (const k of NEW_KINDS) expect(layerSpecs.includes(`kind: '${k}'`)).toBe(true);
  });

  test('the new kinds each compile a program', () => {
    for (const k of NEW_KINDS) expect(renderer.includes(`'${k}': createProgram(`)).toBe(true);
    // The gallery shares one program; rays reuse Bloom's passes around their own.
    for (const name of ['gallery', 'rays', 'lens-flare']) {
      expect(renderer.includes(`'${name}': createProgram(`)).toBe(true);
    }
  });

  test('the gallery and light rays can be adjustment layers; the flare cannot', () => {
    for (const k of [...GALLERY, 'light-rays']) expect(layerSpecs.includes(`kind: '${k}'`)).toBe(true);
    // A generator makes its own layer; as an adjustment layer it would replace
    // the art under it with a flare.
    expect(layerSpecs.includes(`kind: 'lens-flare'`)).toBe(false);
  });

  test('a lens flare lands on a Screen layer', () => {
    const engine = read('engine/paint-engine.ts');
    expect(engine).toMatch(/kind === 'lens-flare'\) newLayer\.blendMode = 'screen'/);
  });
});

/**
 * Fill layers (v0.188.0) are layers, not filters: they must never surface as a
 * destructive adjustment or a smart filter, never read the backdrop, and never
 * count as an identity (a generator's "identity" would copy the source).
 */
describe('gradient fill is a fill layer, not a filter', () => {
  const renderer = read('engine/adjustments/adjustment-renderer.ts');

  test('classified as a fill kind', () => {
    expect(isFillKind('gradient-fill')).toBe(true);
    expect(isFillKind('gradient-map')).toBe(false);
  });

  test('not in the destructive menu, not a smart filter', () => {
    expect(ADJUSTMENT_KINDS).not.toContain('gradient-fill');
    expect(isSmartFilterKind('gradient-fill')).toBe(false);
  });

  test('generated: no backdrop read, never an identity, compiles its own program', () => {
    const p = defaultParams('gradient-fill');
    expect(readsBackdrop('gradient-fill', p)).toBe(false);
    expect(isIdentity('gradient-fill', p)).toBe(false);
    expect(renderer.includes(`'gradient-fill': createProgram(`)).toBe(true);
  });

  test('its default is a full-canvas black-to-white ramp, top to bottom', () => {
    const p = defaultParams('gradient-fill');
    expect([p.gradAX, p.gradAY, p.gradBX, p.gradBY]).toEqual([0.5, 0, 0.5, 1]);
    expect(p.fillStops?.map((s) => s.color)).toEqual([[0, 0, 0], [1, 1, 1]]);
  });
});

/**
 * Forward compatibility (v0.188.0): a file from a NEWER version can hold an
 * adjustment kind this build doesn't know. It must be recognised as unknown,
 * so the renderer outputs nothing for it (the layer reads as "no change")
 * instead of running an undefined program.
 */
describe('unknown adjustment kinds', () => {
  test('every kind this build ships is known', () => {
    for (const k of Object.keys(ADJUSTMENT_LABELS)) expect(isKnownAdjustmentKind(k)).toBe(true);
  });
  test('a kind from a future version is not', () => {
    expect(isKnownAdjustmentKind('pattern-fill-from-the-future')).toBe(false);
    expect(isKnownAdjustmentKind(undefined)).toBe(false);
  });
  test('the renderer bails out on an unknown kind before choosing a program', () => {
    const renderer = read('engine/adjustments/adjustment-renderer.ts');
    expect(renderer).toMatch(/if \(!isKnownAdjustmentKind\(kind\)\)/);
  });
});

/**
 * Every fill kind (v0.188.0 Gradient, v0.191.0 Solid Color and Pattern)
 * follows the same rules: a layer, not a filter.
 */
describe('fill kinds are layers, not filters', () => {
  const renderer = read('engine/adjustments/adjustment-renderer.ts');
  const FILLS = ['gradient-fill', 'solid-fill', 'pattern-fill'] as const;
  for (const k of FILLS) {
    test(`${k}: fill kind, known, generated, own program, never a filter`, () => {
      const p = defaultParams(k);
      expect(isFillKind(k)).toBe(true);
      expect(isKnownAdjustmentKind(k)).toBe(true);
      expect(readsBackdrop(k, p)).toBe(false);
      expect(isIdentity(k, p)).toBe(false);
      expect(ADJUSTMENT_KINDS).not.toContain(k);
      expect(isSmartFilterKind(k)).toBe(false);
      expect(renderer.includes(`'${k}': createProgram(`)).toBe(true);
    });
  }
  test('solid fill defaults to black (the UI seeds the foreground colour)', () => {
    expect(defaultParams('solid-fill').fillColor).toEqual([0, 0, 0]);
  });
});
