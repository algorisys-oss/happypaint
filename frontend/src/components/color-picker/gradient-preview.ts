import type { AdjustmentParams } from '../../engine/adjustments/adjustment-renderer';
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
