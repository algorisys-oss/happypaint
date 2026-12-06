import type { FontkitFont, FontkitGlyph } from 'fontkit';
import { textPdfParts } from '../engine/text/text-pdf';
import type { OutlinePiece, TextSpec } from '../engine/text/text-renderer';
import { embeddable, PdfFontSubset } from '../utils/pdf-font';
import type { PdfTextPart } from '../utils/pdf-vector';
import { primeLocalFonts, resolveOutlineFont } from './font-source';
import type { LayerMeta } from '../engine/paint-engine';

/**
 * pdf-text — a text layer's objects as live PDF text (v0.241.17), with the
 * fonts Create Outlines reads (font-source.ts). Null when any object cannot
 * be (engine/text/text-pdf.ts says when): then the whole layer goes as
 * pixels, so a layer never comes out half text, half image.
 */

const usable = new WeakMap<FontkitFont, boolean>();

/** Can this font be embedded? Its outline format, and a trial subset. */
function canEmbed(font: FontkitFont): boolean {
  let ok = usable.get(font);
  if (ok === undefined) {
    try {
      const sub = new PdfFontSubset(font);
      const run = font.layout('a');
      for (const g of run.glyphs) sub.include(g);
      ok = embeddable(font) && sub.encode().length > 0;
    } catch {
      ok = false;
    }
    usable.set(font, ok);
  }
  return ok;
}

const resolve = async (piece: OutlinePiece): Promise<FontkitFont | null> => {
  const font = (await resolveOutlineFont(piece)) as FontkitFont | null;
  return font && canEmbed(font) ? font : null;
};

export async function pdfTextParts(texts: readonly TextSpec[]): Promise<PdfTextPart[] | null> {
  const parts: PdfTextPart[] = [];
  for (const spec of texts) {
    if (!spec.text.length) continue;
    const p = await textPdfParts<FontkitGlyph, FontkitFont>(spec, resolve).catch(() => null);
    if (!p) return null;
    parts.push(p);
  }
  return parts;
}

/** Any text layer in the tree? */
function hasText(layers: readonly LayerMeta[]): boolean {
  return layers.some((l) => !!l.texts?.length || (!!l.children && hasText(l.children)));
}

/**
 * Ask for the installed fonts — straight from the export click, before any
 * await (Chrome prompts only in a gesture) — when the drawing has text.
 */
export function primeFontsForPdf(layers: readonly LayerMeta[]): void {
  if (hasText(layers)) void primeLocalFonts();
}
