import {
  artboardAt,
  centreInBoard,
  growCanvasFor,
  newArtboardId,
  nextArtboardName,
  rectFromCorners,
  MIN_ARTBOARD,
  type Artboard,
} from '../../engine/artboards';
import { affinePathSpec, pathSpecsBounds, type PathSpec } from '../../engine/stroke/bezier-path';
import type { TextSpec } from '../../engine/text/text-renderer';
import { expandToInstances } from '../../engine/vector/symbols';
import { handleAt, handlePoints, type HandleId } from '../../engine/vector/selection-transform';

/**
 * The Artboard tool's canvas side (docs/pro-vector-roadmap.md): draw a board
 * on empty canvas, drag one to move it (with the vector shapes and text on
 * it), drag a handle of the selected one to resize it; and the overlay that
 * dims the pasteboard and labels the boards. Kept out of paint-canvas.tsx,
 * which hands it what it needs.
 */

type Pt = { x: number; y: number };

export interface ArtboardToolDeps {
  boards(): Artboard[];
  selected(): string | null;
  select(id: string | null): void;
  movesArt(): boolean;
  docSize(): { width: number; height: number };
  /** Document → overlay (screen) px. */
  toScreen(p: Pt): Pt;
  /** Screen px per document px. */
  scale(): number;
  setArtboards(next: Artboard[], label: string): void;
  resizeCanvas(width: number, height: number, dx: number, dy: number): void;
  batch(fn: () => void): void;
  /** Every object layer: id, lock, and its shapes / text. */
  objectLayers(): { id: string; locked: boolean; paths?: readonly PathSpec[]; texts?: readonly TextSpec[] }[];
  setPathObjects(id: string, specs: PathSpec[]): void;
  updateTextObject(id: string, index: number, spec: TextSpec): void;
  textBounds(spec: TextSpec): { x: number; y: number; width: number; height: number } | null;
  notice(msg: string): void;
  markDirty(): void;
}

type Drag =
  | { kind: 'create'; from: Pt; to: Pt }
  | { kind: 'move'; id: string; from: Pt; base: Artboard; to: Pt; moved: boolean }
  | { kind: 'resize'; id: string; handle: Exclude<HandleId, 'rot'>; base: Artboard; to: Pt };

const HANDLE_PX = 9;

export function createArtboardTool(d: ArtboardToolDeps) {
  let drag: Drag | null = null;

  /** The boards as the drag would leave them. */
  const preview = (): Artboard[] => {
    const list = d.boards();
    if (!drag || drag.kind === 'create') return list;
    const next = boardAfterDrag(drag);
    return list.map((b) => (b.id === next.id ? next : b));
  };

  const boardAfterDrag = (g: Exclude<Drag, { kind: 'create' }>): Artboard => {
    const b = g.base;
    if (g.kind === 'move') {
      return { ...b, x: Math.round(b.x + g.to.x - g.from.x), y: Math.round(b.y + g.to.y - g.from.y) };
    }
    let x0 = b.x;
    let y0 = b.y;
    let x1 = b.x + b.width;
    let y1 = b.y + b.height;
    if (g.handle.includes('w')) x0 = g.to.x;
    if (g.handle.includes('e')) x1 = g.to.x;
    if (g.handle.includes('n')) y0 = g.to.y;
    if (g.handle.includes('s')) y1 = g.to.y;
    return { ...b, ...rectFromCorners({ x: x0, y: y0 }, { x: x1, y: y1 }) };
  };

  /** Grow the canvas if a board now sticks out (inside the caller's batch). */
  const growToFit = (boards: Artboard[]) => {
    const { width, height } = d.docSize();
    const g = growCanvasFor(boards, width, height);
    if (g) d.resizeCanvas(g.width, g.height, g.dx, g.dy);
  };

  /** Move the unlocked vector shapes and text whose centre is on `board` by (dx, dy). */
  const carryArt = (board: Artboard, dx: number, dy: number) => {
    const m = { a: 1, b: 0, c: 0, d: 1, e: dx, f: dy };
    for (const l of d.objectLayers()) {
      if (l.locked) continue;
      const paths = l.paths ?? [];
      const on = paths.flatMap((p, i) => {
        const bb = pathSpecsBounds([p]);
        return bb && centreInBoard(board, bb) ? [i] : [];
      });
      if (on.length) {
        // A symbol instance moves whole, even if a part is off the board.
        const move = new Set(expandToInstances(paths, on));
        d.setPathObjects(l.id, paths.map((p, i) => {
          const c = JSON.parse(JSON.stringify(p)) as PathSpec;
          return move.has(i) ? affinePathSpec(c, m) : c;
        }));
      }
      (l.texts ?? []).forEach((t, j) => {
        const bb = d.textBounds(t);
        if (bb && centreInBoard(board, bb)) d.updateTextObject(l.id, j, { ...JSON.parse(JSON.stringify(t)), x: t.x + dx, y: t.y + dy });
      });
    }
  };

  /** Commit a new board list (and optionally carry art), growing the canvas to fit. One undo step. */
  const commit = (next: Artboard[], label: string, carry?: { board: Artboard; dx: number; dy: number }) => {
    d.batch(() => {
      d.setArtboards(next, label);
      if (carry && (carry.dx || carry.dy)) carryArt(carry.board, carry.dx, carry.dy);
      growToFit(next);
    });
    d.markDirty();
  };

  return {
    active: () => !!drag,

    start(at: Pt): void {
      const sel = d.boards().find((b) => b.id === d.selected());
      if (sel) {
        const h = handleAt(sel, at, HANDLE_PX / d.scale(), 0);
        if (h && h !== 'rot') {
          drag = { kind: 'resize', id: sel.id, handle: h, base: { ...sel }, to: at };
          return;
        }
      }
      const hit = artboardAt(d.boards(), at);
      if (hit) {
        d.select(hit.id);
        drag = { kind: 'move', id: hit.id, from: at, base: { ...hit }, to: at, moved: false };
      } else {
        drag = { kind: 'create', from: at, to: at };
      }
      d.markDirty();
    },

    move(at: Pt): void {
      if (!drag) return;
      drag.to = at;
      if (drag.kind === 'move' && Math.hypot(at.x - drag.from.x, at.y - drag.from.y) * d.scale() > 3) drag.moved = true;
      d.markDirty();
    },

    end(): void {
      const g = drag;
      drag = null;
      if (!g) return;
      if (g.kind === 'create') {
        const r = rectFromCorners(g.from, g.to);
        const big = Math.abs(g.to.x - g.from.x) >= MIN_ARTBOARD && Math.abs(g.to.y - g.from.y) >= MIN_ARTBOARD;
        if (!big) {
          d.select(null); // a click on empty canvas clears the selection
          d.markDirty();
          return;
        }
        const board: Artboard = { id: newArtboardId(), name: nextArtboardName(d.boards()), ...r };
        commit([...d.boards(), board], 'New artboard');
        d.select(board.id);
        return;
      }
      if (g.kind === 'move' && !g.moved) {
        d.markDirty();
        return;
      }
      const next = boardAfterDrag(g);
      const list = d.boards().map((b) => (b.id === next.id ? next : b));
      if (g.kind === 'move') {
        const carry = d.movesArt() ? { board: g.base, dx: next.x - g.base.x, dy: next.y - g.base.y } : undefined;
        commit(list, 'Move artboard', carry);
      } else {
        commit(list, 'Resize artboard');
      }
    },

    cancel(): void {
      drag = null;
      d.markDirty();
    },

    /** Add, change or remove boards from the options bar (one undo step each). */
    commit,

    /**
     * The overlay: the pasteboard (canvas outside every board) dimmed, each
     * board outlined and named, and — with the Artboard tool — the selected
     * board's handles and a board being drawn.
     */
    draw(ctx: CanvasRenderingContext2D, toolOn: boolean): void {
      const boards = preview();
      const creating = drag?.kind === 'create' ? rectFromCorners(drag.from, drag.to) : null;
      if (!boards.length && !creating) return;
      const quad = (r: { x: number; y: number; width: number; height: number }) =>
        [
          { x: r.x, y: r.y },
          { x: r.x + r.width, y: r.y },
          { x: r.x + r.width, y: r.y + r.height },
          { x: r.x, y: r.y + r.height },
        ].map(d.toScreen);
      const trace = (q: Pt[]) => {
        q.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
      };
      ctx.save();
      if (boards.length) {
        const { width, height } = d.docSize();
        ctx.beginPath();
        trace(quad({ x: 0, y: 0, width, height }));
        for (const b of boards) trace(quad(b));
        ctx.fillStyle = 'rgba(40, 40, 48, 0.28)';
        ctx.fill('evenodd');
      }
      ctx.font = '12px system-ui, sans-serif';
      ctx.textBaseline = 'bottom';
      // A name tag above the board's corner: a filled pill, so it reads on the
      // light canvas and on the dark (or light) app around it alike.
      const label = (text: string, at: Pt, on: boolean) => {
        const w = ctx.measureText(text).width + 10;
        ctx.fillStyle = on ? '#2f7bf6' : 'rgba(40, 40, 48, 0.82)';
        ctx.beginPath();
        ctx.roundRect(at.x, at.y - 20, w, 17, 4);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.fillText(text, at.x + 5, at.y - 6);
      };
      const sel = d.selected();
      for (const b of boards) {
        const q = quad(b);
        const on = toolOn && b.id === sel;
        ctx.beginPath();
        trace(q);
        ctx.lineWidth = on ? 2 : 1;
        ctx.strokeStyle = on ? '#2f7bf6' : 'rgba(30, 30, 36, 0.75)';
        ctx.stroke();
        label(b.name, q[0], on);
        if (on) {
          const pts = handlePoints(b, 0);
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = '#2f7bf6';
          ctx.lineWidth = 1.5;
          for (const id of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const) {
            const s = d.toScreen(pts[id]);
            ctx.fillRect(s.x - 4, s.y - 4, 8, 8);
            ctx.strokeRect(s.x - 4, s.y - 4, 8, 8);
          }
        }
      }
      if (creating) {
        ctx.beginPath();
        trace(quad(creating));
        ctx.setLineDash([5, 4]);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#2f7bf6';
        ctx.stroke();
        ctx.setLineDash([]);
        label(`${creating.width} × ${creating.height}`, quad(creating)[0], true);
      }
      ctx.restore();
    },
  };
}
