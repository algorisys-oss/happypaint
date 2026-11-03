import { type Component, createEffect, For, onCleanup, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import BoxSelect from 'lucide-solid/icons/square-dashed';
import PaintBucket from 'lucide-solid/icons/paint-bucket';
import PenLine from 'lucide-solid/icons/pen-line';
import SquareDashed from 'lucide-solid/icons/square-dashed';
import Trash2 from 'lucide-solid/icons/trash-2';
import Scaling from 'lucide-solid/icons/scaling';
import {
  deletePath,
  fillPath,
  makeSelectionFromPath,
  pathMenuAt,
  pathOpTargetName,
  setPathMenuAt,
  setStrokePathDialogOpen,
  setStrokePathPressure,
  setStrokePathTool,
  strokePath,
  strokePathDialogOpen,
  strokePathPressure,
  strokePathTool,
  transformPath,
  vectorMaskFromPath,
  type StrokePathTool,
} from '../../state/path-ops-store';
import { pushEscape } from '../../utils/escape-stack';

const ICON = 15;
const MENU_W = 230;

/**
 * Photoshop's path menu (artist feedback round 21; their screenshot is the
 * spec): Make Selection, Fill Path, Stroke Path…, Create Vector Mask, Delete
 * Path, Free Transform Path. Opened by right-clicking the canvas with the Pen
 * tool, or the Pen strip's Path button. Everything acts on the active path
 * layer; the line under the title names the layer the pixels will land on,
 * because "the active layer" of Photoshop is the path itself here.
 */
export const PathMenu: Component = () => {
  let el: HTMLDivElement | undefined;
  createEffect(() => {
    const at = pathMenuAt();
    if (!at || !el) return;
    const w = el.offsetWidth || MENU_W;
    const h = el.offsetHeight;
    el.style.left = `${Math.max(8, Math.min(at.x, window.innerWidth - w - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(at.y, window.innerHeight - h - 8))}px`;
  });
  createEffect(() => {
    if (pathMenuAt()) onCleanup(pushEscape(() => setPathMenuAt(null)));
  });
  const run = (fn: () => void) => () => {
    setPathMenuAt(null);
    fn();
  };
  const target = () => pathOpTargetName();

  return (
    <Portal>
      <Show when={pathMenuAt()}>
        <div
          class="layer-menu__backdrop"
          onClick={() => setPathMenuAt(null)}
          onContextMenu={(e) => {
            e.preventDefault();
            setPathMenuAt(null);
          }}
        >
          <div
            ref={el}
            class="layer-menu path-menu"
            role="menu"
            aria-label="Path"
            style={{ width: `${MENU_W}px` }}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="path-menu__hint">
              {target() ? <>Pixels go onto “{target()}”, the layer below</> : 'No paint layer below the path — Fill and Stroke make one'}
            </div>
            <button class="layer-menu__item" role="menuitem" onClick={run(makeSelectionFromPath)}>
              <BoxSelect size={ICON} /> Make Selection
            </button>
            <button class="layer-menu__item" role="menuitem" onClick={run(fillPath)}>
              <PaintBucket size={ICON} /> Fill Path
            </button>
            <button class="layer-menu__item" role="menuitem" onClick={run(() => setStrokePathDialogOpen(true))}>
              <PenLine size={ICON} /> Stroke Path…
            </button>
            <button class="layer-menu__item" role="menuitem" onClick={run(vectorMaskFromPath)}>
              <SquareDashed size={ICON} /> Create Vector Mask
            </button>
            <div class="layer-menu__sep" />
            <button class="layer-menu__item" role="menuitem" onClick={run(transformPath)}>
              <Scaling size={ICON} /> Free Transform Path
            </button>
            <button class="layer-menu__item layer-menu__item--danger" role="menuitem" onClick={run(deletePath)}>
              <Trash2 size={ICON} /> Delete Path
            </button>
          </div>
        </div>
      </Show>
    </Portal>
  );
};

const TOOLS: { id: StrokePathTool; label: string }[] = [
  { id: 'brush', label: 'Brush' },
  { id: 'eraser', label: 'Eraser' },
  { id: 'smudge', label: 'Smudge' },
  { id: 'mixer', label: 'Mixer Brush' },
];

/** Photoshop's Stroke Path dialog: a tool and Simulate Pressure. */
export const StrokePathDialog: Component = () => {
  createEffect(() => {
    if (strokePathDialogOpen()) onCleanup(pushEscape(() => setStrokePathDialogOpen(false)));
  });
  const ok = () => {
    setStrokePathDialogOpen(false);
    strokePath(strokePathTool(), strokePathPressure());
  };
  return (
    <Show when={strokePathDialogOpen()}>
      <div class="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && setStrokePathDialogOpen(false)}>
        <div
          class="dialog dialog--compact"
          role="dialog"
          aria-label="Stroke Path"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'BUTTON') {
              e.preventDefault();
              ok();
            }
          }}
        >
          <h2 class="dialog__title">Stroke Path</h2>
          <label class="dialog__field">
            Tool
            <select
              value={strokePathTool()}
              onChange={(e) => setStrokePathTool(e.currentTarget.value as StrokePathTool)}
            >
              <For each={TOOLS}>{(t) => <option value={t.id}>{t.label}</option>}</For>
            </select>
          </label>
          <label class="dialog__check">
            <input
              type="checkbox"
              checked={strokePathPressure()}
              onChange={(e) => setStrokePathPressure(e.currentTarget.checked)}
            />
            Simulate Pressure
          </label>
          <p class="dialog__hint">
            Uses the current brush, traced exactly along the path. Simulate
            Pressure tapers both ends as a pen would; the brush’s pressure
            settings decide whether that thins, fades or both.
          </p>
          <div class="dialog__actions">
            <button class="button" onClick={() => setStrokePathDialogOpen(false)}>
              Cancel
            </button>
            <button class="button button--primary" onClick={ok}>
              OK
            </button>
          </div>
        </div>
      </div>
    </Show>
  );
};
