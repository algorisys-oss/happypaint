/**
 * tiff-cmyk — write a flattened CMYK TIFF for print hand-off.
 *
 * TIFF is the interchange format print shops and prepress tools actually
 * accept for CMYK raster (PNG/JPEG can't carry CMYK). We write the simplest
 * baseline file that Photoshop / Krita / GIMP / RIPs all read:
 * little-endian, uncompressed, chunky CMYK (PhotometricInterpretation 5
 * "Separated", InkSet 1), 8 bits per ink, one strip, with the document DPI in
 * the resolution tags. Ink values follow the TIFF convention: 0 = no ink
 * (paper), 255 = solid.
 *
 * The separation itself (GCR, 300% ink limit) happens in
 * `engine/color/cmyk.ts` — this file is only the container.
 */

import { rgbaToCmykBytes } from '../engine/color/cmyk';

/** IFD entry field types. */
const SHORT = 3;
const LONG = 4;
const RATIONAL = 5;

interface Entry {
  tag: number;
  type: number;
  count: number;
  /** Inline value (fits in 4 bytes) or offset patched later for RATIONALs. */
  value: number;
}

/**
 * Encode `rgba` (straight alpha, already flattened onto white — a print has no
 * transparency) as a CMYK TIFF blob tagged with `dpi`.
 */
export function encodeCmykTiff(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  dpi: number,
  /** Profile-driven export (v0.137.0): pre-separated CMYK bytes and/or the
   *  ICC profile to embed (tag 34675) so prepress reads the exact intent. */
  opts?: { cmyk?: Uint8Array; icc?: Uint8Array },
): Blob {
  const pixels = opts?.cmyk ?? rgbaToCmykBytes(rgba);
  const icc = opts?.icc;

  // Layout: 8-byte header · IFD · 2 RATIONAL values (X/Y resolution) ·
  // BitsPerSample SHORT[4] · [ICC profile] · pixel strip.
  const entries: Entry[] = [];
  const IFD_OFFSET = 8;
  const entryCount = icc ? 15 : 14;
  const ifdSize = 2 + entryCount * 12 + 4; // count + entries + next-IFD pointer
  const resOff = IFD_OFFSET + ifdSize; // two RATIONALs, 8 bytes each
  const bitsOff = resOff + 16; // SHORT[4] BitsPerSample
  const iccOff = bitsOff + 8;
  const stripOff = iccOff + (icc ? (icc.length + 1) & ~1 : 0);
  const d = Math.max(1, Math.min(0xffff, Math.round(dpi)));

  entries.push(
    { tag: 256, type: LONG, count: 1, value: width }, // ImageWidth
    { tag: 257, type: LONG, count: 1, value: height }, // ImageLength
    { tag: 258, type: SHORT, count: 4, value: bitsOff }, // BitsPerSample [8,8,8,8]
    { tag: 259, type: SHORT, count: 1, value: 1 }, // Compression: none
    { tag: 262, type: SHORT, count: 1, value: 5 }, // Photometric: Separated (CMYK)
    { tag: 273, type: LONG, count: 1, value: stripOff }, // StripOffsets
    { tag: 277, type: SHORT, count: 1, value: 4 }, // SamplesPerPixel
    { tag: 278, type: LONG, count: 1, value: height }, // RowsPerStrip: one strip
    { tag: 279, type: LONG, count: 1, value: pixels.length }, // StripByteCounts
    { tag: 282, type: RATIONAL, count: 1, value: resOff }, // XResolution
    { tag: 283, type: RATIONAL, count: 1, value: resOff + 8 }, // YResolution
    { tag: 284, type: SHORT, count: 1, value: 1 }, // PlanarConfig: chunky
    { tag: 296, type: SHORT, count: 1, value: 2 }, // ResolutionUnit: inch
    { tag: 332, type: SHORT, count: 1, value: 1 }, // InkSet: CMYK
  );
  if (icc) entries.push({ tag: 34675, type: 7, count: icc.length, value: iccOff }); // InterColorProfile

  const header = new Uint8Array(stripOff);
  const dv = new DataView(header.buffer);
  // Header: "II" (little-endian) + magic 42 + first-IFD offset.
  header[0] = 0x49;
  header[1] = 0x49;
  dv.setUint16(2, 42, true);
  dv.setUint32(4, IFD_OFFSET, true);

  dv.setUint16(IFD_OFFSET, entryCount, true);
  entries.forEach((e, i) => {
    const off = IFD_OFFSET + 2 + i * 12;
    dv.setUint16(off, e.tag, true);
    dv.setUint16(off + 2, e.type, true);
    dv.setUint32(off + 4, e.count, true);
    // SHORT single values live in the low 2 bytes of the value field.
    if (e.type === SHORT && e.count === 1) dv.setUint16(off + 8, e.value, true);
    else dv.setUint32(off + 8, e.value, true);
  });
  dv.setUint32(IFD_OFFSET + 2 + entryCount * 12, 0, true); // no next IFD

  dv.setUint32(resOff, d, true); // X resolution d/1 dpi
  dv.setUint32(resOff + 4, 1, true);
  dv.setUint32(resOff + 8, d, true); // Y resolution
  dv.setUint32(resOff + 12, 1, true);
  for (let i = 0; i < 4; i++) dv.setUint16(bitsOff + i * 2, 8, true);
  if (icc) header.set(icc, iccOff);

  return new Blob([header, pixels], { type: 'image/tiff' });
}
