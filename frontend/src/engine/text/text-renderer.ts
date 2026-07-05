import type { Rect } from '../history/history';

/**
 * text-renderer — rasterizes an editable TextSpec onto a 2D canvas so it can be
 * uploaded into a layer's GPU texture. The specs are kept on the layer (see
 * `Layer.texts`) so the text stays re-editable: editing re-rasterizes.
 *
 * All geometry is in document pixels. The output canvas is document-sized so the
 * text lands at its absolute (x, y); the returned bbox is the tight dirty region.
 */

export type TextAlign = 'left' | 'center' | 'right';

/**
 * A run of consecutive characters sharing one style (rich text, v0.140.0 —
 * see docs/rich-text-spec.md). Every field falls back to the object-level
 * TextSpec value; `strikethrough` exists only per-run.
 */
export interface TextStyleRun {
  /** Run text (may contain newlines). */
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  /** Hex fill colour; falls back to spec.color. */
  color?: string;
  fontSizePx?: number;
  fontFamily?: string;
}

export interface TextSpec {
  /** The text content (may contain newlines). Always the plain mirror of
   *  `runs` when runs are present (the canonical fallback for old readers,
   *  hit tests and the plain editor). */
  text: string;
  /**
   * Per-character styling as style runs (rich text). When present, layout
   * and drawing use the runs; when absent, rendering is identical to the
   * classic whole-object styling. `text` must equal the joined run texts.
   */
  runs?: TextStyleRun[];
  /** CSS font-family value — a built-in stack or a loaded custom family name. */
  fontFamily: string;
  /** Font size in document px. */
  fontSizePx: number;
  /** Fill (foreground) colour as hex (#rrggbb). */
  color: string;
  /**
   * Optional background fill behind the text block (hex). Absent/undefined =
   * transparent (no background — the default). A small padding around the
   * glyphs gives a label/badge look; the block rotates with the text.
   */
  bgColor?: string;
  /** Outline (stroke) width in document px around the glyphs; 0/absent = none. */
  outlineWidth?: number;
  /** Outline colour as hex; defaults to black when an outline width is set. */
  outlineColor?: string;
  /** Underline rule under each line (in the fill colour). */
  underline?: boolean;
  align: TextAlign;
  /** Line height as a multiple of fontSizePx (e.g. 1.2). */
  lineHeight: number;
  bold: boolean;
  italic: boolean;
  /** Letter spacing in document px. */
  letterSpacing: number;
  /** Anchor: top-left of the text block, document px. */
  x: number;
  y: number;
  /** Optional wrap width in document px; when set, words wrap to this width. */
  boxWidth?: number;
  /** Rotation in radians, about the anchor (x, y). */
  rotation: number;
}

export const DEFAULT_TEXT: Omit<TextSpec, 'x' | 'y' | 'text' | 'color'> = {
  fontFamily: 'system-ui, sans-serif',
  fontSizePx: 32,
  align: 'left',
  lineHeight: 1.2,
  bold: false,
  italic: false,
  letterSpacing: 0,
  rotation: 0,
};

/** The CSS `font` shorthand for a spec (also used to style the editor textarea). */
export function fontShorthand(spec: Pick<TextSpec, 'bold' | 'italic' | 'fontSizePx' | 'fontFamily'>): string {
  const style = spec.italic ? 'italic ' : '';
  const weight = spec.bold ? '700 ' : '400 ';
  return `${style}${weight}${spec.fontSizePx}px ${spec.fontFamily}`;
}

/** Joined plain text of a run list (the `spec.text` mirror). */
export function runsPlainText(runs: TextStyleRun[]): string {
  return runs.map((r) => r.text).join('');
}

/** Scale every run's font-size override by `k` (object transforms scale
 *  spec.fontSizePx; per-run sizes must keep their ratios). */
export function scaleRunSizes(runs: TextStyleRun[] | undefined, k: number): TextStyleRun[] | undefined {
  return runs?.map((r) => (r.fontSizePx != null ? { ...r, fontSizePx: r.fontSizePx * k } : r));
}

const runSize = (spec: TextSpec, run: TextStyleRun): number => run.fontSizePx ?? spec.fontSizePx;

function runFontShorthand(spec: TextSpec, run: TextStyleRun): string {
  const style = (run.italic ?? spec.italic) ? 'italic ' : '';
  const weight = (run.bold ?? spec.bold) ? '700 ' : '400 ';
  return `${style}${weight}${runSize(spec, run)}px ${run.fontFamily ?? spec.fontFamily}`;
}

/** Font/tracking for one run; runs draw left-aligned from computed x. */
function applyRunFont(ctx: CanvasRenderingContext2D, spec: TextSpec, run: TextStyleRun): void {
  ctx.font = runFontShorthand(spec, run);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  try {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing =
      `${spec.letterSpacing}px`;
  } catch {
    /* not supported — proceed without tracking */
  }
}

interface RichFrag {
  text: string;
  run: TextStyleRun;
  width: number;
  ws: boolean;
}

interface RichLine {
  frags: RichFrag[];
  width: number;
  height: number;
  /** Shared alphabetic baseline, offset from the line's top. */
  baseline: number;
}

interface RichLayout {
  lines: RichLine[];
  blockW: number;
  blockH: number;
  /** Largest run size drawn — sizes the bg pad like fontSizePx does. */
  maxSize: number;
}

/**
 * Run-aware layout: greedy word-wrap where a word spanning several runs
 * ("bo|ld" split across styles) wraps as ONE unit; per-line height from the
 * line's largest run; all runs on a shared alphabetic baseline placed so a
 * single-style line reproduces the legacy `textBaseline:'top'` position
 * exactly (top = ascent above baseline). See docs/rich-text-spec.md.
 */
function layoutRuns(ctx: CanvasRenderingContext2D, spec: TextSpec): RichLayout {
  const measure = (text: string, run: TextStyleRun): number => {
    applyRunFont(ctx, spec, run);
    return ctx.measureText(text).width;
  };

  // Tokens: whole words (possibly multi-run), whitespace, newlines.
  interface Token {
    frags: RichFrag[];
    width: number;
    ws?: boolean;
    nl?: boolean;
  }
  const tokens: Token[] = [];
  for (const run of spec.runs ?? []) {
    for (const part of run.text.split(/(\n)/)) {
      if (!part) continue;
      if (part === '\n') {
        tokens.push({ frags: [], width: 0, nl: true });
        continue;
      }
      for (const piece of part.split(/(\s+)/)) {
        if (!piece) continue;
        const ws = /^\s+$/.test(piece);
        const frag: RichFrag = { text: piece, run, width: measure(piece, run), ws };
        const last = tokens[tokens.length - 1];
        if (!ws && last && !last.ws && !last.nl) {
          last.frags.push(frag); // word continues across a run boundary
          last.width += frag.width;
        } else {
          tokens.push({ frags: [frag], width: frag.width, ws });
        }
      }
    }
  }

  // Greedy wrap (trailing whitespace trimmed off each line, like the plain path).
  const maxW = spec.boxWidth && spec.boxWidth > 0 ? spec.boxWidth : Infinity;
  const raw: { frags: RichFrag[]; width: number }[] = [];
  let cur: { frags: RichFrag[]; width: number } = { frags: [], width: 0 };
  const pushLine = () => {
    while (cur.frags.length > 0 && cur.frags[cur.frags.length - 1].ws) {
      cur.width -= cur.frags.pop()!.width;
    }
    raw.push(cur);
    cur = { frags: [], width: 0 };
  };
  for (const t of tokens) {
    if (t.nl) {
      pushLine();
      continue;
    }
    if (cur.width + t.width > maxW && cur.frags.some((f) => !f.ws)) {
      pushLine();
      if (t.ws) continue; // the wrapping space doesn't start the next line
    }
    cur.frags.push(...t.frags);
    cur.width += t.width;
  }
  pushLine();

  let maxSizeAll = 0;
  const lines: RichLine[] = raw.map((l) => {
    const maxSize = l.frags.length
      ? Math.max(...l.frags.map((f) => runSize(spec, f.run)))
      : spec.fontSizePx;
    maxSizeAll = Math.max(maxSizeAll, maxSize);
    const height = maxSize * spec.lineHeight;
    const halfLeading = (height - maxSize) / 2;
    // Baseline offset below the line top for the line's largest font,
    // measured as the distance between the 'top' and 'alphabetic' baseline
    // anchors: fontBoundingBoxAscent is reported relative to the CURRENT
    // textBaseline, so the difference of the two readings is exactly where
    // the legacy path (textBaseline:'top') put the alphabetic baseline —
    // single-style runs land pixel-identical to the classic renderer.
    let ascent = 0.8 * maxSize;
    const big = l.frags.find((f) => runSize(spec, f.run) === maxSize);
    if (big) {
      applyRunFont(ctx, spec, big.run); // leaves textBaseline='alphabetic'
      const ma = ctx.measureText('Mg');
      ctx.textBaseline = 'top';
      const mt = ctx.measureText('Mg');
      ctx.textBaseline = 'alphabetic';
      if (ma.fontBoundingBoxAscent && typeof mt.fontBoundingBoxAscent === 'number') {
        ascent = ma.fontBoundingBoxAscent - mt.fontBoundingBoxAscent;
      }
    }
    return { frags: l.frags, width: l.width, height, baseline: halfLeading + ascent };
  });

  const blockW = spec.boxWidth ?? Math.max(0, ...lines.map((l) => l.width));
  const blockH = lines.reduce((s, l) => s + l.height, 0);
  return { lines, blockW, blockH, maxSize: maxSizeAll || spec.fontSizePx };
}

/** Draw a runs-bearing spec (translate/rotate/bg like the plain path). */
function drawSpecRuns(ctx: CanvasRenderingContext2D, spec: TextSpec): Aabb | null {
  const L = layoutRuns(ctx, spec);
  ctx.save();
  ctx.translate(spec.x, spec.y);
  if (spec.rotation) ctx.rotate(spec.rotation);
  const pad = spec.bgColor ? L.maxSize * 0.18 : 0;
  if (spec.bgColor) {
    ctx.fillStyle = spec.bgColor;
    ctx.fillRect(-pad, -pad, L.blockW + pad * 2, L.blockH + pad * 2);
  }
  const ow = spec.outlineWidth ?? 0;
  let top = 0;
  for (const line of L.lines) {
    const left =
      spec.align === 'center' ? (L.blockW - line.width) / 2 : spec.align === 'right' ? L.blockW - line.width : 0;
    const by = top + line.baseline;
    if (ow > 0) {
      ctx.strokeStyle = spec.outlineColor ?? '#000000';
      ctx.lineWidth = ow * 2;
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      let x = left;
      for (const f of line.frags) {
        applyRunFont(ctx, spec, f.run);
        ctx.strokeText(f.text, x, by);
        x += f.width;
      }
    }
    let x = left;
    for (const f of line.frags) {
      applyRunFont(ctx, spec, f.run);
      ctx.fillStyle = f.run.color ?? spec.color;
      ctx.fillText(f.text, x, by);
      const size = runSize(spec, f.run);
      const thick = Math.max(1, size * 0.06);
      if (f.run.underline) ctx.fillRect(x, by + size * 0.1, f.width, thick);
      if (f.run.strikethrough) ctx.fillRect(x, by - size * 0.28, f.width, thick);
      x += f.width;
    }
    top += line.height;
  }
  ctx.restore();
  return specAabb(spec, L.blockW, L.blockH, Math.max(pad, ow));
}

/** Block metrics from whichever layout path applies (runs vs plain). */
function blockMetrics(ctx: CanvasRenderingContext2D, spec: TextSpec): { blockW: number; blockH: number } {
  if (spec.runs && spec.runs.length > 0) {
    const L = layoutRuns(ctx, spec);
    return { blockW: L.blockW, blockH: L.blockH };
  }
  const L = layoutSpec(ctx, spec);
  return { blockW: L.blockW, blockH: L.blockH };
}

/** Greedy word-wrap to `maxWidth`; honours explicit newlines. */
function layoutLines(ctx: CanvasRenderingContext2D, text: string, maxWidth?: number): string[] {
  const paragraphs = text.split('\n');
  if (!maxWidth || maxWidth <= 0) return paragraphs;
  const out: string[] = [];
  for (const para of paragraphs) {
    const words = para.split(/(\s+)/); // keep whitespace tokens
    let line = '';
    for (const w of words) {
      const trial = line + w;
      if (ctx.measureText(trial).width > maxWidth && line.trim() !== '') {
        out.push(line.replace(/\s+$/, ''));
        line = w.replace(/^\s+/, '');
      } else {
        line = trial;
      }
    }
    out.push(line.replace(/\s+$/, ''));
  }
  return out;
}

/** Axis-aligned float bounds (document space). */
interface Aabb {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Apply a spec's font/alignment/tracking to a ctx (needed before measuring). */
function applyFont(ctx: CanvasRenderingContext2D, spec: TextSpec): void {
  ctx.font = fontShorthand(spec);
  ctx.textBaseline = 'top';
  ctx.textAlign = spec.align;
  // letterSpacing is supported on modern Canvas2D; ignored where unavailable.
  try {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing =
      `${spec.letterSpacing}px`;
  } catch {
    /* not supported — proceed without tracking */
  }
}

interface Layout {
  lines: string[];
  lineH: number;
  halfLeading: number;
  blockW: number;
  blockH: number;
  anchorDx: number;
}

/** Lay out a spec's lines + block metrics (ctx must outlive this; font applied). */
function layoutSpec(ctx: CanvasRenderingContext2D, spec: TextSpec): Layout {
  applyFont(ctx, spec);
  const lines = layoutLines(ctx, spec.text, spec.boxWidth);
  const lineH = spec.fontSizePx * spec.lineHeight;
  // CSS centres each glyph in its line box (half-leading); match it so committed
  // text lands exactly where the editor textarea showed it.
  const halfLeading = (lineH - spec.fontSizePx) / 2;
  const blockW = spec.boxWidth ?? Math.max(0, ...lines.map((l) => ctx.measureText(l).width));
  // X offset of the alignment anchor within the block.
  const anchorDx = spec.align === 'center' ? blockW / 2 : spec.align === 'right' ? blockW : 0;
  return { lines, lineH, halfLeading, blockW, blockH: lines.length * lineH, anchorDx };
}

/** The spec's block [0,blockW]×[0,blockH] (optionally padded for a background)
 *  mapped through translate+rotate → AABB. */
function specAabb(spec: TextSpec, blockW: number, blockH: number, pad = 0): Aabb {
  const cos = Math.cos(spec.rotation);
  const sin = Math.sin(spec.rotation);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [lx, ly] of [
    [-pad, -pad],
    [blockW + pad, -pad],
    [-pad, blockH + pad],
    [blockW + pad, blockH + pad],
  ]) {
    const x = spec.x + lx * cos - ly * sin;
    const y = spec.y + lx * sin + ly * cos;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return { minX, minY, maxX, maxY };
}

/** Extra extent (doc px) the spec draws beyond the text block: bg pad / outline. */
function specPad(spec: TextSpec): number {
  const padSize = spec.runs?.length
    ? Math.max(...spec.runs.map((r) => r.fontSizePx ?? spec.fontSizePx))
    : spec.fontSizePx;
  const bg = spec.bgColor ? padSize * 0.18 : 0;
  return Math.max(bg, spec.outlineWidth ?? 0);
}

/** Left edge of a drawn line given the alignment anchor (matches ctx.textAlign). */
function lineLeft(align: TextAlign, anchorDx: number, lineW: number): number {
  return align === 'center' ? anchorDx - lineW / 2 : align === 'right' ? anchorDx - lineW : anchorDx;
}

/** Draw one spec onto an existing ctx; returns its float AABB, or null if empty. */
function drawSpec(ctx: CanvasRenderingContext2D, spec: TextSpec): Aabb | null {
  if (spec.text.length === 0) return null;
  if (spec.runs && spec.runs.length > 0) return drawSpecRuns(ctx, spec);
  const L = layoutSpec(ctx, spec);
  ctx.save();
  ctx.translate(spec.x, spec.y);
  if (spec.rotation) ctx.rotate(spec.rotation);
  // Optional background block behind the glyphs (padded by a fraction of the
  // font size for a label/badge look). Drawn first so the text sits on top.
  if (spec.bgColor) {
    const pad = spec.fontSizePx * 0.18;
    ctx.fillStyle = spec.bgColor;
    ctx.fillRect(-pad, -pad, L.blockW + pad * 2, L.blockH + pad * 2);
  }
  // Outline: stroke each line *under* the fill so the fill sits on top and only
  // the outer half of the stroke shows (a clean outline of width ≈ outlineWidth).
  const ow = spec.outlineWidth ?? 0;
  if (ow > 0) {
    ctx.strokeStyle = spec.outlineColor ?? '#000000';
    ctx.lineWidth = ow * 2;
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    L.lines.forEach((line, i) => ctx.strokeText(line, L.anchorDx, i * L.lineH + L.halfLeading));
  }
  ctx.fillStyle = spec.color;
  L.lines.forEach((line, i) => ctx.fillText(line, L.anchorDx, i * L.lineH + L.halfLeading));
  // Underline: a rule just below each line's baseline, in the fill colour.
  if (spec.underline) {
    const thick = Math.max(1, spec.fontSizePx * 0.06);
    ctx.fillStyle = spec.color;
    L.lines.forEach((line, i) => {
      if (!line) return;
      const lw = ctx.measureText(line).width;
      const x = lineLeft(spec.align, L.anchorDx, lw);
      const y = i * L.lineH + L.halfLeading + spec.fontSizePx * 0.92;
      ctx.fillRect(x, y, lw, thick);
    });
  }
  ctx.restore();
  return specAabb(spec, L.blockW, L.blockH, specPad(spec));
}

/** Padded integer rect from a float AABB, clamped to the document; null if empty. */
function bboxOf(a: Aabb, docWidth: number, docHeight: number, pad = 2): Rect | null {
  const x = Math.max(0, Math.floor(a.minX - pad));
  const y = Math.max(0, Math.floor(a.minY - pad));
  const width = Math.min(docWidth, Math.ceil(a.maxX + pad)) - x;
  const height = Math.min(docHeight, Math.ceil(a.maxY + pad)) - y;
  if (width <= 0 || height <= 0) return null;
  return { x, y, width, height };
}

// A throwaway ctx for measuring text bounds without allocating a doc-sized canvas.
let measureCtx: CanvasRenderingContext2D | null | undefined;
function measuringCtx(): CanvasRenderingContext2D | null {
  if (measureCtx === undefined) measureCtx = document.createElement('canvas').getContext('2d');
  return measureCtx;
}

/**
 * Tight integer bounds (document px) of a single text object, without drawing it
 * — for per-object hit-testing on a multi-text layer. Null when text is empty.
 */
export function textSpecBounds(spec: TextSpec): Rect | null {
  if (spec.text.length === 0) return null;
  const ctx = measuringCtx();
  if (!ctx) return null;
  const L = blockMetrics(ctx, spec);
  const a = specAabb(spec, L.blockW, L.blockH, specPad(spec));
  return {
    x: Math.floor(a.minX),
    y: Math.floor(a.minY),
    width: Math.ceil(a.maxX) - Math.floor(a.minX),
    height: Math.ceil(a.maxY) - Math.floor(a.minY),
  };
}

interface QuadPoint {
  x: number;
  y: number;
}

/**
 * Oriented bounding quad of a single text object in document space — the four
 * block corners (TL, TR, BR, BL) rotated by `spec.rotation` about the anchor
 * (the same translate+rotate `drawSpec`/`specAabb` use), plus the block centre.
 * Unlike `textSpecBounds` (an axis-aligned AABB) this hugs rotated text, so a
 * transform box drawn from it sits tight on the glyphs at any rotation. Null
 * when the text is empty.
 */
export function textObjectQuad(
  spec: TextSpec,
): { corners: QuadPoint[]; center: QuadPoint } | null {
  if (spec.text.length === 0) return null;
  const ctx = measuringCtx();
  if (!ctx) return null;
  const L = blockMetrics(ctx, spec);
  const cos = Math.cos(spec.rotation);
  const sin = Math.sin(spec.rotation);
  const at = (lx: number, ly: number): QuadPoint => ({
    x: spec.x + lx * cos - ly * sin,
    y: spec.y + lx * sin + ly * cos,
  });
  return {
    corners: [at(0, 0), at(L.blockW, 0), at(L.blockW, L.blockH), at(0, L.blockH)],
    center: at(L.blockW / 2, L.blockH / 2),
  };
}

/**
 * Rasterize a list of text objects onto one document-sized canvas (drawn in
 * order, later objects on top). Returns the canvas plus the union bbox of all
 * drawn text, or a zero-area bbox when nothing is drawn.
 */
export function rasterizeTexts(
  specs: TextSpec[],
  docWidth: number,
  docHeight: number,
  ss = 1,
): { canvas: HTMLCanvasElement; bbox: Rect } {
  const canvas = document.createElement('canvas');
  canvas.width = docWidth * ss;
  canvas.height = docHeight * ss;
  const empty: Rect = { x: 0, y: 0, width: 0, height: 0 };
  const ctx = canvas.getContext('2d');
  if (!ctx) return { canvas, bbox: empty };
  // Supersample for crisp on-canvas zoom: draw at `ss`× into a larger canvas;
  // glyph geometry is in doc coords, so just scale the context. (bbox stays in
  // doc coords — unused for the display path.)
  if (ss !== 1) ctx.scale(ss, ss);

  let union: Aabb | null = null;
  for (const spec of specs) {
    const a = drawSpec(ctx, spec);
    if (!a) continue;
    union = union
      ? {
          minX: Math.min(union.minX, a.minX),
          minY: Math.min(union.minY, a.minY),
          maxX: Math.max(union.maxX, a.maxX),
          maxY: Math.max(union.maxY, a.maxY),
        }
      : a;
  }
  return { canvas, bbox: (union && bboxOf(union, docWidth, docHeight)) ?? empty };
}
