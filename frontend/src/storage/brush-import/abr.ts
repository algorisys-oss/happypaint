/**
 * Photoshop `.abr` brush-file parser (Phase 1 of docs/brush-import-spec.md):
 * extracts sampled tip bitmaps (`samp` block, or v1/v2 records), computed
 * round-brush records (v1/v2), pattern bitmaps (`patt` block → grains), and a
 * best-effort name list from the `desc` block. Big-endian throughout.
 * Parameter mapping beyond this is Phase 2 (the `desc` Action Descriptor tree).
 *
 * Format notes (community-documented; matches GIMP's & Krita's readers):
 * - v1/v2: `version:i16, count:i16`, then per brush `type:i16, size:i32` +
 *   record. Sampled (type 2): misc:i32, spacing:i16, [v2: unicode name],
 *   antialias:u8, bounds:4×i16, bounds:4×i32, depth:i16, compressed:u8, data
 *   (packbits per row when compressed). Computed (type 1): misc:i32,
 *   spacing:i16, [v2: name], antialias:u8, diameter/roundness/angle/hardness:i16.
 * - v6+ (6/7/9/10, subversion 1/2): `version:i16, subversion:i16`, then 8BIM
 *   blocks: `'8BIM' key:4 len:i32 data`. `samp` holds brushes:
 *   `len:i32 (pad 4)`, 37-byte id, skip 10 (subv 1) or 264 (subv 2), bounds
 *   4×i32, depth:i16, compressed:u8, data. Depth 8 or 16 (16 → high byte).
 */

export interface AbrTip {
  name?: string;
  width: number;
  height: number;
  /** 8-bit coverage, 255 = fully opaque. */
  data: Uint8Array;
  /** UUID from the samp record — links to the desc entry's `sampledData`. */
  uuid?: string;
  /** The preset's full parsed Action Descriptor (Phase 2 parameter mapping). */
  desc?: Record<string, unknown>;
}

export interface AbrComputed {
  name?: string;
  diameter: number;
  /** 0..1 */
  hardness: number;
  /** Fraction of diameter. */
  spacing: number;
  angle: number;
  roundness: number;
}

export interface AbrPattern {
  name: string;
  width: number;
  height: number;
  /** 8-bit grayscale (luminance). */
  data: Uint8Array;
}

export interface AbrFile {
  tips: AbrTip[];
  computed: AbrComputed[];
  patterns: AbrPattern[];
  /** Parse notes for dev visibility (unsupported depths, skipped patterns…). */
  warnings: string[];
}

/** PackBits RLE decode of `src` into exactly `out.length` bytes. */
function packbits(src: Uint8Array, out: Uint8Array): void {
  let s = 0;
  let d = 0;
  while (s < src.length && d < out.length) {
    const n = (src[s++] << 24) >> 24; // sign-extend
    if (n >= 0) {
      const run = n + 1;
      for (let i = 0; i < run && d < out.length && s < src.length; i++) out[d++] = src[s++];
    } else if (n !== -128) {
      const run = 1 - n;
      const v = src[s++];
      for (let i = 0; i < run && d < out.length; i++) out[d++] = v;
    }
  }
}

class Reader {
  constructor(
    readonly bytes: Uint8Array,
    readonly dv: DataView,
    public p = 0,
  ) {}

  static of(bytes: Uint8Array): Reader {
    return new Reader(bytes, new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  }

  u8(): number {
    return this.dv.getUint8(this.p++);
  }
  i16(): number {
    const v = this.dv.getInt16(this.p);
    this.p += 2;
    return v;
  }
  u16(): number {
    const v = this.dv.getUint16(this.p);
    this.p += 2;
    return v;
  }
  i32(): number {
    const v = this.dv.getInt32(this.p);
    this.p += 4;
    return v;
  }
  fourcc(): string {
    let s = '';
    for (let i = 0; i < 4; i++) s += String.fromCharCode(this.u8());
    return s;
  }
  /** Photoshop unicode string: i32 char count (incl. trailing null) + UTF-16BE. */
  unicodeString(): string {
    const len = this.i32();
    let s = '';
    for (let i = 0; i < len; i++) {
      const c = this.u16();
      if (c) s += String.fromCharCode(c);
    }
    return s;
  }
  /** Pascal string (u8 length + bytes). */
  pascalString(): string {
    const len = this.u8();
    let s = '';
    for (let i = 0; i < len; i++) s += String.fromCharCode(this.u8());
    return s;
  }
}

/** Read a sampled bitmap: bounds already consumed; depth/compress/data here. */
function readSampledData(r: Reader, width: number, height: number, warnings: string[]): Uint8Array | null {
  const depth = r.i16();
  const compressed = r.u8();
  if (width <= 0 || height <= 0 || width * height > 8192 * 8192) {
    warnings.push(`skipped tip with bad dimensions ${width}×${height}`);
    return null;
  }
  if (depth !== 8 && depth !== 16) {
    warnings.push(`skipped tip with unsupported depth ${depth}`);
    return null;
  }
  const bpp = depth >> 3;
  const out = new Uint8Array(width * height);
  if (!compressed) {
    for (let i = 0; i < width * height; i++) out[i] = r.bytes[r.p + i * bpp]; // BE: high byte first
    r.p += width * height * bpp;
    return out;
  }
  // RLE: per-row compressed byte counts (i16 each), then packbits rows.
  const rowLens = new Array<number>(height);
  for (let y = 0; y < height; y++) rowLens[y] = r.u16();
  const rowBytes = width * bpp;
  const row = new Uint8Array(rowBytes);
  for (let y = 0; y < height; y++) {
    row.fill(0);
    packbits(r.bytes.subarray(r.p, r.p + rowLens[y]), row);
    r.p += rowLens[y];
    const o = y * width;
    for (let x = 0; x < width; x++) out[o + x] = row[x * bpp];
  }
  return out;
}

function parseV12(r: Reader, version: number): AbrFile {
  const out: AbrFile = { tips: [], computed: [], patterns: [], warnings: [] };
  const count = r.i16();
  for (let i = 0; i < count && r.p + 6 <= r.bytes.length; i++) {
    const type = r.i16();
    const size = r.i32();
    const next = r.p + size;
    try {
      if (type === 1) {
        // computed brush
        r.i32(); // misc
        const spacing = r.i16();
        const name = version === 2 ? r.unicodeString() : undefined;
        r.u8(); // antialiasing
        const diameter = r.i16();
        const roundness = r.i16();
        const angle = r.i16();
        const hardness = r.i16();
        out.computed.push({
          name,
          diameter,
          hardness: Math.min(1, Math.max(0, hardness / 100)),
          spacing: Math.max(0.02, spacing / 100),
          angle,
          roundness,
        });
      } else if (type === 2) {
        // sampled brush
        r.i32(); // misc
        r.i16(); // spacing
        const name = version === 2 ? r.unicodeString() : undefined;
        r.u8(); // antialiasing
        r.p += 8; // short bounds
        const top = r.i32();
        const left = r.i32();
        const bottom = r.i32();
        const right = r.i32();
        const data = readSampledData(r, right - left, bottom - top, out.warnings);
        if (data) out.tips.push({ name, width: right - left, height: bottom - top, data });
      } else {
        out.warnings.push(`skipped unknown v${version} brush type ${type}`);
      }
    } catch {
      out.warnings.push(`skipped malformed v${version} brush #${i + 1}`);
    }
    r.p = next;
  }
  return out;
}

function parseSampBlock(r: Reader, end: number, subversion: number, out: AbrFile): void {
  while (r.p + 4 <= end) {
    const len = r.i32();
    if (len <= 0 || r.p + len > end + 4) break;
    const next = r.p + ((len + 3) & ~3); // brushes padded to 4 bytes
    try {
      // 37-byte id field: a pascal string holding the brush UUID — the same
      // string the desc entries carry as `sampledData`, which is how tips
      // and their parameter descriptors link up.
      const idStart = r.p;
      const uuid = r.pascalString();
      r.p = idStart + 37;
      r.p += subversion === 1 ? 10 : 264;
      const top = r.i32();
      const left = r.i32();
      const bottom = r.i32();
      const right = r.i32();
      const data = readSampledData(r, right - left, bottom - top, out.warnings);
      if (data) out.tips.push({ width: right - left, height: bottom - top, data, uuid });
    } catch {
      out.warnings.push(`skipped malformed sampled brush #${out.tips.length + 1}`);
    }
    r.p = next;
  }
}

/**
 * Action Descriptor parser — the serialized descriptor tree Photoshop uses in
 * PSDs and in the ABR `desc` block. Phase 1 only reads brush names from it,
 * but the full walk is the foundation Phase 2's parameter mapping builds on.
 * Unknown value types throw; the caller falls back to the flat name scan.
 */
class DescReader extends Reader {
  /** A key/classID: u32 length, 0 → 4-char code, else that many ascii bytes. */
  keyId(): string {
    const len = this.i32();
    if (len === 0) return this.fourcc();
    let s = '';
    for (let i = 0; i < len; i++) s += String.fromCharCode(this.u8());
    return s;
  }

  f64(): number {
    const v = this.dv.getFloat64(this.p);
    this.p += 8;
    return v;
  }

  value(type: string): unknown {
    switch (type) {
      case 'Objc':
      case 'GlbO':
        return this.descriptor();
      case 'VlLs': {
        const n = this.i32();
        const arr: unknown[] = [];
        for (let i = 0; i < n; i++) arr.push(this.value(this.fourcc()));
        return arr;
      }
      case 'doub':
        return this.f64();
      case 'UntF': {
        const unit = this.fourcc();
        return { unit, value: this.f64() };
      }
      case 'TEXT':
        return this.unicodeString();
      case 'enum': {
        const enumType = this.keyId();
        return { enumType, value: this.keyId() };
      }
      case 'long':
        return this.i32();
      case 'comp': {
        const v = this.dv.getBigInt64(this.p);
        this.p += 8;
        return Number(v);
      }
      case 'bool':
        return this.u8() !== 0;
      case 'type':
      case 'GlbC':
        this.unicodeString();
        return this.keyId();
      case 'alis':
      case 'tdta': {
        const len = this.i32();
        this.p += len;
        return null;
      }
      default:
        throw new Error(`descriptor: unsupported type '${type}'`);
    }
  }

  /** name-from-classID + classID + keyed items. Keys trimmed ('Nm  ' → 'Nm'). */
  descriptor(): Record<string, unknown> {
    this.unicodeString();
    this.keyId();
    const n = this.i32();
    const obj: Record<string, unknown> = {};
    for (let i = 0; i < n; i++) {
      const key = this.keyId().trim();
      obj[key] = this.value(this.fourcc());
    }
    return obj;
  }
}

/**
 * Fallback name scan when the descriptor walk fails: each brush descriptor
 * carries `'Nm  '` + `'TEXT'` + a unicode string. Only trusted when the count
 * matches the tip count (dual-brush tips and patterns carry `Nm  ` too).
 */
function scanDescNames(bytes: Uint8Array, start: number, end: number): string[] {
  const names: string[] = [];
  for (let i = start; i + 8 <= end; i++) {
    if (
      bytes[i] === 0x4e && // 'N'
      bytes[i + 1] === 0x6d && // 'm'
      bytes[i + 2] === 0x20 &&
      bytes[i + 3] === 0x20 &&
      bytes[i + 4] === 0x54 && // 'T'
      bytes[i + 5] === 0x45 && // 'E'
      bytes[i + 6] === 0x58 && // 'X'
      bytes[i + 7] === 0x54 // 'T'
    ) {
      const r = Reader.of(bytes);
      r.p = i + 8;
      try {
        const s = r.unicodeString();
        if (s.length <= 128) names.push(s);
      } catch {
        // truncated string at the end of the block — ignore
      }
      i = r.p - 1;
    }
  }
  return names;
}

/** Inflate zlib (or raw-deflate fallback) bytes. */
async function inflateZlib(bytes: Uint8Array): Promise<Uint8Array> {
  for (const format of ['deflate', 'deflate-raw'] as const) {
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch {
      // try the next wrapper
    }
  }
  throw new Error('pattern: undecodable channel data');
}

/**
 * `patt` block: Photoshop patterns (same layout as PSD "Patterns" resources).
 * Each: len:i32 (pad 4), version:i32(=1), imageMode:i32, size:2×i16 (h, w),
 * unicode name, pascal id, [indexed palette], then a virtual-memory-array
 * list: version:i32(=3), length:i32, bounds:4×i32, channels:i32, then per
 * array: written:i32, len:i32, [pixelDepth:i32, bounds:4×i32, depth:i16,
 * compression:u8, data]. Compression 0 = raw, 1 = zlib.
 */
async function parsePattBlock(r: Reader, end: number, out: AbrFile): Promise<void> {
  while (r.p + 4 <= end) {
    const len = r.i32();
    if (len <= 0 || r.p + len > end + 4) break;
    const next = r.p + ((len + 3) & ~3);
    try {
      const version = r.i32();
      const imageMode = r.i32();
      const h = r.i16();
      const w = r.i16();
      const name = r.unicodeString() || `Pattern ${out.patterns.length + 1}`;
      r.pascalString(); // unique id
      if (version !== 1 || w <= 0 || h <= 0 || w * h > 4096 * 4096) {
        out.warnings.push(`skipped pattern "${name}" (unsupported header)`);
        r.p = next;
        continue;
      }
      if (imageMode === 2) r.p += 256 * 3; // indexed: skip palette
      // Virtual memory array list
      const vmaVersion = r.i32();
      r.i32(); // total length
      r.p += 16; // rectangle
      const channels = r.i32();
      if (vmaVersion !== 3) {
        out.warnings.push(`skipped pattern "${name}" (VMA v${vmaVersion})`);
        r.p = next;
        continue;
      }
      const planes: Uint8Array[] = [];
      for (let c = 0; c < channels + 2 && r.p + 8 <= next; c++) {
        const written = r.i32();
        const chLen = r.i32();
        if (!written || chLen <= 0) continue;
        const chEnd = r.p + chLen;
        const pixelDepth = r.i32();
        r.p += 16; // channel rectangle
        const depth = r.i16();
        const compression = r.u8();
        const raw = r.bytes.subarray(r.p, chEnd);
        r.p = chEnd;
        if ((pixelDepth !== 8 && pixelDepth !== 16) || (depth !== 8 && depth !== 16)) continue;
        let plane: Uint8Array;
        if (compression === 0) plane = raw;
        else if (compression === 1) plane = await inflateZlib(raw);
        else continue;
        const bpp = depth >> 3;
        if (plane.length < w * h * bpp) continue;
        if (bpp === 2) {
          const p8 = new Uint8Array(w * h);
          for (let i = 0; i < w * h; i++) p8[i] = plane[i * 2];
          plane = p8;
        } else if (plane.length > w * h) {
          plane = plane.subarray(0, w * h);
        }
        planes.push(plane);
        if (planes.length === 3) break;
      }
      if (planes.length === 0) {
        out.warnings.push(`skipped pattern "${name}" (no readable channel)`);
      } else {
        const data = new Uint8Array(w * h);
        if (planes.length >= 3) {
          for (let i = 0; i < w * h; i++) {
            data[i] = Math.round(0.299 * planes[0][i] + 0.587 * planes[1][i] + 0.114 * planes[2][i]);
          }
        } else {
          data.set(planes[0]);
        }
        out.patterns.push({ name, width: w, height: h, data });
      }
    } catch {
      out.warnings.push(`skipped malformed pattern #${out.patterns.length + 1}`);
    }
    r.p = next;
  }
}

async function parseV6(r: Reader, subversion: number): Promise<AbrFile> {
  const out: AbrFile = { tips: [], computed: [], patterns: [], warnings: [] };
  let descRange: { start: number; end: number } | null = null;
  while (r.p + 12 <= r.bytes.length) {
    const sig = r.fourcc();
    if (sig !== '8BIM') {
      // Lost alignment — scan forward for the next block signature.
      const idx = r.bytes.indexOf(0x38, r.p); // '8'
      if (idx < 0) break;
      r.p = idx;
      if (String.fromCharCode(...r.bytes.subarray(r.p, r.p + 4)) !== '8BIM') {
        r.p++;
        continue;
      }
      continue;
    }
    const key = r.fourcc();
    const len = r.i32();
    const end = Math.min(r.p + len, r.bytes.length);
    if (key === 'samp') {
      parseSampBlock(new Reader(r.bytes, r.dv, r.p), end, subversion, out);
    } else if (key === 'patt') {
      await parsePattBlock(new Reader(r.bytes, r.dv, r.p), end, out);
    } else if (key === 'desc') {
      descRange = { start: r.p, end };
    }
    r.p = end;
  }
  if (descRange && out.tips.length) {
    const linked = linkDescriptors(r.bytes, descRange.start, out);
    if (!linked) {
      // Fall back to the flat name scan (trusted only on exact count match).
      const scanned = scanDescNames(r.bytes, descRange.start, descRange.end);
      if (scanned.length === out.tips.length) {
        for (let i = 0; i < out.tips.length; i++) out.tips[i].name = scanned[i];
      } else {
        out.warnings.push('brush names not recovered from desc block');
      }
    }
  }
  return out;
}

/**
 * Attach each preset's full descriptor (and name) to its tip. Primary link:
 * the tip's samp-record UUID ↔ the descriptor's nested `Brsh.sampledData`.
 * Fallback: positional, when the sampled-preset count matches exactly.
 * Returns false when the desc walk failed entirely.
 */
function linkDescriptors(bytes: Uint8Array, start: number, out: AbrFile): boolean {
  const r = new DescReader(bytes, new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), start);
  try {
    if (r.dv.getInt32(r.p) === 16) r.p += 4; // descriptor version prefix
    const root = r.descriptor();
    const list = root['Brsh'];
    if (!Array.isArray(list)) return false;
    const presets = list.filter(
      (it): it is Record<string, unknown> => typeof it === 'object' && it !== null,
    );
    const byUuid = new Map(out.tips.filter((t) => t.uuid).map((t) => [t.uuid!, t]));
    const sampledPresets: Record<string, unknown>[] = [];
    let uuidMatches = 0;
    for (const preset of presets) {
      const tipDesc = preset['Brsh'] as Record<string, unknown> | undefined;
      if (!tipDesc || typeof tipDesc !== 'object' || !('sampledData' in tipDesc)) continue;
      sampledPresets.push(preset);
      const sd = String(tipDesc['sampledData'] ?? '').trim();
      const tip = sd ? byUuid.get(sd) : undefined;
      if (tip) {
        tip.desc = preset;
        if (typeof preset['Nm'] === 'string') tip.name = preset['Nm'] as string;
        uuidMatches++;
      }
    }
    if (uuidMatches < out.tips.length && sampledPresets.length === out.tips.length) {
      // Positional fallback for tips the UUID pass didn't reach.
      for (let i = 0; i < out.tips.length; i++) {
        if (out.tips[i].desc) continue;
        out.tips[i].desc = sampledPresets[i];
        const nm = sampledPresets[i]['Nm'];
        if (typeof nm === 'string') out.tips[i].name = nm;
      }
    }
    return out.tips.some((t) => t.desc) || uuidMatches > 0;
  } catch {
    return false;
  }
}

/** Parse a Photoshop `.abr` file. Throws only on a wholly unreadable file. */
/**
 * The readable part of a Photoshop name. Adobe's own presets store a
 * localisation key with the text after `=` ("$$$/Presets/Patterns/Bubbles=
 * Bubbles"); shown as it is, every texture of a set read "$$$/Presets/Pat…"
 * in the Grain picker (artist feedback round 53). Other names pass through.
 */
export function zstringText(name: string): string {
  if (!name.startsWith('$$$/')) return name;
  const eq = name.indexOf('=');
  const text = eq >= 0 ? name.slice(eq + 1) : name.slice(name.lastIndexOf('/') + 1);
  return text.trim() || name;
}

function plainNames(file: AbrFile): AbrFile {
  for (const t of file.tips) if (t.name) t.name = zstringText(t.name);
  for (const c of file.computed) if (c.name) c.name = zstringText(c.name);
  for (const p of file.patterns) p.name = zstringText(p.name);
  return file;
}

export async function parseAbr(bytes: Uint8Array): Promise<AbrFile> {
  if (bytes.length < 4) throw new Error('abr: file too small');
  const r = Reader.of(bytes);
  const version = r.i16();
  if (version === 1 || version === 2) return plainNames(await parseV12(r, version));
  const subversion = r.i16();
  if (version >= 6 && version <= 10 && (subversion === 1 || subversion === 2)) {
    return plainNames(await parseV6(r, subversion));
  }
  throw new Error(`abr: unsupported version ${version}.${subversion}`);
}
