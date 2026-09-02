import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defaultParams, isIdentity, readsBackdrop, type AdjustmentKind } from './adjustment-renderer';
import { DEFAULT_DPI } from '../../storage/document-db';
import { ENGINE_DEFAULT_DPI } from '../document';

/**
 * Screentone (docs/manga-spec.md P2).
 *
 * The shader itself needs a GL context, so what is pinned here is everything
 * around it that can be checked without one: the parameter contract, the
 * backdrop-read truth table that the compositor's per-frame blit depends on,
 * and — at source level, in the style of `save-safety.test.ts` — the rule that
 * export never applies the preview's moiré flattening.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const read = (rel: string) => readFileSync(join(import.meta.dir, '..', '..', rel), 'utf8');

describe('tone parameters', () => {
  test('defaults are the manga staple: 60 LPI at 15°', () => {
    const p = defaultParams('tone');
    expect(p.lpi).toBe(60);
    expect(p.angle).toBe(15);
    expect(p.toneShape).toBe('dot');
    expect(p.toneDensity).toBe('flat');
  });

  test('a flat tone at zero density lays down nothing', () => {
    expect(isIdentity('tone', { toneDensity: 'flat', toneLevel: 0 })).toBe(true);
    expect(isIdentity('tone', { toneDensity: 'flat', toneLevel: 0.5 })).toBe(false);
  });

  test('a luminance tone always marks — it reads the art, whatever the level', () => {
    expect(isIdentity('tone', { toneDensity: 'luminance', toneLevel: 0 })).toBe(false);
  });
});

/**
 * `Compositor.applyAdjustmentLayer` blits the WHOLE document into a scratch
 * texture before running a filter — once per adjustment layer, per frame. A
 * manga page carries 5-15 tone layers, so getting this table wrong is the
 * difference between a page that scrolls and one that does not.
 */
describe('readsBackdrop', () => {
  test('a flat tone is pure pattern and needs no backdrop', () => {
    expect(readsBackdrop('tone', { toneDensity: 'flat' })).toBe(false);
    expect(readsBackdrop('tone', {})).toBe(false); // flat is the default
  });

  test('"tonalize" reads the art below, so it does need one', () => {
    expect(readsBackdrop('tone', { toneDensity: 'luminance' })).toBe(true);
  });

  test('the procedural generators never read their source either', () => {
    // They have been paying for a full-document blit per frame since they
    // shipped; their own params comment already said "no source read".
    for (const k of ['clouds', 'fog', 'smoke', 'nebula', 'starfield', 'lightning'] as AdjustmentKind[]) {
      expect(readsBackdrop(k, {})).toBe(false);
    }
  });

  test('every filtering kind still gets its backdrop', () => {
    // The dangerous direction: a filter wrongly marked as not reading its
    // source would render against a stale scratch texture — a plausible-looking
    // image built from the previous frame.
    for (const k of [
      'brightness-contrast', 'curves', 'levels', 'invert', 'threshold', 'posterize',
      'gaussian-blur', 'motion-blur', 'sharpen', 'halftone', 'line-art', 'bloom',
    ] as AdjustmentKind[]) {
      expect(readsBackdrop(k, {})).toBe(true);
    }
  });
});

describe('export never flattens the dots', () => {
  const compositor = read('engine/compositor.ts');
  const engine = read('engine/paint-engine.ts');

  /**
   * The preview deliberately misreports a tone as flat grey once its dots stop
   * being resolvable on screen. That is a lie told for legibility, and it must
   * never reach a file — a flattened tone exports as grey, not as dots, which
   * is precisely the failure the "tone is a recipe" contract exists to prevent.
   *
   * The safety is structural: the compositor's field defaults to 0 ("real
   * output"), and exactly one place raises it — the screen render path. So
   * export, flatten-to-pixels and thumbnails are correct by construction rather
   * than by remembering to reset anything.
   */
  test('the compositor defaults to real output', () => {
    expect(compositor).toMatch(/toneViewScale = 0;/);
  });

  test('exactly one place raises it, and it is the render path', () => {
    const assignments = engine.match(/compositor\.toneViewScale\s*=/g) ?? [];
    expect(assignments.length).toBe(1);
    const renderBody = engine.slice(engine.indexOf('  render(viewport: ViewportState'));
    expect(renderBody.slice(0, 2000)).toMatch(/compositor\.toneViewScale = viewport\.scale/);
  });

  test('the shader treats zero as "do not flatten"', () => {
    const renderer = read('engine/adjustments/adjustment-renderer.ts');
    const tone = renderer.slice(renderer.indexOf('const TONE_SRC'), renderer.indexOf('// Glitch —'));
    expect(tone).toMatch(/if \(u_viewScale > 0\.0\)/);
  });
});

describe('DPI defaults agree across the engine/storage boundary', () => {
  /**
   * The engine imports nothing from `storage/` on purpose, so its DPI fallback
   * is a deliberate mirror rather than a shared import. A test is what stops
   * the two drifting — a tone would then be screened at a different frequency
   * than the document claims.
   */
  test('ENGINE_DEFAULT_DPI mirrors storage DEFAULT_DPI', () => {
    expect(ENGINE_DEFAULT_DPI).toBe(DEFAULT_DPI);
  });
});
