import type { AdjustmentLayer, Color } from 'ag-psd';
import { createReader, readColor, readUint16, readUint32, readUint8 } from 'ag-psd/dist-es/psdReader';
import { xyzD50ToSrgb } from '../../engine/color/press-profile';

/**
 * adjust-blocks — adjustment-layer codecs we read ourselves where ag-psd's
 * get the colour wrong (docs/psd-parity-spec.md, phase 3).
 *
 * Two colour encodings meet in a PSD, at different scales. Descriptors (most
 * adjustments, fills, effects) hold Lab as L 0..100 and a/b ±128 and grey as
 * an ink percentage, and `colorFromPsd` reads that scale. The older binary
 * blocks hold Photoshop's 10-byte colour record, which ag-psd's `readColor`
 * returns as L 0..1, a/b ±1 and grey 0..255. `fromBinaryColor` bridges the two
 * for every binary-block colour we map (Photo Filter, Gradient Map stops).
 */

/** ag-psd's binary `readColor` result → the descriptor scale `colorFromPsd` reads. */
export function fromBinaryColor(c: Color): Color {
  const o = c as Record<string, number>;
  if ('l' in o && 'a' in o && 'b' in o) {
    // readColor divided the stored a/b by 12800 below zero and 12700 above.
    const ab = (v: number) => v * (v < 0 ? 128 : 127);
    return { l: o.l * 100, a: ab(o.a), b: ab(o.b) } as Color;
  }
  if ('k' in o && !('c' in o)) return { k: (o.k / 255) * 100 } as Color;
  return c;
}

/** Above this, an XYZ component is not a colour (D50 white is 0.96 / 1 / 0.82). */
const XYZ_MAX = 2;

/**
 * `phfl`, Photo Filter. Version 2 (Photoshop up to CS) holds a binary colour
 * record. Version 3, which current Photoshop writes, holds three uint32s that
 * Adobe's spec calls "XYZ color" and gives no scale for; ag-psd reads them as
 * Lab ÷ 100, which turns every filter white, so the layer did nothing. They
 * are read here as D50 XYZ with 1.0 = 32768, the ICC PCS encoding Photoshop's
 * colour engine works in: a real CS2 block (24191, 25002, 3827) then comes out
 * a warm yellow, and a scale fit against that file's Photoshop render is
 * flattest there. Still provisional until more files confirm it.
 */
export function readPhotoFilter(data: Uint8Array): AdjustmentLayer | null {
  const reader = createReader(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength);
  const version = readUint16(reader);
  let color: Color;
  if (version === 3) {
    const xyz = [readUint32(reader), readUint32(reader), readUint32(reader)].map((v) => v / 32768);
    if (xyz.some((v) => v > XYZ_MAX)) return null;
    const [fr, fg, fb] = xyzD50ToSrgb(xyz[0], xyz[1], xyz[2]);
    color = { fr, fg, fb };
  } else if (version === 2) {
    color = fromBinaryColor(readColor(reader));
  } else {
    return null;
  }
  const density = readUint32(reader) / 100;
  const preserveLuminosity = readUint8(reader) !== 0;
  return { type: 'photo filter', color, density, preserveLuminosity };
}
