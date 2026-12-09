import { encodePng } from './png-encode';

/** zlib deflate (the PSD ZIP format; storage/psd/compression.ts). */
async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const out = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/** One PNG encode, or one deflate (v0.241.24), per message, off the main thread (png-pool.ts). */
self.onmessage = async (
  e: MessageEvent<{ id: number; rgba: Uint8ClampedArray; width: number; height: number } | { id: number; deflate: Uint8Array }>,
) => {
  const { id } = e.data;
  try {
    if ('deflate' in e.data) {
      const bytes = await deflate(e.data.deflate);
      (self as unknown as Worker).postMessage({ id, bytes }, [bytes.buffer]);
      return;
    }
    const { rgba, width, height } = e.data;
    const blob = await encodePng(rgba, width, height);
    (self as unknown as Worker).postMessage({ id, blob });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) });
  }
};
