/**
 * map-pool — `Promise.all(items.map(fn))` with at most `limit` in flight.
 * Results keep the input order; `onEach` runs as each one finishes.
 *
 * Used to decode a drawing's layers a few at a time on open: one at a time
 * left the decoder idle between layers, all at once would hold every layer's
 * decoded tiles in memory together (iPad has a hard cap on decoded images).
 */
export async function mapPool<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
  onEach?: (result: R, index: number) => void,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
      onEach?.(out[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
