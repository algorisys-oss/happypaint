import { encodePng } from './png-encode';

/**
 * png-pool — PNG encodes spread over a few workers. Deflate is the whole cost
 * of storing an imported PSD (~6 ms per 256² tile, ~2000 tiles for a big
 * file) and the browser runs it on the calling thread, so one page gets one
 * core; workers get one each. Falls back to encoding in place where workers
 * are unavailable (tests, old browsers) — or once one has failed.
 *
 * A worker that fails to load, throws, or gets a message it can't read used to
 * leave its jobs waiting forever (only `onmessage` was handled), so an import
 * hung with no error (review F17). Now those jobs reject, and the pool stops
 * using workers for the rest of the session.
 */

type Job = { resolve: (b: Blob | Uint8Array) => void; reject: (e: Error) => void };

/** What the pool needs from a worker (a real `Worker` fits). */
export interface PoolWorker {
  onmessage: ((e: MessageEvent) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  onmessageerror: ((e: MessageEvent) => void) | null;
  postMessage(msg: unknown, transfer: Transferable[]): void;
  terminate(): void;
}

export interface PngPool {
  encode(rgba: Uint8ClampedArray, width: number, height: number): Promise<Blob>;
  /** zlib deflate in a worker (PSD ZIP channels, storage/psd/slim.ts). */
  deflate(bytes: Uint8Array): Promise<Uint8Array>;
}

export function createPngPool(
  makeWorkers: () => PoolWorker[] | null,
  fallback: (rgba: Uint8ClampedArray, width: number, height: number) => Promise<Blob>,
  deflateFallback: (bytes: Uint8Array) => Promise<Uint8Array> = () => Promise.reject(new Error('no deflate fallback')),
): PngPool {
  let workers: PoolWorker[] | null = null;
  let broken = false;
  let next = 0;
  let seq = 0;
  /** Pending jobs, by worker, so a failing worker fails exactly its own. */
  const jobs = new Map<PoolWorker, Map<number, Job>>();

  const fail = (reason: string) => {
    if (broken) return;
    broken = true;
    console.warn(`[png-pool] ${reason} — encoding on the page from now on`);
    for (const [w, pending] of jobs) {
      for (const job of pending.values()) job.reject(new Error(`PNG worker failed: ${reason}`));
      pending.clear();
      try {
        w.terminate();
      } catch {
        /* already gone */
      }
    }
    jobs.clear();
    workers = null;
  };

  const pool = (): PoolWorker[] | null => {
    if (broken) return null;
    if (workers) return workers;
    try {
      workers = makeWorkers();
    } catch {
      workers = null;
    }
    for (const w of workers ?? []) {
      const pending = new Map<number, Job>();
      jobs.set(w, pending);
      w.onmessage = (e: MessageEvent<{ id: number; blob?: Blob; bytes?: Uint8Array; error?: string }>) => {
        const job = pending.get(e.data?.id);
        if (!job) return;
        pending.delete(e.data.id);
        if (e.data.blob) job.resolve(e.data.blob);
        else if (e.data.bytes) job.resolve(e.data.bytes);
        else job.reject(new Error(e.data.error ?? 'PNG encode failed'));
      };
      w.onerror = (e) => fail(e?.message || 'worker error');
      w.onmessageerror = () => fail('unreadable worker message');
    }
    return workers;
  };

  const post = <T,>(msg: Record<string, unknown>, transfer: Transferable[], ws: PoolWorker[]): Promise<T> => {
    const id = ++seq;
    // The least busy worker (ties in turn): a long job — a whole merged image
    // — must not hold up the short ones that would queue behind it.
    let w = ws[next++ % ws.length];
    for (const c of ws) if ((jobs.get(c)?.size ?? 0) < (jobs.get(w)?.size ?? 0)) w = c;
    return new Promise<T>((resolve, reject) => {
      jobs.get(w)?.set(id, { resolve: resolve as (v: Blob | Uint8Array) => void, reject });
      try {
        w.postMessage({ id, ...msg }, transfer);
      } catch (err) {
        jobs.get(w)?.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  };

  return {
    encode(rgba, width, height) {
      const ws = pool();
      if (!ws || ws.length === 0) return fallback(rgba, width, height);
      return post<Blob>({ rgba, width, height }, [rgba.buffer], ws);
    },
    deflate(bytes) {
      const ws = pool();
      if (!ws || ws.length === 0) return deflateFallback(bytes);
      return post<Uint8Array>({ deflate: bytes }, [bytes.buffer], ws);
    },
  };
}

const browserPool = createPngPool(() => {
  if (typeof Worker === 'undefined') return null;
  // Leave a couple of cores for the page; deflate scales with workers.
  const n = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 2));
  return Array.from({ length: n }, () => new Worker(new URL('./png-worker.ts', import.meta.url), { type: 'module' }));
}, encodePng, deflateHere);

/** Deflate on this thread (no workers). */
async function deflateHere(bytes: Uint8Array): Promise<Uint8Array> {
  const out = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/**
 * Deflates get their own workers (up to four): one is a whole merged image
 * (seconds), and in the PNG pool it held up every tile queued behind it.
 */
const zipPool = createPngPool(() => {
  if (typeof Worker === 'undefined') return null;
  const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) >> 1));
  return Array.from({ length: n }, () => new Worker(new URL('./png-worker.ts', import.meta.url), { type: 'module' }));
}, encodePng, deflateHere);

/** zlib deflate in a worker (the bytes are transferred — don't reuse them). */
export function deflatePooled(bytes: Uint8Array): Promise<Uint8Array> {
  return zipPool.deflate(bytes);
}

/** Encode in a worker (the pixels are transferred — don't reuse `rgba`). */
export function encodePngPooled(rgba: Uint8ClampedArray, width: number, height: number): Promise<Blob> {
  return browserPool.encode(rgba, width, height);
}
