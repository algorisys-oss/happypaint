/**
 * Stores a drawing's PSD data compactly after the fact (v0.241.25): drawings
 * imported before v0.241.24 kept every record in full. Same rules as a new
 * import (slim.ts): a plain layer whose pixels our tiles hold exactly drops
 * Photoshop's copy; other 8-bit channels and the merged image become ZIP.
 *
 * Off the main thread: decoding one big layer to check it takes ~0.5 s, and
 * this runs while the artist draws. One job at a time; the shell first (its
 * header decides what a record may become).
 */
import { decodeLayer } from './channels';
import { decodeRecords, encodeRecords } from './layer-raw';
import type { PsdFile } from './model';
import { readPsdFile } from './read';
import { canSlim, compactMerged, compactRecord, slimRecord } from './slim';
import { writePsdFile } from './write';

export type CompactJob =
  | { id: number; kind: 'shell'; shell: ArrayBuffer }
  /** `plain`: a raster layer whose pixels came from decoding this record. */
  | { id: number; kind: 'record'; raw: ArrayBuffer; plain: boolean };

export type CompactReply =
  | { id: number; kind: 'shell'; shell: ArrayBuffer | null }
  | { id: number; kind: 'record'; raw: ArrayBuffer | null; slim: boolean }
  | { id: number; error: string };

/** The worker's state and steps, as a plain object (tests run it in-process). */
export function createCompactor(): {
  run(job: CompactJob): Promise<CompactReply>;
} {
  let file: PsdFile | null = null;

  async function run(job: CompactJob): Promise<CompactReply> {
    if (job.kind === 'shell') {
      file = readPsdFile(new Uint8Array(job.shell));
      const compacted = await compactMerged(file);
      if (compacted === file) return { id: job.id, kind: 'shell', shell: null };
      const bytes = writePsdFile(compacted);
      return {
        id: job.id,
        kind: 'shell',
        shell: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
      };
    }
    if (!file) throw new Error('compact-worker: no shell yet');
    const { records, psb } = decodeRecords(new Uint8Array(job.raw));
    // Groups carry two records (and no pixels); 16/32-bit records stay as they are.
    if (records.length !== 1 || file.header.depth !== 8) return { id: job.id, kind: 'record', raw: null, slim: false };
    const rec = records[0];
    const rgba = job.plain ? ((await decodeLayer(file, rec))?.data ?? null) : null;
    const slim = canSlim(file, rec, rgba);
    const kept = slim ? slimRecord(rec) : await compactRecord(rec, psb);
    const bytes = encodeRecords([kept], psb);
    // Nothing gained (every channel small, or ZIP no smaller): leave it.
    if (!slim && bytes.byteLength >= job.raw.byteLength) return { id: job.id, kind: 'record', raw: null, slim: false };
    return {
      id: job.id,
      kind: 'record',
      raw: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
      slim,
    };
  }
  return { run };
}
