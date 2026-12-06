import type { PathSpec, Pt, Subpath } from '../stroke/bezier-path';
import { commandsToSubpaths, type PathCommand } from './outline-paths';
import { cssToRgba, outlineStroke, pieceGlyphs, pieceToDoc, textDecorShapes } from './text-outlines';
import { textOutlineLayout, type OutlinePiece, type TextSpec } from './text-renderer';

/**
 * text-pdf — a text object as live PDF text (v0.241.17): the renderer's own
 * layout (`textOutlineLayout`), each glyph from its font placed exactly where
 * Create Outlines would put its shape (`pieceGlyphs`, `pieceToDoc`), and the
 * parts that are not glyphs as shapes — the background block and the outline
 * below, underlines and strikethroughs above.
 *
 * Null when the object cannot be written as text: a balloon (a drawn frame),
 * or a piece whose font file cannot be had or did not draw it (a fallback
 * font, a synthesized style). The layer then goes into the PDF as pixels, as
 * every text layer did before.
 */

/** What a font must offer: its glyphs, as fontkit gives them. */
export interface PdfTextFont<G> {
  unitsPerEm: number;
  layout(text: string): {
    glyphs: G[];
    positions: { xAdvance: number; yAdvance: number; xOffset: number; yOffset: number }[];
  };
}

type Glyph = { id: number; path: { commands: PathCommand[] } };

/** An em square (y up) → document px. */
export type EmMap = { a: number; b: number; c: number; d: number; e: number; f: number };

export interface TextPdfRun<F, G> {
  font: F;
  color: [number, number, number];
  opacity: number;
  glyphs: { glyph: G; m: EmMap }[];
}

export interface TextPdfParts<F, G> {
  below: PathSpec[];
  runs: TextPdfRun<F, G>[];
  above: PathSpec[];
}

export async function textPdfParts<G extends Glyph, F extends PdfTextFont<G>>(
  spec: TextSpec,
  resolve: (piece: OutlinePiece) => Promise<F | null>,
): Promise<TextPdfParts<F, G> | null> {
  if (spec.balloon) return null;
  const L = textOutlineLayout(spec);
  if (!L) return { below: [], runs: [], above: [] };
  const runs: TextPdfRun<F, G>[] = [];
  const contours: Subpath[] = [];
  for (const piece of L.pieces) {
    const font = await resolve(piece);
    if (!font) return null;
    const placed = pieceGlyphs(piece, font);
    if (!placed) return null;
    if (!placed.glyphs.length) continue;
    const frame = pieceToDoc(spec, piece);
    const size = piece.size;
    const s = placed.scale;
    const c = cssToRgba(piece.color);
    const last = runs[runs.length - 1];
    const run: TextPdfRun<F, G> =
      last && last.font === font && last.opacity === c.a && last.color.every((v, i) => v === c.rgb[i])
        ? last
        : { font, color: c.rgb, opacity: c.a, glyphs: [] };
    if (run !== last) runs.push(run);
    for (const { glyph, x, y } of placed.glyphs) {
      const o = frame(x, y);
      const u = frame(x + size, y);
      const v = frame(x, y - size);
      run.glyphs.push({ glyph, m: { a: u.x - o.x, b: u.y - o.y, c: v.x - o.x, d: v.y - o.y, e: o.x, f: o.y } });
      if (L.outline) contours.push(...commandsToSubpaths(glyph.path.commands, (fx, fy): Pt => frame(x + fx * s, y - fy * s)));
    }
  }
  const decor = textDecorShapes(spec, L);
  const stroke = outlineStroke(L, contours);
  return { below: stroke ? [...decor.below, stroke] : decor.below, runs, above: decor.above };
}
