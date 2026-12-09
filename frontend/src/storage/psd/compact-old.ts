/**
 * Compact the PSD data of a drawing imported before v0.241.24, in the
 * background (v0.241.25). Those drawings kept every layer's Photoshop record
 * in full; this gives them what a new import stores (slim.ts), losslessly.
 *
 * Runs after the editor has opened the drawing, one job at a time in one
 * worker (compact-worker.ts). Each result is applied only if nothing changed
 * meanwhile: the engine swaps a record only while the layer still holds the
 * one that was compacted, and the stored shell is replaced only while it is
 * still the uncompacted one. The caller saves afterwards, which stores the
 * layers with their new records.
 */
import type { CompactJob, CompactReply } from './compact-job';
import type { StoredPsdDoc } from '../document-db';

export interface CompactOldInput {
  /** The drawing's stored shell; nothing is done without one. */
  shell: StoredPsdDoc | null;
  /** Layers whose records are still full (`PaintEngine.psdCompactTargets`). */
  targets: { id: string; raw: Blob; plain: boolean }[];
  /** Swap in a compacted record (`PaintEngine.replacePsdRecord`). */
  replaceRecord: (id: string, was: Blob, raw: Blob, slim: boolean) => boolean;
  /** Replace the stored shell (`replaceDocumentPsdShell`). */
  replaceShell: (wasSize: number, shell: Blob) => Promise<boolean>;
  /** False once the editor has moved to another drawing or closed: stop. */
  stillCurrent: () => boolean;
  /** Runs one job; default: a module worker, ended when done. */
  exec?: (job: CompactJob) => Promise<CompactReply>;
}

export interface CompactOldResult {
  /** Layer records swapped in. */
  records: number;
  /** Whether the shell was replaced. */
  shell: boolean;
  /** Bytes saved, records + shell. */
  saved: number;
}

/** One module worker, one job at a time. */
function workerExec(): { exec: (job: CompactJob) => Promise<CompactReply>; end: () => void } {
  const worker = new Worker(new URL('./compact-worker.ts', import.meta.url), { type: 'module' });
  let pending: { resolve: (r: CompactReply) => void; reject: (e: Error) => void } | null = null;
  worker.onmessage = (e: MessageEvent<CompactReply>) => {
    const p = pending;
    pending = null;
    p?.resolve(e.data);
  };
  worker.onerror = (e) => {
    const p = pending;
    pending = null;
    p?.reject(new Error(e?.message || 'PSD compaction worker failed'));
  };
  return {
    exec: (job) =>
      new Promise<CompactReply>((resolve, reject) => {
        pending = { resolve, reject };
        const transfer = job.kind === 'shell' ? [job.shell] : [job.raw];
        worker.postMessage(job, transfer);
      }),
    end: () => worker.terminate(),
  };
}

export async function compactOldPsdData(input: CompactOldInput): Promise<CompactOldResult> {
  const result: CompactOldResult = { records: 0, shell: false, saved: 0 };
  const { shell } = input;
  const needsShell = !!shell && !shell.compact;
  if (!shell || (!needsShell && input.targets.length === 0)) return result;
  const own = input.exec ? null : workerExec();
  const exec = input.exec ?? own!.exec;
  let id = 0;
  try {
    // The shell first: the worker reads the file's header from it, and its
    // merged image is the biggest single saving.
    const s = await exec({ id: ++id, kind: 'shell', shell: await shell.shell.arrayBuffer() });
    if ('error' in s) throw new Error(s.error);
    if (!input.stillCurrent()) return result;
    if (needsShell && s.kind === 'shell' && s.shell) {
      const next = new Blob([s.shell]);
      if (await input.replaceShell(shell.shell.size, next)) {
        result.shell = true;
        result.saved += shell.shell.size - next.size;
      }
    }
    for (const t of input.targets) {
      if (!input.stillCurrent()) break;
      const r = await exec({ id: ++id, kind: 'record', raw: await t.raw.arrayBuffer(), plain: t.plain });
      if ('error' in r) throw new Error(r.error);
      if (r.kind !== 'record' || !r.raw || !input.stillCurrent()) continue;
      const next = new Blob([r.raw]);
      if (input.replaceRecord(t.id, t.raw, next, r.slim)) {
        result.records++;
        result.saved += t.raw.size - next.size;
      }
    }
    return result;
  } finally {
    own?.end();
  }
}
