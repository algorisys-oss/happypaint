import { memoryBudgetBytes } from '../engine/memory-budget';

/**
 * This device's rough graphics-memory budget for one drawing (review F15),
 * from `navigator.deviceMemory` where the browser reports it (Chromium).
 */
export function deviceMemoryBudget(): number {
  const gb = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory : undefined;
  return memoryBudgetBytes(gb);
}
