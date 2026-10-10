/**
 * wet-extent — the arithmetic of shrinking a Live wet session's sim rect to a
 * measured wet extent (WetRenderer.requestExtent / takeExtent). Pure, so the
 * margins can be tested without a GL context.
 */

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * The sim rect after a measurement lands. `extent` held every non-zero texel
 * when it was requested (null: none); `stepsSince` steps have run since, each
 * able to spread state `reach` px further, and `fresh` holds the deposits
 * made since the request (the measurement can't see them). The result keeps
 * all of that, plus one more step of reach for the step about to run, and is
 * never larger than `bounds`. Nothing wet and nothing fresh collapses it to
 * the centre point; it regrows from there if paint lands.
 */
export function shrinkWetBounds(
  bounds: Box,
  extent: { x: number; y: number; width: number; height: number } | null,
  fresh: Box | null,
  stepsSince: number,
  reach: number,
): Box {
  let keep: Box | null = extent
    ? { minX: extent.x, minY: extent.y, maxX: extent.x + extent.width, maxY: extent.y + extent.height }
    : null;
  if (fresh) {
    keep = keep
      ? {
          minX: Math.min(keep.minX, fresh.minX),
          minY: Math.min(keep.minY, fresh.minY),
          maxX: Math.max(keep.maxX, fresh.maxX),
          maxY: Math.max(keep.maxY, fresh.maxY),
        }
      : { ...fresh };
  }
  if (!keep) {
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;
    return { minX: cx, minY: cy, maxX: cx, maxY: cy };
  }
  const pad = reach * (stepsSince + 1) + reach;
  return {
    minX: Math.max(bounds.minX, keep.minX - pad),
    minY: Math.max(bounds.minY, keep.minY - pad),
    maxX: Math.min(bounds.maxX, keep.maxX + pad),
    maxY: Math.min(bounds.maxY, keep.maxY + pad),
  };
}
