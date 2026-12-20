import { createSignal } from 'solid-js';
import { TRACE_DEFAULTS, TRACE_MAX_PIXELS, traceImage, type TraceOptions } from '../engine/vector/image-trace';
import type { TraceReply, TraceRequest } from '../engine/vector/image-trace-worker';
import type { PathSpec } from '../engine/stroke/bezier-path';
import { requireFeature } from './features';
import {
  addPathObjects,
  batchHistory,
  createVectorLayer,
  documentState,
  findLayerMeta,
  layerStraightPixels,
  setActiveLayer,
  setLayerProps,
} from './document-store';
import { flashNotice } from './ui-store';

/**
 * Layer ▸ Image Trace… (vector parity Phase 7, v0.249.0): a paint layer's
 * pixels become filled shapes on a new vector layer just above it, in one
 * undo step. The tracing is `engine/vector/image-trace.ts`, run in a worker
 * (`image-trace-worker.ts`) so the dialog's preview never blocks the page.
 * The paint layer is left as it was.
 */

export interface TraceSession {
  layerId: string;
  name: string;
  /** Document size. */
  w: number;
  h: number;
  /** The layer's pixels, scaled down for the dialog's "original" view. */
  original: HTMLCanvasElement | null;
}

const [session, setSession] = createSignal<TraceSession | null>(null);
/** The open Image Trace dialog's layer; null when closed. */
export const imageTraceSession = session;

/** Pixels the preview traces at most (the real trace uses TRACE_MAX_PIXELS). */
export const PREVIEW_MAX_PIXELS = 640 * 640;

const OPTIONS_KEY = 'happypaint:image-trace';

export function loadTraceOptions(): TraceOptions {
  try {
    const raw = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? 'null');
    if (raw && typeof raw === 'object') return { ...TRACE_DEFAULTS, ...raw };
  } catch {
    /* fall through */
  }
  return { ...TRACE_DEFAULTS };
}

export function saveTraceOptions(o: TraceOptions): void {
  try {
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(o));
  } catch {
    /* non-fatal */
  }
}

// ── The worker (or, without workers, the main thread) ──

let worker: Worker | null = null;
/** Without a worker: the pixels, traced on the main thread. */
let local: { rgba: Uint8ClampedArray; w: number; h: number } | null = null;
let seq = 0;
const waiting = new Map<number, (r: TraceReply) => void>();

function startWorker(rgba: Uint8ClampedArray, w: number, h: number): void {
  stopWorker();
  try {
    worker = new Worker(new URL('../engine/vector/image-trace-worker.ts', import.meta.url), { type: 'module' });
  } catch {
    worker = null;
  }
  if (!worker) {
    local = { rgba, w, h };
    return;
  }
  worker.onmessage = (e: MessageEvent<TraceReply>) => {
    const done = waiting.get(e.data.id);
    waiting.delete(e.data.id);
    done?.(e.data);
  };
  worker.onerror = (e) => {
    for (const [id, done] of waiting) done({ id, error: e?.message || 'Image Trace worker failed' });
    waiting.clear();
  };
  const msg: TraceRequest = { kind: 'load', rgba, w, h };
  worker.postMessage(msg, [rgba.buffer]);
}

function stopWorker(): void {
  worker?.terminate();
  worker = null;
  local = null;
  for (const [id, done] of waiting) done({ id, error: 'closed' });
  waiting.clear();
}

/** Trace the open session's pixels. */
export function runTrace(opts: TraceOptions, maxPixels: number): Promise<TraceReply> {
  const id = ++seq;
  if (worker) {
    return new Promise((resolve) => {
      waiting.set(id, resolve);
      const msg: TraceRequest = { kind: 'trace', id, opts, maxPixels };
      worker!.postMessage(msg);
    });
  }
  return new Promise((resolve) =>
    setTimeout(() => {
      if (!local) return resolve({ id, error: 'closed' });
      try {
        const t0 = performance.now();
        const r = traceImage(local.rgba, local.w, local.h, opts, maxPixels);
        resolve({ id, specs: r.specs, anchors: r.anchors, ms: performance.now() - t0 });
      } catch (err) {
        resolve({ id, error: String(err) });
      }
    }, 0),
  );
}

/** A plain paint layer (not a group, text, vector or adjustment layer). */
function traceable(id: string | null): boolean {
  const m = id ? findLayerMeta(id) : null;
  return !!m && m.kind === 'layer' && !m.texts && !m.paths && !m.adjustmentKind;
}

function originalView(rgba: Uint8ClampedArray, w: number, h: number): HTMLCanvasElement | null {
  try {
    const full = document.createElement('canvas');
    full.width = w;
    full.height = h;
    full.getContext('2d')!.putImageData(new ImageData(rgba, w, h), 0, 0);
    const k = Math.min(1, 640 / Math.max(w, h));
    const small = document.createElement('canvas');
    small.width = Math.max(1, Math.round(w * k));
    small.height = Math.max(1, Math.round(h * k));
    const ctx = small.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(full, 0, 0, small.width, small.height);
    return small;
  } catch {
    return null;
  }
}

/** Open Image Trace on a paint layer (default: the active one). */
export function openImageTrace(layerId: string | null = documentState.activeLayerId): boolean {
  if (!requireFeature('vector-layers')) return false;
  if (!layerId || !traceable(layerId)) {
    flashNotice('Image Trace works on a paint layer — select one with a picture on it', 3000);
    return false;
  }
  const rgba = layerStraightPixels(layerId);
  const w = documentState.docWidth;
  const h = documentState.docHeight;
  if (!rgba || rgba.length !== w * h * 4) {
    flashNotice('Could not read that layer', 2500);
    return false;
  }
  let any = false;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] >= 128) {
      any = true;
      break;
    }
  }
  if (!any) {
    flashNotice('That layer is empty — nothing to trace', 2500);
    return false;
  }
  const original = originalView(rgba, w, h); // before the pixels go to the worker
  startWorker(rgba, w, h);
  setSession({ layerId, name: findLayerMeta(layerId)!.name, w, h, original });
  return true;
}

export function closeImageTrace(): void {
  stopWorker();
  setSession(null);
}

/** Put traced shapes on a new vector layer above the traced one (one undo step). */
export function placeTrace(layerId: string, name: string, specs: readonly PathSpec[]): string | null {
  if (!specs.length) return null;
  let id: string | null = null;
  batchHistory(() => {
    if (findLayerMeta(layerId)) setActiveLayer(layerId);
    id = createVectorLayer();
    if (!id) return;
    setLayerProps(id, { name: `${name} (traced)` });
    addPathObjects(id, specs as PathSpec[]);
  });
  return id;
}

/** Trace at full working size and place the result; false if it failed. */
export async function commitImageTrace(opts: TraceOptions): Promise<boolean> {
  const s = session();
  if (!s) return false;
  saveTraceOptions(opts);
  const r = await runTrace(opts, TRACE_MAX_PIXELS);
  if (session() !== s) return false; // closed meanwhile
  if ('error' in r) {
    flashNotice(`Image Trace failed: ${r.error}`, 3500);
    return false;
  }
  if (!r.specs.length) {
    flashNotice(opts.mode === 'centerline' ? 'No ink lines found — try a higher threshold' : 'Nothing traced — try fewer colours, a different threshold, or turn off Ignore white', 3500);
    return false;
  }
  const id = placeTrace(s.layerId, s.name, r.specs);
  closeImageTrace();
  const what = opts.mode === 'centerline' ? 'line' : 'shape';
  if (id) flashNotice(`Traced ${r.specs.length} ${what}${r.specs.length === 1 ? '' : 's'} (${r.anchors} points) onto a new vector layer`, 3000);
  return !!id;
}
