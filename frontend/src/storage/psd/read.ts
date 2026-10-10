import { padTo, PsdFormatError, Reader } from './bytes';
import {
  type ChannelData,
  type ImageResource,
  LAYER_INFO_KEYS,
  type LayerInfo,
  type LayerRecord,
  LONG_KEYS,
  type PsdFile,
  type PsdHeader,
  type TaggedBlock,
} from './model';

/**
 * read — parse a PSD / PSB into a `PsdFile` without decoding any pixels.
 * Channel data stays compressed and every byte the format leaves to the
 * writer (padding, unused tails) is kept, so `writePsdFile` can reproduce the
 * file exactly. Decoding is `channels.ts`.
 */

const isBlockSig = (r: Reader, at: number): boolean => {
  if (at + 4 > r.length) return false;
  const b = r.bytes;
  return b[at] === 0x38 && b[at + 1] === 0x42 && ((b[at + 2] === 0x49 && b[at + 3] === 0x4d) || (b[at + 2] === 0x36 && b[at + 3] === 0x34));
};

/**
 * Tagged blocks run from `r.offset` to `end`. Writers pad a block's data to 2
 * or 4 bytes, and some count the padding in the length while others don't, so
 * the padding after each block is found by looking for the next signature.
 */
function readBlocks(r: Reader, end: number): TaggedBlock[] {
  const out: TaggedBlock[] = [];
  while (r.offset + 12 <= end && isBlockSig(r, r.offset)) {
    const sig = r.sig();
    const key = r.sig();
    const long = r.psb && LONG_KEYS.has(key);
    const n = r.len(long);
    if (r.offset + n > end) throw new PsdFormatError(`Block '${key}' runs past its section`);
    const data = r.take(n);
    let pad = 0;
    for (let p = 0; p <= 3; p++) {
      const at = r.offset + p;
      if (at === end || isBlockSig(r, at)) {
        pad = p;
        break;
      }
      if (at >= end || r.bytes[at] !== 0) break;
    }
    r.skip(pad);
    const block: TaggedBlock = { sig, key, data, long, pad };
    if (LAYER_INFO_KEYS.has(key) && data.byteLength > 0) {
      const sub = new Reader(data);
      sub.psb = r.psb;
      block.layerInfo = readLayerInfoBody(sub, data.byteLength);
    }
    out.push(block);
  }
  return out;
}

function readRecord(r: Reader): { record: LayerRecord; lengths: number[] } {
  const top = r.i32();
  const left = r.i32();
  const bottom = r.i32();
  const right = r.i32();
  const nch = r.u16();
  if (nch > 56) throw new PsdFormatError(`A layer has ${nch} channels`);
  const ids: number[] = [];
  const lengths: number[] = [];
  for (let i = 0; i < nch; i++) {
    ids.push(r.i16());
    lengths.push(r.len(true));
  }
  const blendSig = r.sig();
  if (blendSig !== '8BIM') throw new PsdFormatError('Bad layer blend signature');
  const blendKey = r.sig();
  const opacity = r.u8();
  const clipping = r.u8();
  const flags = r.u8();
  const filler = r.u8();
  const extraLen = r.u32();
  const extraEnd = r.offset + extraLen;
  const mask = r.take(r.u32());
  const blendRanges = r.take(r.u32());
  const nameLen = r.bytes[r.offset];
  const name = r.take(Math.min(padTo(1 + nameLen, 4), extraEnd - r.offset));
  const blocks = readBlocks(r, extraEnd);
  const tail = r.take(extraEnd - r.offset);
  const record: LayerRecord = {
    top, left, bottom, right,
    channels: ids.map((id) => ({ id, compression: 0, data: new Uint8Array(0) })),
    blendSig, blendKey, opacity, clipping, flags, filler, mask, blendRanges, name, blocks,
    ...(tail.byteLength ? { tail } : {}),
  };
  return { record, lengths };
}

/** A layer info structure (count, records, channel data) up to `end`. */
export function readLayerInfoBody(r: Reader, end: number): LayerInfo {
  const count = r.i16();
  const n = Math.abs(count);
  const recs: { record: LayerRecord; lengths: number[] }[] = [];
  for (let i = 0; i < n; i++) recs.push(readRecord(r));
  for (const { record, lengths } of recs) {
    record.channels.forEach((ch: ChannelData, i) => {
      const len = lengths[i];
      if (len < 2) {
        ch.compression = -1; // nothing stored, not even the compression field
        r.skip(len);
        return;
      }
      ch.compression = r.u16();
      ch.data = r.take(len - 2);
    });
  }
  const trailing = r.take(Math.max(0, end - r.offset));
  return { count, layers: recs.map((x) => x.record), trailing };
}

export function readPsdFile(buffer: ArrayBuffer | Uint8Array): PsdFile {
  const r = new Reader(buffer);
  if (r.sig() !== '8BPS') throw new PsdFormatError('Not a Photoshop file');
  const version = r.u16();
  if (version !== 1 && version !== 2) throw new PsdFormatError(`Unknown PSD version ${version}`);
  r.psb = version === 2;
  r.skip(6);
  const header: PsdHeader = {
    version: version as 1 | 2,
    channels: r.u16(),
    height: r.u32(),
    width: r.u32(),
    depth: r.u16(),
    mode: r.u16(),
  };
  if (![1, 8, 16, 32].includes(header.depth)) throw new PsdFormatError(`Unsupported depth ${header.depth}`);

  const colorModeData = r.take(r.u32());

  const resources: ImageResource[] = [];
  const resLen = r.u32();
  const resEnd = r.offset + resLen;
  while (r.offset + 12 <= resEnd) {
    const sig = r.sig();
    const id = r.u16();
    const nameLen = r.bytes[r.offset];
    const name = r.take(padTo(1 + nameLen, 2));
    const size = r.u32();
    const data = r.take(size);
    if (size % 2 && r.offset < resEnd) r.skip(1);
    resources.push({ sig, id, name, data });
  }
  r.offset = resEnd;

  let layerInfo: LayerInfo | null = null;
  let globalMask: Uint8Array | null = null;
  let globalBlocks: TaggedBlock[] = [];
  let lmiTrailing: Uint8Array = new Uint8Array(0);
  const lmiLen = r.len(true);
  const lmiEnd = r.offset + lmiLen;
  if (lmiLen > 0) {
    const liLen = r.len(true);
    const liEnd = r.offset + liLen;
    if (liLen > 0) layerInfo = readLayerInfoBody(r, liEnd);
    r.offset = liEnd;
    if (r.offset + 4 <= lmiEnd) globalMask = r.take(r.u32());
    globalBlocks = readBlocks(r, lmiEnd);
    lmiTrailing = r.take(lmiEnd - r.offset);
  }
  r.offset = lmiEnd;

  const merged = r.offset + 2 <= r.length ? { compression: r.u16(), data: r.take(r.length - r.offset) } : null;
  return { header, colorModeData, resources, layerInfo, hasLmi: lmiLen > 0, globalMask, globalBlocks, lmiTrailing, merged };
}
