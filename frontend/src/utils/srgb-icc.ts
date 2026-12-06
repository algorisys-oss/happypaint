/**
 * srgb-icc — a minimal ICC v2 display profile for sRGB, built in code (no
 * binary asset): the D50-adapted sRGB primaries (Bradford, as IEC 61966-2-1
 * profiles carry them), the D65 media white point, and the sRGB tone curve
 * as a 1024-entry table. Used as a PDF's output intent, so a colour-managed
 * reader takes our DeviceRGB values as sRGB — which is what the canvas holds.
 */

const D50 = [0.9642, 1, 0.8249];
const D65 = [0.9505, 1, 1.089];
/** sRGB primaries adapted to D50 (columns of the RGB → XYZ matrix). */
const RED = [0.4361, 0.2225, 0.0139];
const GREEN = [0.3851, 0.7169, 0.0971];
const BLUE = [0.1431, 0.0606, 0.7141];
const CURVE_POINTS = 1024;

/** The sRGB transfer: encoded 0..1 → linear 0..1. */
export function srgbToLinear(v: number): number {
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

class Bytes {
  private readonly parts: number[] = [];
  get length(): number {
    return this.parts.length;
  }
  u8(v: number): this {
    this.parts.push(v & 255);
    return this;
  }
  u16(v: number): this {
    return this.u8(v >> 8).u8(v);
  }
  u32(v: number): this {
    return this.u16(v >>> 16).u16(v & 0xffff);
  }
  s15(v: number): this {
    return this.u32(Math.round(v * 65536) | 0);
  }
  ascii(s: string, len = s.length): this {
    for (let i = 0; i < len; i++) this.u8(i < s.length ? s.charCodeAt(i) : 0);
    return this;
  }
  pad4(): this {
    while (this.parts.length % 4) this.u8(0);
    return this;
  }
  bytes(): number[] {
    return this.parts;
  }
}

const xyzTag = (v: number[]) => new Bytes().ascii('XYZ ').u32(0).s15(v[0]).s15(v[1]).s15(v[2]).bytes();

function descTag(text: string): number[] {
  const b = new Bytes().ascii('desc').u32(0).u32(text.length + 1).ascii(text, text.length + 1);
  b.u32(0).u32(0); // no Unicode description
  b.u16(0).u8(0).ascii('', 67); // no ScriptCode description
  return b.bytes();
}

const textTag = (text: string) => new Bytes().ascii('text').u32(0).ascii(text, text.length + 1).bytes();

function curveTag(): number[] {
  const b = new Bytes().ascii('curv').u32(0).u32(CURVE_POINTS);
  for (let i = 0; i < CURVE_POINTS; i++) b.u16(Math.round(srgbToLinear(i / (CURVE_POINTS - 1)) * 65535));
  return b.bytes();
}

let cached: Uint8Array | null = null;

/** The profile's bytes (built once). */
export function srgbIccProfile(): Uint8Array {
  if (cached) return cached;
  const curve = curveTag();
  // Tag data; the three TRCs share one curve.
  const data: [string, number[]][] = [
    ['desc', descTag('sRGB IEC61966-2.1')],
    ['cprt', textTag('No copyright, use freely')],
    ['wtpt', xyzTag(D65)],
    ['rXYZ', xyzTag(RED)],
    ['gXYZ', xyzTag(GREEN)],
    ['bXYZ', xyzTag(BLUE)],
    ['rTRC', curve],
  ];
  const shared: [string, string][] = [
    ['gTRC', 'rTRC'],
    ['bTRC', 'rTRC'],
  ];
  const tagCount = data.length + shared.length;
  let offset = 128 + 4 + tagCount * 12;
  const placed = new Map<string, { offset: number; size: number }>();
  const body = new Bytes();
  for (const [sig, bytes] of data) {
    placed.set(sig, { offset, size: bytes.length });
    for (const v of bytes) body.u8(v);
    body.pad4();
    offset = 128 + 4 + tagCount * 12 + body.length;
  }
  const total = 128 + 4 + tagCount * 12 + body.length;
  const out = new Bytes();
  // Header (ICC.1:2001-04).
  out.u32(total).ascii('', 4).u32(0x02100000).ascii('mntr').ascii('RGB ').ascii('XYZ ');
  out.u16(2026).u16(1).u16(1).u16(0).u16(0).u16(0); // creation date
  out.ascii('acsp').ascii('', 4).u32(0).ascii('', 4).ascii('', 4).u32(0).u32(0); // platform, flags, maker, model, attributes
  out.u32(0); // rendering intent: perceptual
  out.s15(D50[0]).s15(D50[1]).s15(D50[2]);
  out.ascii('', 4); // creator
  out.ascii('', 44); // reserved (and profile id, unused in v2)
  // Tag table.
  out.u32(tagCount);
  for (const [sig] of data) {
    const p = placed.get(sig)!;
    out.ascii(sig).u32(p.offset).u32(p.size);
  }
  for (const [sig, to] of shared) {
    const p = placed.get(to)!;
    out.ascii(sig).u32(p.offset).u32(p.size);
  }
  for (const v of body.bytes()) out.u8(v);
  cached = new Uint8Array(out.bytes());
  return cached;
}
