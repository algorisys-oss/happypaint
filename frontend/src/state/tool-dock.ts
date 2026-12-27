import { createEffect, createSignal, on } from 'solid-js';
import { addLayer, createVectorLayer, documentState, findLayerMeta, rasterizePathLayer } from './document-store';
import { setTool, toolAvailable, toolState, type Tool } from './tool-store';
import { flashNoticeActions } from './ui-store';

/**
 * The tool dock follows the active layer (vector toolbar, Phase 1, v0.259.0;
 * plan approved 2026-12-27). On a vector layer the dock shows a vector
 * toolbox and hides the tools that only lay down pixels; a paint layer
 * brings them back. A tool that works on both kinds stays picked; only a
 * paint-only tool is swapped out on a vector layer (for the vector layer's
 * last tool, else Select Shape), and coming back to a paint layer restores
 * the paint tool only if the dock made that swap and you kept its pick.
 */

const KEY = 'happypaint-dock-follows-layer';

function load(): boolean {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}

const [follows, setFollows] = createSignal(load());

/** "Tool dock follows the layer" (Settings; on by default). */
export const dockFollowsLayer = follows;

export function setDockFollowsLayer(on: boolean): void {
  setFollows(on);
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* non-fatal */
  }
}

/** Tools that only put pixels on a paint layer: hidden from the vector dock. */
export const PAINT_ONLY_TOOLS: ReadonlySet<Tool> = new Set<Tool>([
  'brush', 'eraser', 'smudge', 'mixer', 'fill', 'gradient', 'liquify',
]);

const TOOL_NAMES: Partial<Record<Tool, string>> = {
  brush: 'The Brush', eraser: 'The Eraser', smudge: 'Smudge', mixer: 'The Mixer brush',
  fill: 'Fill', gradient: 'The Gradient tool', liquify: 'Liquify',
};

/** Is the active layer a vector layer (a paths list, even an empty one)? */
export function activeIsVectorLayer(): boolean {
  const id = documentState.activeLayerId;
  return !!id && !!findLayerMeta(id)?.paths;
}

/** Does the dock show the vector toolbox now? */
export function vectorDock(): boolean {
  return dockFollowsLayer() && activeIsVectorLayer();
}

type DockKind = 'paint' | 'vector';
const lastTool: Record<DockKind, Tool | null> = { paint: null, vector: null };

/**
 * The tool to land on when the dock switches to `kind`, or null to keep the
 * current one. `dockPick` is the tool the dock itself chose on the last swap
 * to a vector layer (null if it chose none). Exported for tests.
 */
export function toolForDock(
  kind: DockKind,
  current: Tool,
  remembered: Tool | null,
  dockPick: Tool | null = null,
): Tool | null {
  if (kind === 'vector') {
    if (!PAINT_ONLY_TOOLS.has(current)) return null;
    return remembered && !PAINT_ONLY_TOOLS.has(remembered) ? remembered : 'vselect';
  }
  if (dockPick && current === dockPick && remembered && remembered !== current) return remembered;
  return null;
}

/**
 * Switch tools when the dock changes kind. Call once from a component that
 * lives as long as the editor.
 */
export function useToolDockFollow(): void {
  let dockPick: Tool | null = null;
  createEffect(
    on(
      () => (vectorDock() ? 'vector' : 'paint') as DockKind,
      (kind, prev) => {
        if (!prev || kind === prev) return;
        lastTool[prev] = toolState.tool;
        let want = toolForDock(kind, toolState.tool, lastTool[kind], dockPick);
        if (want && !toolAvailable(want)) want = kind === 'vector' ? 'pen' : 'brush';
        if (want) setTool(want);
        dockPick = kind === 'vector' && want ? want : null;
      },
    ),
  );
}

/**
 * A paint-only tool asked for on a vector layer (a shortcut, the command
 * palette, or a touch on the canvas): keep the current tool and offer a
 * paint layer to use it on.
 */
export function offerPaintLayer(tool: Tool): void {
  const id = documentState.activeLayerId;
  const name = TOOL_NAMES[tool] ?? 'That tool';
  flashNoticeActions(`Vector layer — ${name} paints on a paint layer`, [
    {
      label: 'New paint layer above',
      run: () => {
        addLayer();
        setTool(tool);
      },
    },
    {
      label: 'Convert to paint',
      run: () => {
        if (id) rasterizePathLayer(id);
        setTool(tool);
      },
    },
  ]);
}

/** Names for the vector-only Shape kinds (v0.259.1), for the offer below. */
export const EXTRA_NAMES = { arc: 'The Arc', spiral: 'The Spiral', grid: 'The Rectangular Grid' } as const;

/**
 * A vector-only shape (Arc, Spiral, Grid) asked for on a paint layer: keep
 * the paint layer as it is and offer a vector layer to draw it on.
 */
export function offerVectorLayer(name: string): void {
  flashNoticeActions(`Paint layer — ${name} draws editable shapes on a vector layer`, [
    { label: 'New vector layer above', run: () => void createVectorLayer() },
  ]);
}

/**
 * Pick a tool the way a person asks for one (shortcut, command palette):
 * a paint-only tool on a vector layer becomes the offer above instead.
 * Returns whether the tool was picked.
 */
export function pickTool(tool: Tool): boolean {
  if (PAINT_ONLY_TOOLS.has(tool) && activeIsVectorLayer()) {
    offerPaintLayer(tool);
    return false;
  }
  setTool(tool);
  return true;
}
