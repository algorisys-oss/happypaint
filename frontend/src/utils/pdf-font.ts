import type { FontkitFont, FontkitGlyph, FontkitSubset } from 'fontkit';

/**
 * pdf-font — a font embedded in a PDF for live text (docs/vector-pdf-spec.md
 * §Text): a subset of the glyphs the drawing uses, as a Type 0 font with
 * Identity-H encoding, so a string's bytes are the subset's glyph ids.
 *
 * - TrueType outlines (TTF, WOFF, WOFF2, variable): a CIDFontType2 with the
 *   subset as FontFile2 and CIDToGIDMap Identity. Every glyph is re-encoded
 *   from its decoded outline (`subsetFont`): fontkit's own subsetter copies
 *   the raw `glyf` bytes, which in a WOFF2 are in the transformed form, so
 *   its WOFF2 subsets do not parse (measured); re-encoding also flattens
 *   composites and takes a variable font's default instance.
 * - CFF outlines (OTF): fontkit's CFF subsetter, which writes a CID-keyed
 *   CFF whose CIDs are the subset's glyph ids, as FontFile3 /CIDFontType0C.
 *
 * A ToUnicode CMap maps each glyph back to its characters (a ligature to
 * all of them), so the PDF's text can be searched and copied.
 */

/** The glyphs one font contributes, numbered as the subset numbers them. */
export class PdfFontSubset {
  private readonly subset: FontkitSubset;
  /** Subset id → the original glyph. */
  readonly glyphs = new Map<number, FontkitGlyph>();
  readonly cff: boolean;
  constructor(readonly font: FontkitFont) {
    this.cff = isCff(font);
    this.subset = this.cff ? font.createSubset() : subsetFont(font);
  }
  /** The glyph's id in the subset (the 2-byte code a string uses). */
  include(glyph: FontkitGlyph): number {
    const id = this.subset.includeGlyph(glyph.id);
    if (!this.glyphs.has(id)) this.glyphs.set(id, glyph);
    return id;
  }
  encode(): Uint8Array {
    return this.subset.encode();
  }
}

interface FontTables {
  directory?: { tables?: Record<string, unknown> };
}
const tables = (f: FontkitFont) => (f as unknown as FontTables).directory?.tables ?? {};
const isCff = (f: FontkitFont) => !!tables(f)['CFF '];

/** Whether we can embed this font: TrueType or CFF outlines (not CFF2, not bitmap). */
export function embeddable(f: FontkitFont): boolean {
  const t = tables(f);
  return !!t['glyf'] || !!t['CFF '];
}

/** The TrueType subsetter's internals that `subsetFont` replaces one method of. */
interface TtfSubsetInternals extends FontkitSubset {
  glyphEncoder: { encodeSimple(path: unknown, instructions: number[]): Uint8Array };
  glyf: Uint8Array[];
  loca: { offsets: number[] };
  hmtx: { metrics: { advance: number; bearing: number }[] };
  offset: number;
  _addGlyph(gid: number): number;
}

/** A TrueType subset whose glyphs are re-encoded from their outlines. */
export function subsetFont(font: FontkitFont): FontkitSubset {
  const sub = font.createSubset() as TtfSubsetInternals;
  sub._addGlyph = function (this: TtfSubsetInternals, gid: number): number {
    const glyph = font.getGlyph(gid) as FontkitGlyph & { _decode(): { instructions?: number[] } | null; path: { cbox: { minX: number } } };
    const glyf = glyph._decode();
    let buffer = glyf ? this.glyphEncoder.encodeSimple(glyph.path, glyf.instructions ?? []) : new Uint8Array(0);
    // Pad to 4 bytes: a short `loca` stores offsets / 2, so they must be even.
    if (buffer.length % 4) {
      const padded = new Uint8Array(buffer.length + (4 - (buffer.length % 4)));
      padded.set(buffer);
      buffer = padded;
    }
    this.glyf.push(buffer);
    this.loca.offsets.push(this.offset);
    this.hmtx.metrics.push({ advance: glyph.advanceWidth, bearing: glyf ? glyph.path.cbox.minX : 0 });
    this.offset += buffer.length;
    return this.glyf.length - 1;
  };
  return sub;
}

/** Six capital letters, the subset tag a PDF font name starts with. */
export function subsetTag(n: number): string {
  let s = '';
  let v = n + 1;
  for (let i = 0; i < 6; i++) {
    s += String.fromCharCode(65 + (v % 26));
    v = Math.floor(v / 26);
  }
  return s;
}

/** A PostScript name safe in a PDF name object. */
export function pdfFontName(name: string): string {
  const clean = (name || 'Font').replace(/[^A-Za-z0-9\-_.]/g, '');
  return clean || 'Font';
}

const hex4 = (n: number) => n.toString(16).toUpperCase().padStart(4, '0');

/** UTF-16BE hex of some code points. */
function utf16Hex(cps: number[]): string {
  let s = '';
  for (const cp of cps) {
    if (cp > 0xffff) {
      const v = cp - 0x10000;
      s += hex4(0xd800 + (v >> 10)) + hex4(0xdc00 + (v & 0x3ff));
    } else s += hex4(cp);
  }
  return s;
}

/** The ToUnicode CMap: subset id → characters. */
export function toUnicodeCMap(glyphs: Map<number, { codePoints: number[] }>): string {
  const entries = [...glyphs]
    .filter(([, g]) => g.codePoints?.length)
    .sort((a, b) => a[0] - b[0])
    .map(([id, g]) => `<${hex4(id)}> <${utf16Hex(g.codePoints)}>`);
  const chunks: string[] = [];
  // At most 100 entries per bfchar block.
  for (let i = 0; i < entries.length; i += 100) {
    const part = entries.slice(i, i + 100);
    chunks.push(`${part.length} beginbfchar\n${part.join('\n')}\nendbfchar`);
  }
  return [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def',
    '/CMapType 2 def',
    '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange',
    ...chunks,
    'endcmap',
    'CMapName currentdict /CMap defineresource pop',
    'end',
    'end',
  ].join('\n');
}

/** The /W array: each subset glyph's advance in 1/1000 em. */
export function widthsArray(glyphs: Map<number, { advanceWidth: number }>, unitsPerEm: number): string {
  const ids = [...glyphs.keys()].sort((a, b) => a - b);
  const k = 1000 / (unitsPerEm || 1000);
  return `[${ids.map((id) => `${id} [${Math.round(glyphs.get(id)!.advanceWidth * k)}]`).join(' ')}]`;
}

/** A string of subset ids, as a hex string for Identity-H. */
export const glyphHex = (ids: number[]) => `<${ids.map(hex4).join('')}>`;

/** The objects a font needs, written through `write` (object number, dict, stream). */
export interface PdfFontWriter {
  alloc(): number;
  set(n: number, body: string): void;
  stream(n: number, dict: string, data: Uint8Array | string): Promise<void>;
}

/**
 * Write the font's objects; `type0` is the number the pages already refer
 * to. The font file goes first, so a failure leaves nothing half-written.
 */
export async function writePdfFont(w: PdfFontWriter, type0: number, sub: PdfFontSubset, index: number): Promise<void> {
  const f = sub.font;
  const data = sub.encode();
  const upm = f.unitsPerEm || 1000;
  const k = 1000 / upm;
  const name = `${subsetTag(index)}+${pdfFontName(f.postscriptName)}`;
  const file = w.alloc();
  await w.stream(file, sub.cff ? '/Subtype /CIDFontType0C' : `/Length1 ${data.length}`, data);
  const desc = w.alloc();
  const bb = f.bbox ?? { minX: 0, minY: -upm * 0.2, maxX: upm, maxY: upm * 0.8 };
  const num = (v: number, d: number) => (Number.isFinite(v) ? Math.round(v * k) : d);
  w.set(
    desc,
    `<< /Type /FontDescriptor /FontName /${name} /Flags 4 /FontBBox [${num(bb.minX, 0)} ${num(bb.minY, -200)} ${num(bb.maxX, 1000)} ${num(bb.maxY, 800)}] ` +
      `/ItalicAngle ${Number.isFinite(f.italicAngle) ? Math.round(f.italicAngle * 10) / 10 : 0} /Ascent ${num(f.ascent, 800)} /Descent ${num(f.descent, -200)} ` +
      `/CapHeight ${num(f.capHeight, 700)} /StemV 80 /${sub.cff ? 'FontFile3' : 'FontFile2'} ${file} 0 R >>`,
  );
  const cid = w.alloc();
  w.set(
    cid,
    `<< /Type /Font /Subtype /${sub.cff ? 'CIDFontType0' : 'CIDFontType2'} /BaseFont /${name} ` +
      `/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${desc} 0 R ` +
      `/DW 1000 /W ${widthsArray(sub.glyphs, upm)}${sub.cff ? '' : ' /CIDToGIDMap /Identity'} >>`,
  );
  const cmap = w.alloc();
  await w.stream(cmap, '', toUnicodeCMap(sub.glyphs));
  w.set(type0, `<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${cid} 0 R] /ToUnicode ${cmap} 0 R >>`);
}
