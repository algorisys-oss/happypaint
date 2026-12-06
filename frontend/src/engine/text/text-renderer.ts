import type { Rect } from '../history/history';
import { alignToPath, pathPolyline, placeGlyphs, placedBounds, type LocalBox, type PlacedGlyph, type TextPath } from './text-on-path';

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

/**
 * A speech balloon around a text object (docs/manga-spec.md P3).
 *
 * It rides on `TextSpec` rather than becoming a new layer kind, because it is a
 * generalisation of the shipped `bgColor` — already a degenerate balloon (a
 * padded rectangle behind the glyphs). That means **zero format work**:
 * `texts[]` is serialized whole at every site, so a balloon persists, replays
 * and round-trips through every carrier without touching one of them.
 */
export interface BalloonSpec {
  /** Outline style. `burst` is the shouting one; `cloud` the thought bubble. */
  shape: BalloonShape;
  /** Interior fill (hex). */
  fill: string;
  /** Outline colour (hex); absent ⇒ no outline. */
  stroke?: string;
  /** Outline width in doc px. */
  strokeWidth?: number;
  /** Padding around the text block, as a multiple of the font size. */
  pad?: number;
  /**
   * Tail tip, in the object's LOCAL block coordinates — so it rotates with the
   * balloon through the same translate+rotate everything else uses, instead of
   * needing its own transform. Absent ⇒ no tail.
   */
  tail?: { x: number; y: number; width?: number };
}

export type BalloonShape = 'oval' | 'rounded' | 'burst' | 'cloud';

/** Field-wise balloon equality (absent ≡ absent); key order does not matter. */
export function sameBalloon(a: BalloonSpec | undefined, b: BalloonSpec | undefined): boolean {
  if (!a || !b) return !a && !b;
  return (
    a.shape === b.shape && a.fill === b.fill && a.stroke === b.stroke &&
    a.strokeWidth === b.strokeWidth && a.pad === b.pad &&
    a.tail?.x === b.tail?.x && a.tail?.y === b.tail?.y && a.tail?.width === b.tail?.width
  );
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
  /** Speech balloon around the block (docs/manga-spec.md P3). Absent ⇒ none.
   *  Takes precedence over `bgColor`, which is the same idea without a shape. */
  balloon?: BalloonSpec;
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
  /**
   * Type on a path: the characters follow this path instead of running in
   * lines (`text-on-path.ts`). Line breaks, wrapping, the background block,
   * balloon and underline do not apply on a path.
   */
  onPath?: TextPath;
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
  drawBalloon(ctx, spec, L.blockW, L.blockH);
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
export function specAabb(
  spec: TextSpec,
  blockW: number,
  blockH: number,
  pad = 0,
  extraLocal: [number, number][] = [],
): Aabb {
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
    ...extraLocal,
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

/** The largest font size the spec draws at — what padding scales against. */
export function specFontSize(spec: TextSpec): number {
  return spec.runs?.length
    ? Math.max(...spec.runs.map((r) => r.fontSizePx ?? spec.fontSizePx))
    : spec.fontSizePx;
}

/**
 * Padding a balloon puts between the text block and its outline, in doc px.
 * Pure — no canvas — so the bounds maths is testable headlessly.
 */
export function balloonPad(spec: TextSpec, fontSize: number): number {
  const b = spec.balloon;
  if (!b) return 0;
  return fontSize * (b.pad ?? 0.55) + (b.stroke ? (b.strokeWidth ?? 2) / 2 : 0);
}

/**
 * Local-space points a spec occupies BEYOND its padded block — currently just a
 * balloon's tail tip, which can sit arbitrarily far from the text.
 *
 * This exists because the padded block is expressed as a single scalar `pad`,
 * and a tail is directional: no amount of uniform padding describes it. Without
 * it the bounds and the transform box hug the balloon and clip the tail, which
 * is the gotcha `docs/manga-spec.md` P3 flags. Pure, and exported for tests.
 */
export function balloonExtraLocalPoints(spec: TextSpec): [number, number][] {
  const t = spec.balloon?.tail;
  if (!t) return [];
  // The tip plus the tail's own half-width, so a wide tail is not clipped
  // lengthwise at its base either.
  const half = Math.max(0, (t.width ?? 24) / 2);
  return [
    [t.x, t.y],
    [t.x - half, t.y],
    [t.x + half, t.y],
    [t.x, t.y - half],
    [t.x, t.y + half],
  ];
}

/** Extra extent (doc px) the spec draws beyond the text block: bg pad / outline. */
function specPad(spec: TextSpec): number {
  const padSize = specFontSize(spec);
  const bg = spec.bgColor ? padSize * 0.18 : 0;
  return Math.max(bg, spec.outlineWidth ?? 0, balloonPad(spec, padSize));
}

/** Left edge of a drawn line given the alignment anchor (matches ctx.textAlign). */
function lineLeft(align: TextAlign, anchorDx: number, lineW: number): number {
  return align === 'center' ? anchorDx - lineW / 2 : align === 'right' ? anchorDx - lineW : anchorDx;
}

/**
 * Draw the balloon behind a text block, in the object's local space (the caller
 * has already applied translate+rotate).
 *
 * ONE function for both the plain and rich-text draw paths. Those two branches
 * are exactly where this codebase has repeatedly lost a field — a thing added
 * to one and not the other, with no error anywhere — so the balloon is written
 * once and a test pins that both call it.
 *
 * The tail is drawn as part of the same path as the body, which is what makes
 * the join seamless: filling one combined path leaves no seam where the tail
 * meets the wall, and stroking it outlines the union rather than tracing an
 * internal edge. It is also why joining several balloons later needs no polygon
 * boolean — stroke them all, then fill them all, and the fills paint over
 * exactly the stroke segments that fell inside a neighbour.
 */
function drawBalloon(
  ctx: CanvasRenderingContext2D,
  spec: TextSpec,
  blockW: number,
  blockH: number,
): void {
  const b = spec.balloon;
  if (!b) return;
  const pad = specFontSize(spec) * (b.pad ?? 0.55);
  const x0 = -pad;
  const y0 = -pad;
  const w = blockW + pad * 2;
  const h = blockH + pad * 2;
  const cx = x0 + w / 2;
  const cy = y0 + h / 2;

  ctx.beginPath();
  if (b.shape === 'rounded') {
    const r = Math.min(w, h) * 0.28;
    ctx.moveTo(x0 + r, y0);
    ctx.arcTo(x0 + w, y0, x0 + w, y0 + h, r);
    ctx.arcTo(x0 + w, y0 + h, x0, y0 + h, r);
    ctx.arcTo(x0, y0 + h, x0, y0, r);
    ctx.arcTo(x0, y0, x0 + w, y0, r);
    ctx.closePath();
  } else if (b.shape === 'burst') {
    // Shouting: alternate long and short radii around the ellipse.
    const spikes = 16;
    for (let i = 0; i < spikes * 2; i++) {
      const t = (i / (spikes * 2)) * Math.PI * 2;
      const k = i % 2 === 0 ? 1.22 : 0.86;
      const px = cx + Math.cos(t) * (w / 2) * k;
      const py = cy + Math.sin(t) * (h / 2) * k;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  } else if (b.shape === 'cloud') {
    // Thought bubble: overlapping arcs around the perimeter.
    const lobes = 12;
    const rr = Math.min(w, h) * 0.19;
    for (let i = 0; i < lobes; i++) {
      const t = (i / lobes) * Math.PI * 2;
      ctx.moveTo(cx + Math.cos(t) * (w / 2) + rr, cy + Math.sin(t) * (h / 2));
      ctx.arc(cx + Math.cos(t) * (w / 2), cy + Math.sin(t) * (h / 2), rr, 0, Math.PI * 2);
    }
    ctx.moveTo(cx + w / 2, cy);
    ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else {
    ctx.moveTo(cx + w / 2, cy);
    ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2);
  }

  // Tail: a wedge from the balloon wall out to the tip, in the SAME path.
  if (b.tail) {
    const tw = Math.max(1, b.tail.width ?? 24) / 2;
    const dx = b.tail.x - cx;
    const dy = b.tail.y - cy;
    const len = Math.hypot(dx, dy) || 1;
    // Base points sit across the direction of travel, on the balloon centre, so
    // the wedge always emerges from inside the body and never leaves a gap.
    const px = (-dy / len) * tw;
    const py = (dx / len) * tw;
    ctx.moveTo(cx + px, cy + py);
    ctx.lineTo(b.tail.x, b.tail.y);
    ctx.lineTo(cx - px, cy - py);
    ctx.closePath();
  }

  ctx.fillStyle = b.fill;
  ctx.fill();
  if (b.stroke) {
    ctx.strokeStyle = b.stroke;
    ctx.lineWidth = b.strokeWidth ?? 2;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}

/** Draw one spec onto an existing ctx; returns its float AABB, or null if empty. */
function drawSpec(ctx: CanvasRenderingContext2D, spec: TextSpec): Aabb | null {
  if (spec.text.length === 0) return null;
  if (spec.onPath) return drawPathText(ctx, spec);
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
  drawBalloon(ctx, spec, L.blockW, L.blockH);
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
  if (spec.onPath) {
    const box = pathTextLayout(ctx, spec).box;
    if (!box) return null;
    const q = localBoxQuad(spec, box).corners;
    const minX = Math.min(...q.map((p) => p.x));
    const minY = Math.min(...q.map((p) => p.y));
    return {
      x: Math.floor(minX),
      y: Math.floor(minY),
      width: Math.ceil(Math.max(...q.map((p) => p.x))) - Math.floor(minX),
      height: Math.ceil(Math.max(...q.map((p) => p.y))) - Math.floor(minY),
    };
  }
  const L = blockMetrics(ctx, spec);
  const a = specAabb(spec, L.blockW, L.blockH, specPad(spec), balloonExtraLocalPoints(spec));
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
  if (spec.onPath) {
    const box = pathTextLayout(ctx, spec).box;
    return box ? localBoxQuad(spec, box) : null;
  }
  const L = blockMetrics(ctx, spec);
  const cos = Math.cos(spec.rotation);
  const sin = Math.sin(spec.rotation);
  const at = (lx: number, ly: number): QuadPoint => ({
    x: spec.x + lx * cos - ly * sin,
    y: spec.y + lx * sin + ly * cos,
  });
  // A balloon draws well outside the glyphs, and its tail further still, so the
  // quad has to cover them — otherwise the transform box and hit-test hug the
  // text and you cannot grab your own balloon. Computed in LOCAL space and then
  // rotated, so the box stays oriented with the object rather than becoming an
  // axis-aligned bounding box of a rotated one.
  //
  // `bgColor` deliberately keeps its historical behaviour (box hugs the glyphs,
  // ignoring its padding) — changing that would move the handles on every label
  // already out there.
  const extra = balloonExtraLocalPoints(spec);
  if (!spec.balloon && extra.length === 0) {
    return {
      corners: [at(0, 0), at(L.blockW, 0), at(L.blockW, L.blockH), at(0, L.blockH)],
      center: at(L.blockW / 2, L.blockH / 2),
    };
  }
  const pad = balloonPad(spec, specFontSize(spec));
  let lo = { x: -pad, y: -pad };
  let hi = { x: L.blockW + pad, y: L.blockH + pad };
  for (const [lx, ly] of extra) {
    lo = { x: Math.min(lo.x, lx), y: Math.min(lo.y, ly) };
    hi = { x: Math.max(hi.x, lx), y: Math.max(hi.y, ly) };
  }
  return {
    corners: [at(lo.x, lo.y), at(hi.x, lo.y), at(hi.x, hi.y), at(lo.x, hi.y)],
    center: at((lo.x + hi.x) / 2, (lo.y + hi.y) / 2),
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

// ── Type on a path ──────────────────────────────────────────────────────────

interface PathGlyph {
  ch: string;
  run: TextStyleRun;
  width: number;
  size: number;
  /** The run's font ascent and descent (px, positive), for Align to Path. */
  asc: number;
  desc: number;
}

interface PathTextLayout {
  glyphs: PathGlyph[];
  placed: PlacedGlyph[];
  /** Local-frame bounds of what is drawn (outline included); null if nothing. */
  box: LocalBox | null;
}

/**
 * Split a spec into glyphs with their advances. Advances come from measuring
 * growing prefixes of each run, so kerning between letters is kept; line
 * breaks become spaces, since a path has one line.
 */
function pathGlyphs(ctx: CanvasRenderingContext2D, spec: TextSpec): PathGlyph[] {
  const runs: TextStyleRun[] = spec.runs?.length ? spec.runs : [{ text: spec.text }];
  const out: PathGlyph[] = [];
  for (const run of runs) {
    const chars = Array.from(run.text.replace(/\n/g, ' '));
    if (!chars.length) continue;
    applyRunFont(ctx, spec, run);
    const size = runSize(spec, run);
    const m = ctx.measureText('Hg');
    const asc = Number.isFinite(m.fontBoundingBoxAscent) && m.fontBoundingBoxAscent > 0 ? m.fontBoundingBoxAscent : size * 0.8;
    const desc = Number.isFinite(m.fontBoundingBoxDescent) && m.fontBoundingBoxDescent >= 0 ? m.fontBoundingBoxDescent : size * 0.2;
    let prev = 0;
    let prefix = '';
    for (const ch of chars) {
      prefix += ch;
      const w = ctx.measureText(prefix).width;
      out.push({ ch, run, width: Math.max(0, w - prev), size, asc, desc });
      prev = w;
    }
  }
  return out;
}

/** Glyphs, their places on the path, and the drawn bounds (local frame). */
function pathTextLayout(ctx: CanvasRenderingContext2D, spec: TextSpec): PathTextLayout {
  const tp = spec.onPath!;
  const glyphs = pathGlyphs(ctx, spec);
  const poly = pathPolyline(tp.path, spec.fontSizePx, tp.flip);
  const widths = glyphs.map((g) => g.width);
  const placed = alignToPath(
    placeGlyphs(widths, poly, tp.start ?? 0, spec.align, tp.end),
    glyphs.map((g) => g.asc),
    glyphs.map((g) => g.desc),
    tp.valign,
  );
  const box = placedBounds(placed, widths, glyphs.map((g) => g.size), poly, spec.outlineWidth ?? 0);
  return { glyphs, placed, box };
}

/**
 * Type on a path laid out, for the in-place editor's caret and selection
 * (v0.241.14): one entry per character (line breaks count as one, as
 * spaces), the placed ones, and each one's advance and size. LOCAL frame —
 * map with the object's x, y and rotation. Null when it can't be measured.
 */
export function pathTextGlyphs(spec: TextSpec): { count: number; placed: PlacedGlyph[]; widths: number[]; sizes: number[] } | null {
  if (!spec.onPath) return null;
  const ctx = measuringCtx();
  if (!ctx) return null;
  const L = pathTextLayout(ctx, spec);
  return { count: L.glyphs.length, placed: L.placed, widths: L.glyphs.map((g) => g.width), sizes: L.glyphs.map((g) => g.size) };
}

/** A local-frame box as a rotated document-space quad (TL, TR, BR, BL). */
function localBoxQuad(spec: TextSpec, box: LocalBox): { corners: QuadPoint[]; center: QuadPoint } {
  const cos = Math.cos(spec.rotation);
  const sin = Math.sin(spec.rotation);
  const at = (lx: number, ly: number): QuadPoint => ({
    x: spec.x + lx * cos - ly * sin,
    y: spec.y + lx * sin + ly * cos,
  });
  const { lo, hi } = box;
  return {
    corners: [at(lo.x, lo.y), at(hi.x, lo.y), at(hi.x, hi.y), at(lo.x, hi.y)],
    center: at((lo.x + hi.x) / 2, (lo.y + hi.y) / 2),
  };
}

/** Draw a spec's characters along its path; returns its document AABB. */
function drawPathText(ctx: CanvasRenderingContext2D, spec: TextSpec): Aabb | null {
  const L = pathTextLayout(ctx, spec);
  if (!L.placed.length || !L.box) return null;
  const ow = spec.outlineWidth ?? 0;
  ctx.save();
  ctx.translate(spec.x, spec.y);
  if (spec.rotation) ctx.rotate(spec.rotation);
  // Two passes, outline first, so no glyph's outline covers its neighbour's fill.
  for (const pass of ow > 0 ? ['outline', 'fill'] : ['fill']) {
    for (const p of L.placed) {
      const g = L.glyphs[p.index];
      if (!g.ch.trim()) continue;
      applyRunFont(ctx, spec, g.run);
      try {
        // Tracking is already in the advance; a glyph drawn alone needs none.
        (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0px';
      } catch {
        /* not supported */
      }
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      const x = -(g.width - spec.letterSpacing) / 2;
      if (pass === 'outline') {
        ctx.strokeStyle = spec.outlineColor ?? '#000000';
        ctx.lineWidth = ow * 2;
        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;
        ctx.strokeText(g.ch, x, 0);
      } else {
        ctx.fillStyle = g.run.color ?? spec.color;
        ctx.fillText(g.ch, x, 0);
      }
      ctx.restore();
    }
  }
  ctx.restore();
  const q = localBoxQuad(spec, L.box).corners;
  return {
    minX: Math.min(...q.map((p) => p.x)),
    minY: Math.min(...q.map((p) => p.y)),
    maxX: Math.max(...q.map((p) => p.x)),
    maxY: Math.max(...q.map((p) => p.y)),
  };
}

/**
 * True when doc point `p` is on a text object — within `pad` of a glyph for
 * type on a path (its bounding box would cover the whole inside of a circle),
 * else within its bounds.
 */
export function textSpecContains(spec: TextSpec, p: { x: number; y: number }, pad: number): boolean {
  if (!spec.onPath) {
    const bb = textSpecBounds(spec);
    return !!bb && p.x >= bb.x - pad && p.x < bb.x + bb.width + pad && p.y >= bb.y - pad && p.y < bb.y + bb.height + pad;
  }
  const ctx = measuringCtx();
  if (!ctx || spec.text.length === 0) return false;
  const L = pathTextLayout(ctx, spec);
  // Into the local frame.
  const dx = p.x - spec.x;
  const dy = p.y - spec.y;
  const cos = Math.cos(-spec.rotation);
  const sin = Math.sin(-spec.rotation);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  return L.placed.some((g) => {
    const gl = L.glyphs[g.index];
    const c = Math.cos(-g.angle);
    const s = Math.sin(-g.angle);
    const gx = (lx - g.x) * c - (ly - g.y) * s;
    const gy = (lx - g.x) * s + (ly - g.y) * c;
    return Math.abs(gx) <= gl.width / 2 + pad && gy >= -gl.size * 0.95 - pad && gy <= gl.size * 0.3 + pad;
  });
}

/**
 * Draw text objects onto an existing context at document coordinates (the
 * engine's shared object canvas, v0.228.9: region redraws must use the same
 * canvas and coordinates as full ones to give identical pixels).
 */
export function drawTextSpecs(ctx: CanvasRenderingContext2D, specs: readonly TextSpec[]): void {
  for (const s of specs) drawSpec(ctx, s);
}

// ── Create Outlines: the layout as glyph runs ──────────────────────────────

/**
 * One run of text as the renderer draws it, for Create Outlines
 * (engine/text/text-outlines.ts): its font, where its alphabetic baseline
 * starts, and its measured width. Local space (before the object's
 * translate + rotate). Text on a path gives one piece per character, turned
 * by `angle` about `(originX, originY)` and starting `dx` along it.
 */
export interface OutlinePiece {
  text: string;
  family: string;
  bold: boolean;
  italic: boolean;
  size: number;
  /** Tracking the renderer adds after each character (0 for path glyphs). */
  letterSpacing: number;
  originX: number;
  originY: number;
  angle: number;
  dx: number;
  /** The canvas's measured width (tracking included). */
  width: number;
  color: string;
}

export interface OutlineRect {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
}

export interface OutlineLayout {
  pieces: OutlinePiece[];
  /** Underlines and strikethroughs, in their run's colour. */
  rects: OutlineRect[];
  /** The background block (`bgColor`), drawn first. */
  bg: OutlineRect | null;
  /** The outline (`outlineWidth`): stroked under the fill at twice the width. */
  outline: { width: number; color: string } | null;
}

/** The alphabetic baseline's distance below the 'top' anchor for the ctx's
 *  current font (the trick `layoutRuns` uses; ~0.8 em where unsupported). */
function topToBaseline(ctx: CanvasRenderingContext2D, size: number): number {
  const keep = ctx.textBaseline;
  ctx.textBaseline = 'alphabetic';
  const ma = ctx.measureText('Mg');
  ctx.textBaseline = 'top';
  const mt = ctx.measureText('Mg');
  ctx.textBaseline = keep;
  return ma.fontBoundingBoxAscent && typeof mt.fontBoundingBoxAscent === 'number'
    ? ma.fontBoundingBoxAscent - mt.fontBoundingBoxAscent
    : 0.8 * size;
}

/**
 * What `drawSpec` draws, as glyph runs, rectangles and the bg / outline —
 * from the same layout functions, so outlines land where the text was.
 * Null for empty text or no canvas.
 */
export function textOutlineLayout(spec: TextSpec): OutlineLayout | null {
  if (spec.text.length === 0) return null;
  const ctx = measuringCtx();
  if (!ctx) return null;
  const ow = spec.outlineWidth ?? 0;
  const outline = ow > 0 ? { width: ow, color: spec.outlineColor ?? '#000000' } : null;
  const pieces: OutlinePiece[] = [];
  const rects: OutlineRect[] = [];
  const font = (run: TextStyleRun) => ({
    family: run.fontFamily ?? spec.fontFamily,
    bold: !!(run.bold ?? spec.bold),
    italic: !!(run.italic ?? spec.italic),
    size: runSize(spec, run),
  });

  if (spec.onPath) {
    const L = pathTextLayout(ctx, spec);
    for (const p of L.placed) {
      const g = L.glyphs[p.index];
      if (!g.ch.trim()) continue;
      pieces.push({
        text: g.ch,
        ...font(g.run),
        letterSpacing: 0,
        originX: p.x,
        originY: p.y,
        angle: p.angle,
        dx: -(g.width - spec.letterSpacing) / 2,
        width: g.width - spec.letterSpacing,
        color: g.run.color ?? spec.color,
      });
    }
    return { pieces, rects, bg: null, outline };
  }

  if (spec.runs && spec.runs.length > 0) {
    const L = layoutRuns(ctx, spec);
    const pad = L.maxSize * 0.18;
    const bg = spec.bgColor ? { x: -pad, y: -pad, w: L.blockW + pad * 2, h: L.blockH + pad * 2, color: spec.bgColor } : null;
    let top = 0;
    for (const line of L.lines) {
      const left = spec.align === 'center' ? (L.blockW - line.width) / 2 : spec.align === 'right' ? L.blockW - line.width : 0;
      const by = top + line.baseline;
      let x = left;
      for (const f of line.frags) {
        const color = f.run.color ?? spec.color;
        const fnt = font(f.run);
        if (!f.ws) {
          pieces.push({ text: f.text, ...fnt, letterSpacing: spec.letterSpacing, originX: x, originY: by, angle: 0, dx: 0, width: f.width, color });
        }
        const thick = Math.max(1, fnt.size * 0.06);
        if (f.run.underline) rects.push({ x, y: by + fnt.size * 0.1, w: f.width, h: thick, color });
        if (f.run.strikethrough) rects.push({ x, y: by - fnt.size * 0.28, w: f.width, h: thick, color });
        x += f.width;
      }
      top += line.height;
    }
    return { pieces, rects, bg, outline };
  }

  const L = layoutSpec(ctx, spec); // leaves the spec's font applied
  const ascent = topToBaseline(ctx, spec.fontSizePx);
  const pad = spec.fontSizePx * 0.18;
  const bg = spec.bgColor ? { x: -pad, y: -pad, w: L.blockW + pad * 2, h: L.blockH + pad * 2, color: spec.bgColor } : null;
  const base = { text: '' } as TextStyleRun;
  L.lines.forEach((line, i) => {
    if (!line) return;
    const lw = ctx.measureText(line).width;
    const x = lineLeft(spec.align, L.anchorDx, lw);
    const top = i * L.lineH + L.halfLeading;
    if (line.trim()) {
      pieces.push({ text: line, ...font(base), letterSpacing: spec.letterSpacing, originX: x, originY: top + ascent, angle: 0, dx: 0, width: lw, color: spec.color });
    }
    if (spec.underline) rects.push({ x, y: top + spec.fontSizePx * 0.92, w: lw, h: Math.max(1, spec.fontSizePx * 0.06), color: spec.color });
  });
  return { pieces, rects, bg, outline };
}
