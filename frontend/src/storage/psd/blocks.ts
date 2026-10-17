import type { Layer as AgLayer } from 'ag-psd';
import { infoHandlersMap } from 'ag-psd/dist-es/additionalInfo';
import { resourceHandlersMap } from 'ag-psd/dist-es/imageResources';
import { createReader } from 'ag-psd/dist-es/psdReader';
import { createWriter, getWriterBuffer } from 'ag-psd/dist-es/psdWriter';
import { toBlendMode } from 'ag-psd/dist-es/helpers';
import type { ImageResource, LayerRecord, PsdFile, TaggedBlock } from './model';
import { fromBinaryColor, readPhotoFilter } from './adjust-blocks';

/**
 * blocks — typed views of tagged blocks and image resources, borrowed from
 * ag-psd's per-block codecs while our own replace them feature by feature
 * (docs/psd-parity-spec.md, phases 3–7). Only the codecs are used: the file
 * structure is ours (read.ts / write.ts). Every call is guarded, so a block
 * ag-psd can't parse is simply not mapped — its bytes still go back as they
 * came.
 */

type Ctx = { width: number; height: number };

/** Decode a record's blocks into an ag-psd layer object (for psd-map / psd-effects). */
export function agLayerOf(record: LayerRecord, ctx: Ctx, nameFallback: string): AgLayer {
  const target: AgLayer & Record<string, unknown> = {
    name: nameFallback,
    top: record.top,
    left: record.left,
    bottom: record.bottom,
    right: record.right,
    blendMode: toBlendMode[record.blendKey] ?? 'normal',
    opacity: record.opacity / 255,
    clipping: record.clipping === 1,
    hidden: (record.flags & 0x02) !== 0,
  } as AgLayer & Record<string, unknown>;
  for (const b of record.blocks) readBlockInto(b, target, ctx);
  return target;
}

export function readBlockInto(b: TaggedBlock, target: object, ctx: Ctx): void {
  const handler = (infoHandlersMap as Record<string, { read: Function } | undefined>)[b.key];
  if (!handler) return;
  try {
    if (b.key === 'phfl') {
      const adjustment = readPhotoFilter(b.data);
      if (adjustment) (target as AgLayer).adjustment = adjustment;
      return;
    }
    const reader = createReader(b.data.buffer as ArrayBuffer, b.data.byteOffset, b.data.byteLength);
    const end = b.data.byteLength;
    handler.read(reader, target, () => end - reader.offset, { width: ctx.width, height: ctx.height }, {});
    // Gradient Map stops are binary colour records, not descriptors.
    const adj = (target as AgLayer).adjustment;
    if (b.key === 'grdm' && adj?.type === 'gradient map') {
      for (const s of adj.colorStops ?? []) s.color = fromBinaryColor(s.color);
    }
  } catch {
    /* unparsed: kept raw */
  }
}

/** Encode `key` from an ag-psd layer object (null when there is nothing to write). */
export function writeBlock(key: string, source: object, ctx: Ctx): TaggedBlock | null {
  const handler = (infoHandlersMap as Record<string, { has: Function; write: Function } | undefined>)[key];
  if (!handler || !handler.has(source)) return null;
  const writer = createWriter();
  handler.write(writer, source, { width: ctx.width, height: ctx.height }, {});
  const data = getWriterBuffer(writer);
  const bytes = new Uint8Array(data);
  // Photoshop pads layer block data to an even length (inside the length).
  const pad = bytes.byteLength % 2;
  return { sig: '8BIM', key, data: bytes, long: false, pad };
}

/** Typed image resources we read (resolution, guides, global light). */
export function readResources(file: PsdFile): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const res of file.resources) readResourceInto(res, out);
  return out;
}

function readResourceInto(res: ImageResource, target: Record<string, unknown>): void {
  const handler = (resourceHandlersMap as Record<number, { read: Function } | undefined>)[res.id];
  if (!handler || ![1005, 1032, 1037, 1049].includes(res.id)) return;
  try {
    const reader = createReader(res.data.buffer as ArrayBuffer, res.data.byteOffset, res.data.byteLength);
    const end = res.data.byteLength;
    handler.read(reader, target, () => end - reader.offset, {});
  } catch {
    /* kept raw */
  }
}

/** Encode image resource `id` from a typed object (null when nothing to write). */
export function writeResource(id: number, source: object): ImageResource | null {
  const handler = (resourceHandlersMap as Record<number, { has: Function; write: Function } | undefined>)[id];
  if (!handler || !handler.has(source)) return null;
  const writer = createWriter();
  handler.write(writer, source, {});
  return { sig: '8BIM', id, name: new Uint8Array([0, 0]), data: new Uint8Array(getWriterBuffer(writer)) };
}
