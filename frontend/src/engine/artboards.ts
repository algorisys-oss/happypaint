/**
 * artboards — named rectangles inside one document (Illustrator / Figma
 * artboards; docs/pro-vector-roadmap.md). The canvas around them is the
 * pasteboard. They are document data, kept by the engine beside saved
 * selections, so canvas resize, image scale and undo move them with the
 * pixels; each exports on its own.
 *
 * Pure geometry and validation here; no engine or UI.
 */

export interface Artboard {
  id: string;
  name: string;
  /** Document px, top-left. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Smallest side, document px. */
export const MIN_ARTBOARD = 8;

/** Common sizes (px) for the options bar. */
export const ARTBOARD_PRESETS: { label: string; width: number; height: number }[] = [
  { label: 'Square post 1080 × 1080', width: 1080, height: 1080 },
  { label: 'Portrait post 1080 × 1350', width: 1080, height: 1350 },
  { label: 'Story 1080 × 1920', width: 1080, height: 1920 },
  { label: 'Phone 390 × 844', width: 390, height: 844 },
  { label: 'Tablet 834 × 1194', width: 834, height: 1194 },
  { label: 'Desktop 1440 × 1024', width: 1440, height: 1024 },
  { label: 'HD 1920 × 1080', width: 1920, height: 1080 },
  { label: 'A4 at 150 dpi 1240 × 1754', width: 1240, height: 1754 },
  { label: 'A4 at 300 dpi 2480 × 3508', width: 2480, height: 3508 },
  { label: 'Icon 512 × 512', width: 512, height: 512 },
];

export function newArtboardId(): string {
  return `ab-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** "Artboard N" with the lowest N not in use. */
export function nextArtboardName(boards: readonly Artboard[]): string {
  const used = new Set(boards.map((b) => b.name));
  let n = 1;
  while (used.has(`Artboard ${n}`)) n++;
  return `Artboard ${n}`;
}

/** A rectangle from two corners, rounded to whole px, at least MIN_ARTBOARD a side. */
export function rectFromCorners(a: { x: number; y: number }, b: { x: number; y: number }): { x: number; y: number; width: number; height: number } {
  const x = Math.round(Math.min(a.x, b.x));
  const y = Math.round(Math.min(a.y, b.y));
  return {
    x,
    y,
    width: Math.max(MIN_ARTBOARD, Math.round(Math.max(a.x, b.x)) - x),
    height: Math.max(MIN_ARTBOARD, Math.round(Math.max(a.y, b.y)) - y),
  };
}

/** Topmost (last drawn) artboard containing `p`, or null. */
export function artboardAt(boards: readonly Artboard[], p: { x: number; y: number }): Artboard | null {
  for (let i = boards.length - 1; i >= 0; i--) {
    const b = boards[i];
    if (p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height) return b;
  }
  return null;
}

/** Union of the boards, or null. */
export function artboardsBounds(boards: readonly Artboard[]): { x: number; y: number; width: number; height: number } | null {
  if (!boards.length) return null;
  const x0 = Math.min(...boards.map((b) => b.x));
  const y0 = Math.min(...boards.map((b) => b.y));
  const x1 = Math.max(...boards.map((b) => b.x + b.width));
  const y1 = Math.max(...boards.map((b) => b.y + b.height));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/**
 * The canvas resize that fits every board with `margin` px of pasteboard
 * around them: new size plus the offset the content moves by (the
 * `resizeCanvas(w, h, dx, dy)` arguments). Null when there are no boards.
 */
export function fitCanvasToArtboards(
  boards: readonly Artboard[],
  margin: number,
): { width: number; height: number; dx: number; dy: number } | null {
  const u = artboardsBounds(boards);
  if (!u) return null;
  return {
    width: Math.round(u.width + margin * 2),
    height: Math.round(u.height + margin * 2),
    dx: Math.round(margin - u.x),
    dy: Math.round(margin - u.y),
  };
}

/** Where a new board of this size goes: right of the rightmost board, tops aligned. */
export function nextArtboardSpot(boards: readonly Artboard[], width: number, height: number, gap = 100): { x: number; y: number; width: number; height: number } {
  if (!boards.length) return { x: 0, y: 0, width, height };
  const right = boards.reduce((a, b) => (b.x + b.width > a.x + a.width ? b : a));
  return { x: right.x + right.width + gap, y: right.y, width, height };
}

/**
 * The list with board `id` moved to `index` (clamped), the others in their
 * order: the export order the Layers panel's drag sets. Null when the board
 * is unknown or already there.
 */
export function moveArtboard(boards: readonly Artboard[], id: string, index: number): Artboard[] | null {
  const from = boards.findIndex((b) => b.id === id);
  if (from < 0) return null;
  const to = Math.max(0, Math.min(boards.length - 1, Math.round(index)));
  if (to === from) return null;
  const next = boards.filter((b) => b.id !== id);
  next.splice(to, 0, boards[from]);
  return next;
}

/** Every board moved by (dx, dy). */
export function shiftArtboards(boards: readonly Artboard[], dx: number, dy: number): Artboard[] {
  return boards.map((b) => ({ ...b, x: b.x + dx, y: b.y + dy }));
}

/** Every board scaled by (sx, sy) about the document origin, rounded. */
export function scaleArtboards(boards: readonly Artboard[], sx: number, sy: number): Artboard[] {
  return boards.map((b) => {
    const x = Math.round(b.x * sx);
    const y = Math.round(b.y * sy);
    return {
      ...b,
      x,
      y,
      width: Math.max(1, Math.round((b.x + b.width) * sx) - x),
      height: Math.max(1, Math.round((b.y + b.height) * sy) - y),
    };
  });
}

/** Boards read back from a file: malformed entries dropped, numbers coerced. */
export function sanitizeArtboards(raw: unknown): Artboard[] {
  if (!Array.isArray(raw)) return [];
  const out: Artboard[] = [];
  const ids = new Set<string>();
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const x = Number(o.x);
    const y = Number(o.y);
    const width = Number(o.width);
    const height = Number(o.height);
    if (![x, y, width, height].every(Number.isFinite) || width < 1 || height < 1) continue;
    let id = typeof o.id === 'string' && o.id ? o.id : newArtboardId();
    if (ids.has(id)) id = newArtboardId();
    ids.add(id);
    const name = typeof o.name === 'string' && o.name.trim() ? o.name.slice(0, 120) : nextArtboardName(out);
    out.push({ id, name, x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) });
  }
  return out;
}

/** A filename-safe version of a board name ("Home / v2" → "Home-v2"). */
export function artboardFileName(name: string, fallback: string): string {
  const s = name.replace(/[\\/:*?"<>|\s]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return s || fallback;
}

/** True when the box's centre is inside the board — what "on the board" means
 *  for carrying artwork when a board moves. */
export function centreInBoard(b: Artboard, box: { x: number; y: number; width: number; height: number }): boolean {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  return cx >= b.x && cx <= b.x + b.width && cy >= b.y && cy <= b.y + b.height;
}

/** An exported SVG of the whole document cut to one board: the root's size
 *  and viewBox become the board's (the content stays in document space). */
export function cropSvgToArtboard(svg: string, b: Pick<Artboard, 'x' | 'y' | 'width' | 'height'>): string {
  return svg.replace(/<svg\b[^>]*>/, (root) =>
    root
      .replace(/\swidth="[^"]*"/, ` width="${b.width}"`)
      .replace(/\sheight="[^"]*"/, ` height="${b.height}"`)
      .replace(/\sviewBox="[^"]*"/, ` viewBox="${b.x} ${b.y} ${b.width} ${b.height}"`),
  );
}

/**
 * The canvas growth (never a shrink) that keeps every board on the canvas,
 * with `margin` px beyond any board that sticks out: the `resizeCanvas(w, h,
 * dx, dy)` arguments, or null when they all fit.
 */
export function growCanvasFor(
  boards: readonly Artboard[],
  width: number,
  height: number,
  margin = 40,
): { width: number; height: number; dx: number; dy: number } | null {
  const u = artboardsBounds(boards);
  if (!u) return null;
  const left = u.x < 0 ? -u.x + margin : 0;
  const top = u.y < 0 ? -u.y + margin : 0;
  const right = u.x + u.width > width ? u.x + u.width - width + margin : 0;
  const bottom = u.y + u.height > height ? u.y + u.height - height + margin : 0;
  if (!left && !top && !right && !bottom) return null;
  return {
    width: Math.round(width + left + right),
    height: Math.round(height + top + bottom),
    dx: Math.round(left),
    dy: Math.round(top),
  };
}

/** A snap guide: a vertical line at `x` or a horizontal one at `y`. */
export type SnapLine = { x: number } | { y: number };

/**
 * Snap a board being moved or resized to the other boards (v0.228.8): its
 * edges and centre (moving) or the edges being dragged (resizing) jump to
 * any other board's edge or centre within `tol` document px. Returns the
 * snapped rectangle and the lines it snapped to (for the overlay).
 *
 * `edges` names what may move: 'move' for the whole board, else the sides a
 * resize handle drags ('n', 'e', 's', 'w' letters).
 */
export function snapArtboard(
  r: { x: number; y: number; width: number; height: number },
  others: readonly { x: number; y: number; width: number; height: number }[],
  tol: number,
  edges: 'move' | string,
): { rect: { x: number; y: number; width: number; height: number }; lines: SnapLine[] } {
  const xs = others.flatMap((o) => [o.x, o.x + o.width / 2, o.x + o.width]);
  const ys = others.flatMap((o) => [o.y, o.y + o.height / 2, o.y + o.height]);
  /** The nearest target to any of `vals` within tol: [shift, target] or null. */
  const best = (vals: number[], targets: number[]): [number, number] | null => {
    let out: [number, number] | null = null;
    for (const v of vals) for (const t of targets) {
      const d = t - v;
      if (Math.abs(d) <= tol && (!out || Math.abs(d) < Math.abs(out[0]))) out = [d, t];
    }
    return out;
  };
  const lines: SnapLine[] = [];
  let { x, y, width, height } = r;
  if (edges === 'move') {
    const bx = best([x, x + width / 2, x + width], xs);
    const by = best([y, y + height / 2, y + height], ys);
    if (bx) { x += bx[0]; lines.push({ x: bx[1] }); }
    if (by) { y += by[0]; lines.push({ y: by[1] }); }
  } else {
    if (edges.includes('w')) { const b = best([x], xs); if (b) { x += b[0]; width -= b[0]; lines.push({ x: b[1] }); } }
    if (edges.includes('e')) { const b = best([x + width], xs); if (b) { width += b[0]; lines.push({ x: b[1] }); } }
    if (edges.includes('n')) { const b = best([y], ys); if (b) { y += b[0]; height -= b[0]; lines.push({ y: b[1] }); } }
    if (edges.includes('s')) { const b = best([y + height], ys); if (b) { height += b[0]; lines.push({ y: b[1] }); } }
  }
  return { rect: { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }, lines };
}
