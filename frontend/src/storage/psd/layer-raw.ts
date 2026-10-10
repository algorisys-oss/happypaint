import { PsdFormatError, Reader, Writer } from './bytes';
import type { LayerRecord } from './model';
import { readLayerInfoBody } from './read';
import { writeLayerInfoBody } from './write';

/**
 * layer-raw — a layer's original PSD record(s) as bytes, for `psd.raw` on a
 * stored node (engine/psd-meta.ts). It is a layer-info structure holding just
 * those records and their channel data, after a 1-byte flag (1 = PSB lengths).
 * A group stores two records: its end marker and its folder record, in file
 * order.
 */

export function encodeRecords(records: LayerRecord[], psb: boolean): Uint8Array {
  const w = new Writer();
  w.psb = psb;
  w.u8(psb ? 1 : 0);
  writeLayerInfoBody(w, { count: records.length, layers: records, trailing: new Uint8Array(0) });
  return w.result();
}

export function decodeRecords(bytes: Uint8Array): { records: LayerRecord[]; psb: boolean } {
  if (bytes.byteLength < 3) throw new PsdFormatError('Empty layer record');
  const r = new Reader(bytes);
  r.psb = r.u8() === 1;
  const info = readLayerInfoBody(r, bytes.byteLength);
  return { records: info.layers, psb: r.psb };
}

export async function recordsFromBlob(blob: Blob): Promise<{ records: LayerRecord[]; psb: boolean }> {
  if (blob.size === 0) return { records: [], psb: false }; // the merged image (import.ts)
  return decodeRecords(new Uint8Array(await blob.arrayBuffer()));
}
