import { createSignal } from 'solid-js';
import type { AdjustmentParams } from '../../engine/adjustments/adjustment-renderer';
import { patternPixels, type PatternId } from '../../utils/patterns';
import { reverseStops, sampleStops, shapeT, type GradientPoint, type GradientShape, type ResolvedStop } from '../../utils/gradient';

/**
 * Draw a gradient into a 2D canvas on the CPU with `shapeT` / `sampleStops`,
 * the shader's twin, so a thumbnail shows exactly what the GPU paints.
 * Straight alpha: put a checkerboard behind the canvas to show transparency.
 * Small sizes only (thumbnails, stop bars): it is a per-pixel JS loop.
 */
export function drawGradientImage(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  shape: GradientShape,
  stops: readonly ResolvedStop[],
  a: GradientPoint,
  b: GradientPoint,
): void {
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = sampleStops(stops, shapeT(shape, { x: x + 0.5, y: y + 0.5 }, a, b));
      const i = (y * w + x) * 4;
      img.data[i] = c[0] * 255;
      img.data[i + 1] = c[1] * 255;
      img.data[i + 2] = c[2] * 255;
      img.data[i + 3] = c[3] * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

/** A Gradient fill layer's thumbnail: its own ramp, scaled to the thumbnail. */
export function drawGradientFillThumb(ctx: CanvasRenderingContext2D, w: number, h: number, p: AdjustmentParams): void {
  const raw = p.fillStops ?? [];
  const stops = p.gradReverse ? reverseStops(raw) : raw;
  drawGradientImage(
    ctx, w, h, p.gradShape ?? 'linear', stops,
    { x: (p.gradAX ?? 0.5) * w, y: (p.gradAY ?? 0) * h },
    { x: (p.gradBX ?? 0.5) * w, y: (p.gradBY ?? 1) * h },
  );
}

/**
 * Any fill layer's thumbnail (v0.191.0): the gradient's ramp, the solid
 * colour, or the pattern tiled at thumbnail scale. False when the kind has no
 * thumbnail of its own (the caller then draws the layer's pixels).
 */
export function drawFillThumb(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  kind: string | undefined,
  p: AdjustmentParams,
  /** The document's width, so a pattern tiles at the thumbnail's scale. */
  docW = w,
): boolean {
  if (kind === 'gradient-fill') {
    drawGradientFillThumb(ctx, w, h, p);
    return true;
  }
  if (kind === 'pattern-fill') {
    drawPatternFillThumb(ctx, w, h, p, docW);
    return true;
  }
  if (kind === 'solid-fill') {
    const c = p.fillColor ?? [0, 0, 0];
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = `rgb(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)})`;
    ctx.fillRect(0, 0, w, h);
    return true;
  }
  return false;
}

// ── Pattern tiles for the UI (thumbnails, the pattern picker) ──

/** A built-in pattern's tile as a canvas, in its two colours. */
export function builtinTileCanvas(id: PatternId, a: [number, number, number], b: [number, number, number]): HTMLCanvasElement {
  const t = patternPixels(id, a, b);
  const c = document.createElement('canvas');
  c.width = t.width;
  c.height = t.height;
  c.getContext('2d')?.putImageData(new ImageData(t.data, t.width, t.height), 0, 0);
  return c;
}

// Imported tiles decode asynchronously; reading `imageVersion` inside an
// effect makes it redraw once they arrive.
const images = new Map<string, HTMLImageElement>();
const [imageVersion, setImageVersion] = createSignal(0);

/** The tile to draw for these params, or null while an imported one loads. */
export function patternTileSource(p: AdjustmentParams): CanvasImageSource | null {
  void imageVersion();
  if (!p.patternImage) return builtinTileCanvas(p.patternId ?? 'checker', p.patternColorA ?? [0, 0, 0], p.patternColorB ?? [1, 1, 1]);
  let img = images.get(p.patternImage);
  if (!img) {
    img = new Image();
    img.onload = () => setImageVersion((v) => v + 1);
    img.src = p.patternImage;
    images.set(p.patternImage, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

/** A Pattern fill's thumbnail: its tiles at the thumbnail's scale, with the
 *  layer's angle and origin (the shader's conventions). */
export function drawPatternFillThumb(ctx: CanvasRenderingContext2D, w: number, h: number, p: AdjustmentParams, docW: number): void {
  ctx.clearRect(0, 0, w, h);
  const tile = patternTileSource(p);
  if (!tile) return;
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) return;
  const k = Math.max(0.02, (p.patternScale ?? 1) * (w / Math.max(1, docW)));
  const ang = ((p.patternAngle ?? 0) * Math.PI) / 180;
  // The shader samples rot(+angle)·d, which shows the tiles turned the other
  // way on a y-down canvas — so the canvas transform turns by −angle.
  pattern.setTransform(new DOMMatrix().translate((p.patternOffX ?? 0) * w, (p.patternOffY ?? 0) * h).rotate((-ang * 180) / Math.PI).scale(k));
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, w, h);
}
