import { hasWidths, widthStrokeAsFill } from '../engine/vector/stroke-width';
import { anyArt, anyHeads, hasAppearance, paintsOf } from '../engine/vector/appearance';
import { paintGroups } from '../engine/vector/arrowheads';
import { jumpedShapes } from '../engine/vector/connector-jumps';
import { shadowCopy, withoutShadow } from '../engine/vector/effects';
import { geometryOf } from '../engine/vector/live-corners';
import type { GradientStop, PathGradient, PathSpec } from '../engine/stroke/bezier-path';
import { segmentControls } from '../engine/stroke/bezier-path';
import { linearStops, periodicStops } from '../engine/vector/gradient';
import { hasPattern, patternTiles } from '../engine/vector/pattern-fill';
import { fieldImage, hasField } from '../engine/vector/color-field';
import { geometryBox } from '../engine/vector/selection-transform';
import { clipLookup, DEFAULT_CAP, DEFAULT_JOIN, DEFAULT_MITER_LIMIT, isolatesShape, withoutShapeLook } from '../engine/vector/vector-paths';
import { clipInfo, type VectorNode } from '../engine/vector/vector-tree';
import type { FontkitFont, FontkitGlyph } from 'fontkit';
import { glyphHex, PdfFontSubset, writePdfFont } from './pdf-font';
import { srgbIccProfile } from './srgb-icc';

/**
 * pdf-vector — a PDF 1.4 writer that keeps vector layers as real paths
 * (docs/vector-pdf-spec.md). One page per rect (an artboard, or the whole
 * canvas), drawing the same layer tree SVG export uses:
 *
 * - vector layers: each shape's subpaths as `m`/`l`/`c`/`h`, filled `f`
 *   (non-zero) or `f*` (even-odd, the default) and stroked with its width,
 *   cap, join, miter limit and dashes; solid colours, or linear / radial
 *   gradients as shading patterns (spread and midpoints as the canvas draws
 *   them);
 * - raster layers (paint, text, brush strokes, anything else): RGB images
 *   with an alpha soft mask, at their bounds;
 * - text layers whose fonts can be read: live text (v0.241.17) — each glyph
 *   from an embedded subset of its font (pdf-font.ts), placed where the
 *   canvas drew it, so it stays sharp, searchable and copyable; the
 *   background block, outline and underlines as paths around it;
 * - opacity, blend modes and layer masks: a transparency group (form
 *   XObject) drawn through an ExtGState with `ca`/`CA`, `BM` and a
 *   luminosity `SMask`.
 *
 * The catalog carries an sRGB output intent (srgb-icc.ts), so a reader that
 * manages colour reads our DeviceRGB as sRGB, which is what the canvas is.
 *
 * Every coordinate is written in page points (document px → pt, y up, the
 * page rect at the origin), never through `cm`, so a pattern's matrix is the
 * same in a page and in any form on it.
 */

export interface Raster {
  /** Where it sits, document px. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Its pixels (unpremultiplied RGBA, as `getImageData` gives). */
  pxWidth: number;
  pxHeight: number;
  rgba: Uint8ClampedArray;
}

interface NodeBase {
  visible: boolean;
  opacity: number;
  blendMode?: string;
  /** A full-canvas mask: white shows, black hides (its red channel is read). */
  mask?: Raster;
}

/** A 2-D affine map: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Affine = { a: number; b: number; c: number; d: number; e: number; f: number };

/** Glyphs of one font in one colour. */
export interface PdfTextRun {
  font: FontkitFont;
  color: [number, number, number];
  opacity: number;
  /** Each glyph and its em square (font units / unitsPerEm, y up) → document px. */
  glyphs: { glyph: FontkitGlyph; m: Affine }[];
}

/** One text object: `below` (background, outline), its glyphs, `above` (underlines). */
export interface PdfTextPart {
  below: PathSpec[];
  runs: PdfTextRun[];
  above: PathSpec[];
}

export type PdfNode =
  | (NodeBase & { kind: 'group'; children: PdfNode[] })
  | (NodeBase & { kind: 'vector'; specs: PathSpec[]; tree?: VectorNode[] })
  | (NodeBase & { kind: 'image'; raster: Raster })
  /** Live text, one part per text object, bottom to top. */
  | (NodeBase & { kind: 'text'; parts: PdfTextPart[] })
  | { kind: 'empty' };

export interface VectorPdfPage {
  /** The document rect this page shows. */
  rect: { x: number; y: number; width: number; height: number };
  widthPt: number;
  heightPt: number;
  nodes: PdfNode[];
}

/** Our blend modes that PDF has under the same meaning. */
const PDF_BLEND: Record<string, string> = {
  multiply: 'Multiply',
  screen: 'Screen',
  overlay: 'Overlay',
  darken: 'Darken',
  lighten: 'Lighten',
  'color-dodge': 'ColorDodge',
  'color-burn': 'ColorBurn',
  'hard-light': 'HardLight',
  'soft-light': 'SoftLight',
  difference: 'Difference',
  exclusion: 'Exclusion',
  hue: 'Hue',
  saturation: 'Saturation',
  color: 'Color',
  luminosity: 'Luminosity',
};

/** A number for a PDF: at most 4 decimals, no exponent, no "-0". */
export function pdfNum(v: number): string {
  if (!Number.isFinite(v)) return '0';
  const r = Math.round(v * 10000) / 10000;
  return (Object.is(r, -0) ? 0 : r).toString().replace(/e.*$/, '');
}

const CAP: Record<string, number> = { butt: 0, round: 1, square: 2 };
const JOIN: Record<string, number> = { miter: 0, round: 1, bevel: 2 };

/** zlib-wrapped deflate (what /FlateDecode expects). */
async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Objects by number, written with a cross-reference table at the end. */
class PdfObjects {
  private readonly body = new Map<number, (Uint8Array | string)[]>();
  private next = 1;
  alloc(): number {
    return this.next++;
  }
  set(n: number, ...parts: (Uint8Array | string)[]): void {
    this.body.set(n, parts);
  }
  async stream(n: number, dict: string, data: Uint8Array | string, compress = true): Promise<void> {
    const raw = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    const bytes = compress ? await deflate(raw) : raw;
    this.set(n, `<< ${dict}${compress ? ' /Filter /FlateDecode' : ''} /Length ${bytes.length} >>\nstream\n`, bytes, '\nendstream');
  }
  bytes(root: number, info: number): Uint8Array {
    const enc = new TextEncoder();
    const chunks: Uint8Array[] = [];
    let length = 0;
    const push = (b: Uint8Array | string) => {
      const u = typeof b === 'string' ? enc.encode(b) : b;
      chunks.push(u);
      length += u.length;
    };
    const offsets: number[] = [];
    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    for (let n = 1; n < this.next; n++) {
      offsets[n] = length;
      push(`${n} 0 obj\n`);
      for (const p of this.body.get(n) ?? ['null']) push(p);
      push('\nendobj\n');
    }
    const xref = length;
    push(`xref\n0 ${this.next}\n0000000000 65535 f \n`);
    for (let n = 1; n < this.next; n++) push(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
    push(`trailer\n<< /Size ${this.next} /Root ${root} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(length);
    let at = 0;
    for (const c of chunks) {
      out.set(c, at);
      at += c.length;
    }
    return out;
  }
}

/** A content stream with its own resources. */
class Content {
  ops: string[] = [];
  readonly gs = new Map<string, number>();
  readonly patterns = new Map<string, number>();
  readonly xobjects = new Map<string, number>();
  readonly fonts = new Map<string, number>();
  resources(): string {
    const dict = (m: Map<string, number>) => [...m].map(([k, v]) => `/${k} ${v} 0 R`).join(' ');
    return `<< ${this.gs.size ? `/ExtGState << ${dict(this.gs)} >> ` : ''}${this.patterns.size ? `/Pattern << ${dict(this.patterns)} >> ` : ''}${this.xobjects.size ? `/XObject << ${dict(this.xobjects)} >> ` : ''}${this.fonts.size ? `/Font << ${dict(this.fonts)} >> ` : ''}>>`;
  }
}

/** The fonts a document embeds: each a Type 0 font object and its subset. */
class PdfFonts {
  readonly list: { obj: number; sub: PdfFontSubset }[] = [];
  private readonly byFont = new Map<FontkitFont, { obj: number; sub: PdfFontSubset; name: string }>();
  constructor(private readonly pdf: PdfObjects) {}
  get(font: FontkitFont): { obj: number; sub: PdfFontSubset; name: string } {
    let hit = this.byFont.get(font);
    if (!hit) {
      hit = { obj: this.pdf.alloc(), sub: new PdfFontSubset(font), name: `T${this.byFont.size + 1}` };
      this.byFont.set(font, hit);
      this.list.push(hit);
    }
    return hit;
  }
}

class PageWriter {
  /** Document px → page pt. */
  readonly m: Affine;
  private seq = 0;
  constructor(
    private readonly pdf: PdfObjects,
    private readonly page: VectorPdfPage,
    private readonly fonts: PdfFonts,
  ) {
    const s = page.widthPt / page.rect.width;
    const t = page.heightPt / page.rect.height;
    this.m = { a: s, b: 0, c: 0, d: -t, e: -page.rect.x * s, f: page.heightPt + page.rect.y * t };
  }
  private name(prefix: string): string {
    return `${prefix}${++this.seq}`;
  }
  pt(x: number, y: number): string {
    const m = this.m;
    return `${pdfNum(m.a * x + m.c * y + m.e)} ${pdfNum(m.b * x + m.d * y + m.f)}`;
  }
  /** Average scale doc px → pt (for widths). */
  get scale(): number {
    return Math.sqrt(Math.abs(this.m.a * this.m.d - this.m.b * this.m.c));
  }

  private gsState(out: Content, dict: string): string {
    const n = this.pdf.alloc();
    this.pdf.set(n, `<< /Type /ExtGState ${dict} >>`);
    const name = this.name('G');
    out.gs.set(name, n);
    return name;
  }

  pathOps(spec: PathSpec, closedOnly: boolean): string {
    const ops: string[] = [];
    for (const sub of geometryOf(spec)) {
      const a = sub.anchors;
      if (!a.length || (closedOnly && (!sub.closed || a.length < 3))) continue;
      ops.push(`${this.pt(a[0].x, a[0].y)} m`);
      const n = sub.closed ? a.length : a.length - 1;
      for (let i = 0; i < n; i++) {
        const from = a[i];
        const to = a[(i + 1) % a.length];
        const straight = from.outX === undefined && from.outY === undefined && to.inX === undefined && to.inY === undefined;
        if (straight) ops.push(`${this.pt(to.x, to.y)} l`);
        else {
          const [, c1, c2, p] = segmentControls(from, to);
          ops.push(`${this.pt(c1.x, c1.y)} ${this.pt(c2.x, c2.y)} ${this.pt(p.x, p.y)} c`);
        }
      }
      if (sub.closed) ops.push('h');
    }
    return ops.join('\n');
  }

  /** A gradient as a shading pattern name, drawn in page space. */
  private async gradientPattern(out: Content, g: PathGradient, channel: 'rgb' | 'gray' = 'rgb', alphaScale = 1): Promise<string> {
    const periodic = g.spread === 'reflect' || g.spread === 'repeat';
    const PERIODS = 32;
    const half = PERIODS / 2;
    let stops: GradientStop[] = linearStops(g.stops);
    if (periodic) stops = periodicStops(stops, g.spread, PERIODS);
    stops = [...stops].sort((p, q) => p.offset - q.offset);
    if (stops.length === 1) stops = [stops[0], { ...stops[0], offset: 1 }];
    // 'gray': the stops' opacity (× the fill's), for a soft mask.
    const col = (s: GradientStop) =>
      channel === 'gray' ? pdfNum(Math.max(0, Math.min(1, s.opacity * alphaScale))) : s.color.map((v) => pdfNum(Math.max(0, Math.min(1, v)))).join(' ');
    const segs: string[] = [];
    const bounds: number[] = [];
    for (let i = 0; i + 1 < stops.length; i++) {
      segs.push(`<< /FunctionType 2 /Domain [0 1] /C0 [${col(stops[i])}] /C1 [${col(stops[i + 1])}] /N 1 >>`);
      if (i > 0) bounds.push(Math.max(bounds[bounds.length - 1] ?? 0, Math.min(1, Math.max(0, stops[i].offset))));
    }
    const fn =
      segs.length === 1
        ? segs[0]
        : `<< /FunctionType 3 /Domain [0 1] /Functions [${segs.join(' ')}] /Bounds [${bounds.map(pdfNum).join(' ')}] /Encode [${segs.map(() => '0 1').join(' ')}] >>`;
    const fx = g.kind === 'radial' ? (g.focal?.x ?? 0) : 0;
    const fy = g.kind === 'radial' ? (g.focal?.y ?? 0) : 0;
    const coords =
      g.kind === 'linear'
        ? periodic
          ? `${-half} 0 ${half} 0`
          : '0 0 1 0'
        : periodic
          ? `${pdfNum(fx)} ${pdfNum(fy)} 0 ${pdfNum(fx * (1 - PERIODS))} ${pdfNum(fy * (1 - PERIODS))} ${PERIODS}`
          : `${pdfNum(fx)} ${pdfNum(fy)} 0 0 0 1`;
    const sh = this.pdf.alloc();
    this.pdf.set(sh, `<< /ShadingType ${g.kind === 'linear' ? 2 : 3} /ColorSpace /${channel === 'gray' ? 'DeviceGray' : 'DeviceRGB'} /Coords [${coords}] /Function ${fn} /Extend [true true] >>`);
    // Pattern space → page: our page map after the gradient's own map.
    const t = g.transform;
    const m = this.m;
    const M = [
      m.a * t.a + m.c * t.b,
      m.b * t.a + m.d * t.b,
      m.a * t.c + m.c * t.d,
      m.b * t.c + m.d * t.d,
      m.a * t.e + m.c * t.f + m.e,
      m.b * t.e + m.d * t.f + m.f,
    ];
    const pat = this.pdf.alloc();
    this.pdf.set(pat, `<< /Type /Pattern /PatternType 2 /Shading ${sh} 0 R /Matrix [${M.map(pdfNum).join(' ')}] >>`);
    const name = this.name('P');
    out.patterns.set(name, pat);
    return name;
  }

  async drawSpec(out: Content, spec: PathSpec): Promise<void> {
    // The shape's own opacity and blend mode (v0.260.0): a transparency group
    // drawn through ca / CA and BM, as a layer is.
    if (isolatesShape(spec)) {
      const plain = withoutShapeLook(spec);
      const o = Math.max(0, Math.min(1, spec.opacity ?? 1));
      if (o <= 0) return;
      const form = await this.group(async (c) => this.drawSpec(c, plain));
      const parts = [`/ca ${pdfNum(o)} /CA ${pdfNum(o)}`];
      const bm = PDF_BLEND[spec.blend ?? ''];
      if (bm) parts.push(`/BM /${bm}`);
      const gs = this.gsState(out, parts.join(' '));
      const name = this.name('F');
      out.xobjects.set(name, form);
      out.ops.push(`q /${gs} gs /${name} Do Q`);
      return;
    }
    // A drop shadow (v0.251.0): PDF has no blur, so a sharp copy goes under.
    if (spec.effects?.some((e) => e.kind === 'shadow')) {
      const copy = shadowCopy(spec);
      if (copy) await this.drawSpec(out, copy);
      await this.drawSpec(out, withoutShadow(spec));
      return;
    }
    // An appearance stack (v0.250.0): each paint in order, bottom first.
    // Arrowheads (v0.254.0) likewise: the cut line, then the filled heads.
    // A translucent line and its heads draw as one transparency group
    // (`paintGroups`, v0.255.0), so where they overlap it is not darker.
    // A brush stroke (v0.265.0): its art shapes.
    if (hasAppearance(spec) || anyHeads(spec) || anyArt(spec)) {
      for (const g of paintGroups(paintsOf(spec))) {
        if ('part' in g) {
          await this.drawSpec(out, g.part);
          continue;
        }
        const form = await this.group(async (c) => {
          for (const p of g.group) await this.drawSpec(c, p);
        });
        const gs = this.gsState(out, `/ca ${pdfNum(g.opacity)} /CA ${pdfNum(g.opacity)}`);
        const name = this.name('F');
        out.xobjects.set(name, form);
        out.ops.push(`q /${gs} gs /${name} Do Q`);
      }
      return;
    }
    // A width profile (v0.248.0): its outline, filled (PDF strokes are one width).
    if (hasWidths(spec.stroke)) {
      if (spec.fill) await this.drawSpec(out, { ...spec, stroke: undefined });
      const band = widthStrokeAsFill(spec);
      if (band) await this.drawSpec(out, band);
      return;
    }
    const f = spec.fill;
    // A freeform gradient or mesh (v0.268.0): its image over the shape's box,
    // clipped to the shape (at most 2048 px on the long side).
    const fbox = hasField(f) && f.opacity > 0 ? geometryBox([spec]) : null;
    const fclip = fbox && fbox.width > 0 && fbox.height > 0 ? this.pathOps(spec, true) : '';
    if (fbox && fclip && hasField(f)) {
      const k = Math.min(1, 2048 / Math.max(fbox.width, fbox.height));
      const pw = Math.max(1, Math.round(fbox.width * k));
      const ph = Math.max(1, Math.round(fbox.height * k));
      const img = fieldImage(f.field, fbox, pw, ph, [f.color[0], f.color[1], f.color[2], 1]);
      const rgba = new Uint8ClampedArray(img.length);
      for (let i = 0; i < img.length; i++) rgba[i] = Math.round(img[i] * 255);
      out.ops.push('q', fclip, spec.fillRule === 'nonzero' ? 'W n' : 'W* n');
      if (f.opacity < 1) out.ops.push(`/${this.gsState(out, `/ca ${pdfNum(f.opacity)}`)} gs`);
      await this.drawRaster(out, { x: fbox.x, y: fbox.y, width: fbox.width, height: fbox.height, pxWidth: pw, pxHeight: ph, rgba });
      out.ops.push('Q');
    }
    // A pattern fill (v0.266.0): clipped to the shape, each tile clipped to
    // its cell and its shapes drawn as paths; a translucent fill is one
    // transparency group, so overlapping tiles do not show darker. Too fine
    // a pattern to write tile by tile falls through to its colour.
    const box = hasPattern(f) && f.opacity > 0 ? geometryBox([spec]) : null;
    const tiles = box && hasPattern(f) ? patternTiles(f, box) : null;
    const clipPath = tiles ? this.pathOps(spec, true) : '';
    if (fbox && fclip) {
      // drawn above
    } else if (tiles && clipPath) {
      const draw = async (c: Content): Promise<void> => {
        c.ops.push('q', clipPath, spec.fillRule === 'nonzero' ? 'W n' : 'W* n');
        for (const t of tiles) {
          const cell = this.pathOps({ subpaths: [{ closed: true, anchors: t.cell.map((p) => ({ x: p.x, y: p.y, kind: 'corner' as const })) }] }, true);
          c.ops.push('q', cell, 'W n');
          for (const shape of t.shapes) await this.drawSpec(c, shape);
          c.ops.push('Q');
        }
        c.ops.push('Q');
      };
      if (f!.opacity < 1) {
        const form = await this.group(draw);
        const gs = this.gsState(out, `/ca ${pdfNum(f!.opacity)} /CA ${pdfNum(f!.opacity)}`);
        const name = this.name('F');
        out.xobjects.set(name, form);
        out.ops.push(`q /${gs} gs /${name} Do Q`);
      } else await draw(out);
    } else if (f && f.opacity > 0) {
      const path = this.pathOps(spec, true);
      if (path) {
        const op = spec.fillRule === 'nonzero' ? 'f' : 'f*';
        const g = f.gradient;
        const usable = !!g && Math.abs(g.transform.a * g.transform.d - g.transform.b * g.transform.c) > 1e-12;
        // Stops of different opacity: a soft mask whose luminosity is the same
        // gradient in grey, ramping through the stops' opacity (× the fill's).
        // A uniform opacity is a plain alpha.
        const varying = usable && g!.stops.some((x) => Math.abs(x.opacity - g!.stops[0].opacity) > 1e-3);
        out.ops.push('q');
        if (varying) {
          const mask = await this.group(async (c) => {
            c.ops.push(`/Pattern cs /${await this.gradientPattern(c, g!, 'gray', f.opacity)} scn`, path, op);
          }, 'DeviceGray');
          out.ops.push(`/${this.gsState(out, `/SMask << /Type /Mask /S /Luminosity /G ${mask} 0 R >>`)} gs`);
        } else {
          const alpha = f.opacity * (g ? g.stops[0]?.opacity ?? 1 : 1);
          if (alpha < 1) out.ops.push(`/${this.gsState(out, `/ca ${pdfNum(alpha)}`)} gs`);
        }
        if (usable) {
          out.ops.push(`/Pattern cs /${await this.gradientPattern(out, g)} scn`);
        } else {
          out.ops.push(`${f.color.map(pdfNum).join(' ')} rg`);
        }
        out.ops.push(path, op, 'Q');
      }
    }
    const s = spec.stroke;
    if (s && s.kind === 'plain' && s.size > 0 && s.opacity > 0) {
      const path = this.pathOps(spec, false);
      if (path) {
        const k = this.scale;
        out.ops.push('q');
        if (s.opacity < 1) out.ops.push(`/${this.gsState(out, `/CA ${pdfNum(s.opacity)}`)} gs`);
        const dash = s.dash ?? [];
        const validDash = dash.length > 0 && dash.every((d) => Number.isFinite(d) && d >= 0) && dash.some((d) => d > 0);
        out.ops.push(
          `${s.color.map(pdfNum).join(' ')} RG`,
          `${pdfNum(s.size * k)} w`,
          `${CAP[s.cap ?? DEFAULT_CAP] ?? 1} J`,
          `${JOIN[s.join ?? DEFAULT_JOIN] ?? 1} j`,
          `${pdfNum(Math.max(1, s.miterLimit ?? DEFAULT_MITER_LIMIT))} M`,
          `[${validDash ? dash.map((d) => pdfNum(d * k)).join(' ') : ''}] 0 d`,
          path,
          'S',
          'Q',
        );
      }
    }
  }

  /** Live text: each glyph shown from its font, at its own text matrix. */
  drawText(out: Content, runs: PdfTextRun[]): void {
    const m = this.m;
    for (const run of runs) {
      if (!run.glyphs.length || run.opacity <= 0) continue;
      const font = this.fonts.get(run.font);
      out.fonts.set(font.name, font.obj);
      out.ops.push('q');
      if (run.opacity < 1) out.ops.push(`/${this.gsState(out, `/ca ${pdfNum(run.opacity)}`)} gs`);
      out.ops.push(`${run.color.map((v) => pdfNum(Math.max(0, Math.min(1, v)))).join(' ')} rg`, 'BT', `/${font.name} 1 Tf`);
      for (const { glyph, m: g } of run.glyphs) {
        const id = font.sub.include(glyph);
        // Text space (the em, y up) → page: our page map after the glyph's.
        const T = [
          m.a * g.a + m.c * g.b,
          m.b * g.a + m.d * g.b,
          m.a * g.c + m.c * g.d,
          m.b * g.c + m.d * g.d,
          m.a * g.e + m.c * g.f + m.e,
          m.b * g.e + m.d * g.f + m.f,
        ];
        out.ops.push(`${T.map(pdfNum).join(' ')} Tm ${glyphHex([id])} Tj`);
      }
      out.ops.push('ET', 'Q');
    }
  }

  /** An RGB image XObject (alpha as its soft mask), placed at its bounds. */
  async drawRaster(out: Content, r: Raster): Promise<void> {
    const n = r.pxWidth * r.pxHeight;
    const rgb = new Uint8Array(n * 3);
    const alpha = new Uint8Array(n);
    let opaque = true;
    for (let i = 0; i < n; i++) {
      rgb[i * 3] = r.rgba[i * 4];
      rgb[i * 3 + 1] = r.rgba[i * 4 + 1];
      rgb[i * 3 + 2] = r.rgba[i * 4 + 2];
      alpha[i] = r.rgba[i * 4 + 3];
      if (alpha[i] !== 255) opaque = false;
    }
    let smask = '';
    if (!opaque) {
      const sm = this.pdf.alloc();
      await this.pdf.stream(sm, `/Type /XObject /Subtype /Image /Width ${r.pxWidth} /Height ${r.pxHeight} /ColorSpace /DeviceGray /BitsPerComponent 8`, alpha);
      smask = ` /SMask ${sm} 0 R`;
    }
    const im = this.pdf.alloc();
    await this.pdf.stream(im, `/Type /XObject /Subtype /Image /Width ${r.pxWidth} /Height ${r.pxHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8${smask}`, rgb);
    const name = this.name('I');
    out.xobjects.set(name, im);
    out.ops.push(`q ${this.imageMatrix(r)} cm /${name} Do Q`);
  }

  /** The `cm` that puts the unit square (an image) on a raster's rect. */
  private imageMatrix(r: Raster): string {
    const m = this.m;
    // Unit (u, v), v up → doc (x + u·w, y + (1 − v)·h) → page.
    const a = m.a * r.width;
    const b = m.b * r.width;
    const c = -(m.c * r.height);
    const d = -(m.d * r.height);
    const e = m.a * r.x + m.c * (r.y + r.height) + m.e;
    const f = m.b * r.x + m.d * (r.y + r.height) + m.f;
    return [a, b, c, d, e, f].map(pdfNum).join(' ');
  }

  /** A transparency group holding what `fill` draws: a form XObject. */
  private async group(fill: (c: Content) => Promise<void>, colorSpace?: 'DeviceGray'): Promise<number> {
    const inner = new Content();
    await fill(inner);
    const n = this.pdf.alloc();
    const box = `[0 0 ${pdfNum(this.page.widthPt)} ${pdfNum(this.page.heightPt)}]`;
    await this.pdf.stream(
      n,
      `/Type /XObject /Subtype /Form /BBox ${box} /Group << /S /Transparency${colorSpace ? ` /CS /${colorSpace}` : ''} >> /Resources ${inner.resources()}`,
      inner.ops.join('\n'),
    );
    return n;
  }

  async drawNode(out: Content, node: PdfNode): Promise<void> {
    if (node.kind === 'empty' || !node.visible || node.opacity <= 0) return;
    const body = async (c: Content) => {
      if (node.kind === 'group') for (const ch of node.children) await this.drawNode(c, ch);
      else if (node.kind === 'vector') {
        const clips = clipLookup(clipInfo(node.tree), node.specs);
        // Line jumps (v0.255.0): a connector that jumps draws as its jumped copy.
        const jumped = jumpedShapes(node.specs);
        for (const s of node.specs) {
          if (clips?.skips(s)) continue; // a clipping path, or a hidden group's shape
          const chain = clips?.clipsOf(s);
          if (chain?.length) {
            c.ops.push('q');
            for (const cp of chain) c.ops.push(this.pathOps(cp, true), cp.fillRule === 'nonzero' ? 'W n' : 'W* n');
            await this.drawSpec(c, jumped.get(s) ?? s);
            c.ops.push('Q');
          } else await this.drawSpec(c, jumped.get(s) ?? s);
        }
      }
      else if (node.kind === 'text') {
        for (const part of node.parts) {
          for (const s of part.below) await this.drawSpec(c, s);
          this.drawText(c, part.runs);
          for (const s of part.above) await this.drawSpec(c, s);
        }
      } else await this.drawRaster(c, node.raster);
    };
    const bm = PDF_BLEND[node.blendMode ?? ''];
    if (node.opacity >= 1 && !bm && !node.mask) return body(out);
    const form = await this.group(body);
    const parts = [`/ca ${pdfNum(node.opacity)} /CA ${pdfNum(node.opacity)}`];
    if (bm) parts.push(`/BM /${bm}`);
    if (node.mask) {
      const mask = node.mask;
      // The mask's luminosity, as a gray group: white shows, black hides.
      const g = await this.group(async (c) => {
        const gray = new Uint8ClampedArray(mask.pxWidth * mask.pxHeight * 4);
        for (let i = 0; i < mask.pxWidth * mask.pxHeight; i++) {
          gray[i * 4] = gray[i * 4 + 1] = gray[i * 4 + 2] = mask.rgba[i * 4];
          gray[i * 4 + 3] = 255;
        }
        await this.drawRaster(c, { ...mask, rgba: gray });
      }, 'DeviceGray');
      parts.push(`/SMask << /Type /Mask /S /Luminosity /G ${g} 0 R >>`);
    }
    const gs = this.gsState(out, parts.join(' '));
    const name = this.name('F');
    out.xobjects.set(name, form);
    out.ops.push(`q /${gs} gs /${name} Do Q`);
  }
}

/** Build the PDF: one page per entry. */
export async function buildVectorPdf(pages: VectorPdfPage[], title = 'happypaint'): Promise<Uint8Array> {
  if (!pages.length) throw new Error('A PDF needs at least one page');
  const pdf = new PdfObjects();
  const catalog = pdf.alloc();
  const pagesObj = pdf.alloc();
  const info = pdf.alloc();
  const kids: number[] = [];
  const fonts = new PdfFonts(pdf);
  for (const page of pages) {
    const w = new PageWriter(pdf, page, fonts);
    const content = new Content();
    for (const n of page.nodes) await w.drawNode(content, n);
    const pageN = pdf.alloc();
    const contents = pdf.alloc();
    await pdf.stream(contents, '', content.ops.join('\n'));
    pdf.set(
      pageN,
      `<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${pdfNum(page.widthPt)} ${pdfNum(page.heightPt)}] /Contents ${contents} 0 R /Resources ${content.resources()} /Group << /S /Transparency /CS /DeviceRGB >> >>`,
    );
    kids.push(pageN);
  }
  // The fonts last: by now every glyph a page shows is in its subset.
  for (const [i, f] of fonts.list.entries()) {
    await writePdfFont({ alloc: () => pdf.alloc(), set: (n, b) => pdf.set(n, b), stream: (n, d, data) => pdf.stream(n, d, data) }, f.obj, f.sub, i);
  }
  // sRGB output intent: what our DeviceRGB means (the canvas is sRGB).
  const icc = pdf.alloc();
  await pdf.stream(icc, '/N 3 /Alternate /DeviceRGB', srgbIccProfile());
  const intent = `<< /Type /OutputIntent /S /GTS_PDFA1 /OutputConditionIdentifier (sRGB IEC61966-2.1) /RegistryName (http://www.color.org) /Info (sRGB IEC61966-2.1) /DestOutputProfile ${icc} 0 R >>`;
  pdf.set(catalog, `<< /Type /Catalog /Pages ${pagesObj} 0 R /OutputIntents [${intent}] >>`);
  pdf.set(pagesObj, `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`);
  const safe = title.replace(/[\\()]/g, (c) => `\\${c}`).replace(/[^\x20-\x7e]/g, '?');
  pdf.set(info, `<< /Title (${safe}) /Producer (happypaint) >>`);
  return pdf.bytes(catalog, info);
}
