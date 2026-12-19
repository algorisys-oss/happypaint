import { BrushPreview } from './brush-preview';
import type { BrushSettings } from '../../engine/brush/brush-presets';
import { hexToRgb01 } from '../../engine/color/color';

/**
 * brush-thumbnail — Procreate/Krita-style auto icons: render a real sample
 * stroke of a brush (via the actual BrushEngine, reusing BrushPreview) into one
 * shared offscreen canvas and return a cached PNG data URL.
 *
 * A single shared GL context is used on purpose — one live `<canvas>` per brush
 * would blow past the browser's ~16 WebGL-context limit. Results are cached by
 * key, so the library grid renders each stroke once.
 */

const W = 132;
const H = 46;
/** Neutral dark stroke on the white swatch — reads as an icon in both themes. */
const STROKE_HEX = '#1d1d1f';

let preview: BrushPreview | null = null;
let canvas: HTMLCanvasElement | null = null;
let unavailable = false;
const cache = new Map<string, string>();

function ensure(): boolean {
  if (preview) return true;
  if (unavailable) return false;
  canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  try {
    preview = new BrushPreview(canvas, 'brush-thumbnails');
    return true;
  } catch {
    unavailable = true; // no WebGL2 — callers fall back to a glyph
    return false;
  }
}

/**
 * Data URL of `brush`'s sample-stroke icon, cached by `key`. Returns null if
 * WebGL2 is unavailable. Bump/clear via `invalidateThumbnail` when a brush with
 * the same key changes (e.g. a re-saved custom brush).
 */
export function brushThumbnail(key: string, brush: BrushSettings): string | null {
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  if (!ensure() || !preview || !canvas) return null;
  preview.render(brush, hexToRgb01(STROKE_HEX));
  const url = canvas.toDataURL('image/png');
  cache.set(key, url);
  return url;
}

export function invalidateThumbnail(key: string): void {
  cache.delete(key);
}
