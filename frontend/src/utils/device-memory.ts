import { historyBudgetBytes, memoryBudgetBytes } from '../engine/memory-budget';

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
