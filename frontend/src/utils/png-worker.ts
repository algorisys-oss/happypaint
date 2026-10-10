import { encodePng } from './png-encode';

/** One PNG encode per message, off the main thread (png-pool.ts). */
self.onmessage = async (e: MessageEvent<{ id: number; rgba: Uint8ClampedArray; width: number; height: number }>) => {
  const { id, rgba, width, height } = e.data;
  try {
    const blob = await encodePng(rgba, width, height);
    (self as unknown as Worker).postMessage({ id, blob });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) });
  }
};
