/**
 * Image Trace's worker (v0.249.0; `state/image-trace-action.ts` starts it).
 * `load` hands over the layer's pixels once; each `trace` runs
 * `traceImage` on them with its options and working-size cap, so moving a
 * slider never copies the picture again.
 */
import { traceImage, type TraceOptions } from './image-trace';

export type TraceRequest =
  | { kind: 'load'; rgba: Uint8ClampedArray; w: number; h: number }
  | { kind: 'trace'; id: number; opts: TraceOptions; maxPixels: number };

export type TraceReply =
  | { id: number; specs: import('../stroke/bezier-path').PathSpec[]; anchors: number; ms: number }
  | { id: number; error: string };

let image: { rgba: Uint8ClampedArray; w: number; h: number } | null = null;

self.onmessage = (e: MessageEvent<TraceRequest>) => {
  const m = e.data;
  if (m.kind === 'load') {
    image = { rgba: m.rgba, w: m.w, h: m.h };
    return;
  }
  const post = (r: TraceReply) => (self as unknown as Worker).postMessage(r);
  if (!image) return post({ id: m.id, error: 'no image' });
  try {
    const t0 = performance.now();
    const r = traceImage(image.rgba, image.w, image.h, m.opts, m.maxPixels);
    post({ id: m.id, specs: r.specs, anchors: r.anchors, ms: performance.now() - t0 });
  } catch (err) {
    post({ id: m.id, error: String(err) });
  }
};
