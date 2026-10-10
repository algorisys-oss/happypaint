import { encodePng } from './png-encode';

/**
 * png-pool — PNG encodes spread over a few workers. Deflate is the whole cost
 * of storing an imported PSD (~6 ms per 256² tile, ~2000 tiles for a big
 * file) and the browser runs it on the calling thread, so one page gets one
 * core; workers get one each. Falls back to encoding in place where workers
 * are unavailable (tests, old browsers).
 */

type Job = { resolve: (b: Blob) => void; reject: (e: Error) => void };

let workers: Worker[] | null = null;
let next = 0;
let seq = 0;
const jobs = new Map<number, Job>();

function pool(): Worker[] | null {
  if (workers) return workers;
  if (typeof Worker === 'undefined') return null;
  try {
    // Leave a couple of cores for the page; deflate scales with workers.
    const n = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 2));
    workers = Array.from({ length: n }, () => {
      const w = new Worker(new URL('./png-worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<{ id: number; blob?: Blob; error?: string }>) => {
        const job = jobs.get(e.data.id);
        if (!job) return;
        jobs.delete(e.data.id);
        if (e.data.blob) job.resolve(e.data.blob);
        else job.reject(new Error(e.data.error ?? 'PNG encode failed'));
      };
      return w;
    });
  } catch {
    workers = null;
  }
  return workers;
}

/** Encode in a worker (the pixels are transferred — don't reuse `rgba`). */
export function encodePngPooled(rgba: Uint8ClampedArray, width: number, height: number): Promise<Blob> {
  const ws = pool();
  if (!ws || ws.length === 0) return encodePng(rgba, width, height);
  const id = ++seq;
  const w = ws[next++ % ws.length];
  return new Promise<Blob>((resolve, reject) => {
    jobs.set(id, { resolve, reject });
    w.postMessage({ id, rgba, width, height }, [rgba.buffer]);
  });
}
