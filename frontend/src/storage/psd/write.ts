import { Writer } from './bytes';
import type { LayerInfo, PsdFile, TaggedBlock } from './model';

/**
 * write — the inverse of `readPsdFile`. Lengths are recomputed from the
 * content, so a changed layer needs no bookkeeping; an unchanged file comes
 * back byte for byte because the reader kept every padding run and tail.
 */

function writeBlocks(w: Writer, blocks: TaggedBlock[]): void {
  for (const b of blocks) {
    w.sig(b.sig);
    w.sig(b.key);
    const data = b.layerInfo ? layerInfoBody(b.layerInfo, w.psb) : b.data;
    w.len(b.long, data.byteLength);
    w.bytes(data);
    w.zeros(b.pad);
  }
}

export function writeLayerInfoBody(w: Writer, info: LayerInfo): void {
  const start = w.offset;
  w.i16(info.count);
  for (const l of info.layers) {
    w.i32(l.top);
    w.i32(l.left);
    w.i32(l.bottom);
    w.i32(l.right);
    w.u16(l.channels.length);
    for (const ch of l.channels) {
      w.i16(ch.id);
      w.len(true, ch.compression < 0 ? 0 : ch.data.byteLength + 2);
    }
    w.sig(l.blendSig);
    w.sig(l.blendKey);
    w.u8(l.opacity);
    w.u8(l.clipping);
    w.u8(l.flags);
    w.u8(l.filler);
    w.section(false, () => {
      w.u32(l.mask.byteLength);
      w.bytes(l.mask);
      w.u32(l.blendRanges.byteLength);
      w.bytes(l.blendRanges);
      w.bytes(l.name);
      writeBlocks(w, l.blocks);
      if (l.tail) w.bytes(l.tail);
    });
  }
  for (const l of info.layers) {
    for (const ch of l.channels) {
      if (ch.compression < 0) continue;
      w.u16(ch.compression);
      w.bytes(ch.data);
    }
  }
  if (info.trailing) w.bytes(info.trailing);
  else w.zeros((4 - ((w.offset - start) % 4)) % 4);
}

/** A layer info structure as bytes (for the 'Lr16' / 'Lr32' / 'Layr' blocks). */
function layerInfoBody(info: LayerInfo, psb: boolean): Uint8Array {
  const w = new Writer();
  w.psb = psb;
  writeLayerInfoBody(w, info);
  return w.result();
}

export function writePsdFile(file: PsdFile): Uint8Array {
  const w = new Writer(1 << 20);
  w.psb = file.header.version === 2;
  w.sig('8BPS');
  w.u16(file.header.version);
  w.zeros(6);
  w.u16(file.header.channels);
  w.u32(file.header.height);
  w.u32(file.header.width);
  w.u16(file.header.depth);
  w.u16(file.header.mode);

  w.u32(file.colorModeData.byteLength);
  w.bytes(file.colorModeData);

  w.section(false, () => {
    for (const res of file.resources) {
      w.sig(res.sig);
      w.u16(res.id);
      w.bytes(res.name);
      w.u32(res.data.byteLength);
      w.bytes(res.data);
      if (res.data.byteLength % 2) w.u8(0);
    }
  });

  if (!file.hasLmi) {
    w.len(true, 0);
  } else {
    w.section(true, () => {
      if (file.layerInfo) w.section(true, () => writeLayerInfoBody(w, file.layerInfo!));
      else w.len(true, 0);
      if (file.globalMask) {
        w.u32(file.globalMask.byteLength);
        w.bytes(file.globalMask);
      }
      writeBlocks(w, file.globalBlocks);
      w.bytes(file.lmiTrailing);
    });
  }

  if (file.merged) {
    w.u16(file.merged.compression);
    w.bytes(file.merged.data);
  }
  return w.result();
}
