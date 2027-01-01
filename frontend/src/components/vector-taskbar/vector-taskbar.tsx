import { type Component, createMemo, createSignal, onCleanup, onMount, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import SquaresUnite from 'lucide-solid/icons/squares-unite';
import SquaresSubtract from 'lucide-solid/icons/squares-subtract';
import Group from 'lucide-solid/icons/group';
import Ungroup from 'lucide-solid/icons/ungroup';
import Crop from 'lucide-solid/icons/crop';
import Combine from 'lucide-solid/icons/combine';
import SplinePointer from 'lucide-solid/icons/spline-pointer';
import Spline from 'lucide-solid/icons/spline';
import Trash2 from 'lucide-solid/icons/trash-2';
import Ellipsis from 'lucide-solid/icons/ellipsis';
import SlidersHorizontal from 'lucide-solid/icons/sliders-horizontal';
import { revealPropertiesPanel } from '../../state/reveal-color-panel';
import { documentState, findLayerMeta } from '../../state/document-store';
import { toolState } from '../../state/tool-store';
import { viewportState } from '../../state/viewport-store';
import {
  cutModeLayer,
  liveVectorSelection,
  nodeEditTarget,
  shapeBuilderLayer,
  vectorSelectionActions,
  widthModeLayer,
} from '../../state/vector-selection-store';
import { setShapeMenuAt } from '../../state/shape-ops-store';
import { vectorSpecBounds } from '../../engine/vector/vector-paths';
import { envelopeOf } from '../../engine/vector/envelope';
import { documentToScreen } from '../../utils/coords';
import { editSpace, shownPaths } from '../canvas/shape-pose-view';

const ICON = 16;
const GAP = 12;

/**
 * The contextual task bar (vector toolbar, Phase 1, v0.259.0), as in
 * VectorCraft: a short row of the next likely steps, just under the shapes
 * you selected, so the common operations need no menu. Unite / Minus Front /
 * Group / Clip need two or more shapes; Edit points needs one. "More" opens
 * the full shape operations menu. It hides while you drag on the canvas and
 * while a mode (points, cut, width, Shape Builder) owns the canvas.
 */
export const VectorTaskBar: Component = () => {
  const [pressing, setPressing] = createSignal(false);
  const [canvasRect, setCanvasRect] = createSignal<DOMRect | null>(null);

  const layer = createMemo(() => {
    const id = documentState.activeLayerId;
    const m = id ? findLayerMeta(id) : null;
    return m?.paths ? m : null;
  });
  const selected = createMemo(() => {
    const m = layer();
    return m ? liveVectorSelection(m.id, m.paths?.length ?? 0) : [];
  });
  const showing = createMemo(() => {
    const m = layer();
    if (!m || toolState.tool !== 'vselect' || pressing()) return false;
    if (selected().length === 0) return false;
    if (nodeEditTarget() || cutModeLayer() === m.id || widthModeLayer() === m.id || shapeBuilderLayer() === m.id) return false;
    return true;
  });

  const measure = () => {
    const c = document.querySelector<HTMLCanvasElement>('canvas.paint-canvas');
    setCanvasRect(c ? c.getBoundingClientRect() : null);
  };

  /** Where the bar sits: centred under the selection's screen box, or above
   *  it when there is no room below; kept inside the canvas. */
  const place = createMemo(() => {
    if (!showing()) return null;
    const m = layer();
    const r = canvasRect();
    if (!m || !r) return null;
    const vp = { ...viewportState };
    const view = { width: r.width, height: r.height };
    const doc = { width: documentState.docWidth, height: documentState.docHeight };
    const distort = toolState.vselectMode === 'distort';
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    // Shapes that move show elsewhere than they were drawn: go by what shows.
    const shown = m.paths ? shownPaths({ id: m.id, paths: m.paths, tree: m.vectorTree }) : [];
    const space = editSpace(m.id, 'layer');
    for (const i of selected()) {
      const spec = shown[i];
      const b = spec ? vectorSpecBounds(spec) : null;
      if (!b) continue;
      // Distort (v0.261.0): its grid points can sit outside the outline.
      const grid = distort ? (envelopeOf(spec!)?.pts ?? []).map((q) => [q.x, q.y]) : [];
      for (const [px, py] of [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height], ...grid]) {
        const p = documentToScreen(space.from({ x: px, y: py }), vp, view, doc);
        x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
      }
    }
    if (!Number.isFinite(x0)) return null;
    const coarse = matchMedia('(pointer: coarse)').matches;
    const barH = coarse ? 52 : 40;
    // Distort: clear of a finger aimed at a grid point (it reaches 16 px).
    // Puppet Warp (v0.263.0) too: its pins sit on the outline's edge.
    const gap = distort || toolState.vselectMode === 'puppet' ? GAP + (coarse ? 20 : 10) : GAP;
    const cx = r.left + (x0 + x1) / 2;
    let top = r.top + y1 + gap;
    if (top + barH > r.bottom - 4) top = r.top + y0 - gap - barH;
    top = Math.max(r.top + 4, Math.min(r.bottom - barH - 4, top));
    return { cx: Math.max(r.left + 8, Math.min(r.right - 8, cx)), top, left: r.left + 8, right: r.right - 8 };
  });

  onMount(() => {
    measure();
    const down = (e: PointerEvent) => {
      if ((e.target as Element | null)?.closest?.('canvas.paint-canvas')) setPressing(true);
    };
    const up = () => {
      if (!pressing()) return;
      setPressing(false);
      measure();
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    window.addEventListener('resize', measure);
    const ro = new ResizeObserver(measure);
    const c = document.querySelector('canvas.paint-canvas');
    if (c) ro.observe(c);
    onCleanup(() => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      window.removeEventListener('resize', measure);
      ro.disconnect();
    });
  });

  const act = () => vectorSelectionActions();
  const many = () => selected().length >= 2;
  const one = () => selected().length === 1;

  return (
    <Show when={place()}>
      {(p) => (
        <Portal>
          <div
            class="vector-taskbar"
            role="toolbar"
            aria-label="Shape actions"
            style={{ left: `${p().cx}px`, top: `${p().top}px` }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <Show when={many()}>
              <button class="vector-taskbar__btn" aria-label="Unite" data-tip="Unite — merge the selected shapes into one" onClick={() => act()?.pathfinder('union')}>
                <SquaresUnite size={ICON} />
              </button>
              <button class="vector-taskbar__btn" aria-label="Minus front" data-tip="Minus Front — cut the shapes in front out of the backmost one" onClick={() => act()?.pathfinder('subtract')}>
                <SquaresSubtract size={ICON} />
              </button>
              <button class="vector-taskbar__btn" aria-label="Group" data-tip="Group (Ctrl+G)" onClick={() => act()?.group()}>
                <Group size={ICON} />
              </button>
              <button class="vector-taskbar__btn" aria-label="Clipping mask" data-tip="Clipping mask (Ctrl+7) — the top shape clips the others" onClick={() => act()?.makeClip()}>
                <Crop size={ICON} />
              </button>
              <button class="vector-taskbar__btn" aria-label="Compound path" data-tip="Compound path (Ctrl+8) — overlaps become holes" onClick={() => act()?.makeCompound()}>
                <Combine size={ICON} />
              </button>
              <span class="vector-taskbar__sep" />
            </Show>
            <Show when={one()}>
              <button class="vector-taskbar__btn" aria-label="Edit points" data-tip="Edit points — move anchors and handles (or double-click the shape)" onClick={() => act()?.toggleNodes()}>
                <SplinePointer size={ICON} />
              </button>
              <button class="vector-taskbar__btn" aria-label="Ungroup" data-tip="Ungroup (Shift+Ctrl+G)" onClick={() => act()?.ungroup()}>
                <Ungroup size={ICON} />
              </button>
            </Show>
            <button class="vector-taskbar__btn" aria-label="Join" data-tip="Join — close an open path, or join two at their nearest ends" onClick={() => act()?.join()}>
              <Spline size={ICON} />
            </button>
            <button class="vector-taskbar__btn" aria-label="Delete" data-tip="Delete the selected shapes (Delete)" onClick={() => act()?.remove()}>
              <Trash2 size={ICON} />
            </button>
            <button
              class="vector-taskbar__btn"
              aria-label="Properties"
              data-testid="vector-taskbar-properties"
              data-tip="Properties — position, size, fill, stroke and corners of the selection, typed in"
              onClick={() => revealPropertiesPanel()}
            >
              <SlidersHorizontal size={ICON} />
            </button>
            <button
              class="vector-taskbar__btn"
              aria-label="More shape actions"
              aria-haspopup="menu"
              data-tip="More — Simplify, Offset Path, Outline Stroke, Round Corners, arrange and more"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setShapeMenuAt({ x: r.left, y: r.bottom + 4 });
              }}
            >
              <Ellipsis size={ICON} />
            </button>
          </div>
        </Portal>
      )}
    </Show>
  );
};
