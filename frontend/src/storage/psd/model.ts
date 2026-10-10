/**
 * model — a PSD / PSB file as the container stores it (Adobe Photoshop File
 * Formats Specification), kept close enough to the bytes that writing an
 * unchanged file back gives the same file: channel data stays compressed as
 * it was, names stay as their padded Pascal bytes, and every padding run the
 * reader skipped is remembered.
 */

export const ColorMode = {
  Bitmap: 0,
  Grayscale: 1,
  Indexed: 2,
  RGB: 3,
  CMYK: 4,
  Multichannel: 7,
  Duotone: 8,
  Lab: 9,
} as const;

export interface PsdHeader {
  /** 1 = PSD, 2 = PSB (large document). */
  version: 1 | 2;
  channels: number;
  height: number;
  width: number;
  /** Bits per channel: 1, 8, 16 or 32. */
  depth: number;
  mode: number;
}

export interface ImageResource {
  /** Usually '8BIM'. */
  sig: string;
  id: number;
  /** The Pascal-string name as stored, padding included. */
  name: Uint8Array;
  data: Uint8Array;
}

export interface TaggedBlock {
  sig: string;
  key: string;
  data: Uint8Array;
  /** The length field was 8 bytes (PSB long keys). */
  long: boolean;
  /** Zero bytes after the data that the length did not count. */
  pad: number;
  /** For 'Lr16' / 'Lr32' / 'Layr': the layer info it holds, parsed. */
  layerInfo?: LayerInfo;
}

export interface ChannelData {
  /** 0.. = colour channels, -1 transparency, -2 user mask, -3 real user mask. */
  id: number;
  compression: number;
  /** The stored bytes after the compression field. */
  data: Uint8Array;
}

export interface LayerRecord {
  top: number;
  left: number;
  bottom: number;
  right: number;
  channels: ChannelData[];
  blendSig: string;
  blendKey: string;
  opacity: number;
  clipping: number;
  flags: number;
  filler: number;
  /** Layer mask / adjustment layer data, without its length. */
  mask: Uint8Array;
  /** Layer blending ranges ("Blend If"), without its length. */
  blendRanges: Uint8Array;
  /** The Pascal name as stored (padded to 4). The Unicode name is in 'luni'. */
  name: Uint8Array;
  blocks: TaggedBlock[];
  /** Bytes at the end of the record's extra data that no block claimed. */
  tail?: Uint8Array;
}

export interface LayerInfo {
  /** Negative when the first alpha channel of the merged image is its transparency. */
  count: number;
  layers: LayerRecord[];
  /** Bytes after the channel data inside the section (padding). Absent for a
   *  section we built: the writer pads it to a multiple of 4, as Photoshop does. */
  trailing?: Uint8Array;
}

export interface PsdFile {
  header: PsdHeader;
  colorModeData: Uint8Array;
  resources: ImageResource[];
  /** Null when the layer info section is empty (16 / 32-bit files keep layers in a global block). */
  layerInfo: LayerInfo | null;
  /** False when the layer-and-mask section has length 0 (nothing in it at all). */
  hasLmi: boolean;
  /** Global layer mask info, without its length; null when the section ends before it. */
  globalMask: Uint8Array | null;
  globalBlocks: TaggedBlock[];
  /** Bytes at the end of the layer-and-mask section that nothing claimed. */
  lmiTrailing: Uint8Array;
  /** The merged (composite) image: compression and its data. */
  merged: { compression: number; data: Uint8Array } | null;
}

/** Keys whose length is 8 bytes in a PSB file. */
export const LONG_KEYS = new Set([
  'LMsk', 'Lr16', 'Lr32', 'Layr', 'Mt16', 'Mt32', 'Mtrn', 'Alph', 'FMsk', 'lnk2', 'FEid', 'FXid', 'PxSD', 'lnkE', 'cinf',
]);

/** Global blocks that hold a layer info structure. */
export const LAYER_INFO_KEYS = new Set(['Lr16', 'Lr32', 'Layr']);

/** The layers of a file, wherever the depth put them. */
export function layersOf(file: PsdFile): LayerRecord[] {
  if (file.layerInfo && file.layerInfo.layers.length) return file.layerInfo.layers;
  for (const b of file.globalBlocks) if (b.layerInfo) return b.layerInfo.layers;
  return [];
}

export function blockOf(layer: { blocks: TaggedBlock[] }, key: string): TaggedBlock | undefined {
  return layer.blocks.find((b) => b.key === key);
}
