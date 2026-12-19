import { deviceLayerLimit, historyBudgetBytes, memoryBudgetBytes } from '../engine/memory-budget';
import type { ColorDepth } from '../engine/renderer/gl-utils';

/**
 * This device's rough graphics-memory budget for one drawing (review F15),
 * from `navigator.deviceMemory` where the browser reports it (Chromium).
 */
export function deviceMemoryBudget(): number {
  return memoryBudgetBytes(reportedMemoryGb());
}

/** The undo memory budget for this device (iPad 9th gen fix, v0.252.5). */
export function deviceHistoryBudget(): number {
  return historyBudgetBytes(reportedMemoryGb(), isAppleMobile());
}

/** The most layers a drawing of this size and depth may have on this device
 *  (Procreate-style); null = no limit. See deviceLayerLimit. */
export function deviceLayerLimitFor(width: number, height: number, depth: ColorDepth): number | null {
  const longSide = typeof screen !== 'undefined' ? Math.max(screen.width, screen.height) : 0;
  return deviceLayerLimit(width, height, depth, {
    memoryGb: reportedMemoryGb(),
    appleMobile: isAppleMobile(),
    largeScreen: longSide >= 1366,
  });
}

function reportedMemoryGb(): number | undefined {
  return typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory : undefined;
}

/** iPhone, iPod, or iPad — including iPadOS Safari, which calls itself a Mac
 *  but has touch points. */
export function isAppleMobile(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent ?? '';
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1);
}
