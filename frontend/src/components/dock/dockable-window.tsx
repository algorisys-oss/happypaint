import { type Component, createSignal, type JSX, Show } from 'solid-js';
import GripHorizontal from 'lucide-solid/icons/grip-horizontal';
import X from 'lucide-solid/icons/x';
import { createFloatDrag } from '../../utils/float-drag';
import {
  applyPanelDrop,
  type DockPanelId,
  FLOAT_RESIZE,
  floatHome,
  panelDropPreview,
  panelSizeStyle,
  registerFloatPositioner,
  setDockPreview,
  setPanelSize,
} from '../../state/dock-store';
import { FloatResizeHandles } from './float-resize-handles';
import { floatDropClass, FloatCollapseButton, PinButton, floatCollapsedClass, onFloatTitleDblClick } from './float-collapse';
import { floatZ } from '../../state/float-stack';
import './dockable-window.css';

/**
 * dockable-window — the shell every simple dockable panel repeats: a floating
 * window with a remembered position, a title bar that tears off and docks, the
 * fold button, resize handles. Properties, Align and Palettes each carry their
 * own copy; the Krita dockers (Navigator, Undo History; docs/pro-workspace-
 * spec.md, phase 3) share this one instead.
 *
 * State is module-scoped per panel (call this once, at module level): docking
 * re-mounts the component, and the drag has to outlive that.
 */
export function createDockableWindow(opts: {
  id: DockPanelId;
  label: string;
  /** localStorage key for the floating position. */
  posKey: string;
  /** Where it first floats, in CSS px. */
  defaultPos: () => { x: number; y: number };
  close: () => void;
}) {
  let el: HTMLElement | undefined;
  const setEl = (e: HTMLElement): void => {
    el = e;
  };

  const loadPos = (): { x: number; y: number } => {
    try {
      const raw = localStorage.getItem(opts.posKey);
      if (raw) {
        const p = JSON.parse(raw) as { x: number; y: number };
        if (typeof p?.x === 'number' && typeof p?.y === 'number') return p;
      }
    } catch {
      /* non-fatal — the panel just opens at its default spot */
    }
    return opts.defaultPos();
  };
  const [pos, setPosSignal] = createSignal(loadPos());
  const setPos = (p: { x: number; y: number }): void => {
    setPosSignal(p);
    try {
      localStorage.setItem(opts.posKey, JSON.stringify(p));
    } catch {
      /* non-fatal */
    }
  };
  // A floating group dissolving down to this panel floats it where the group was.
  registerFloatPositioner(opts.id, (p) => setPos(p));

  const drag = createFloatDrag(
    () => el,
    (p) => {
      floatHome(opts.id); // leave a dock or a floating group first
      setPos(p);
    },
    {
      onMove: (e) => setDockPreview(panelDropPreview(e, el)),
      onDrop: (e) => {
        setDockPreview(null);
        applyPanelDrop(opts.id, e, el);
      },
    },
  );

  /** The title bar: drag to move or dock, double-click to fold, ✕ to close. */
  const Title: Component<{ docked?: boolean }> = (props) => (
    <div
      class="dock-window__title panel-title"
      onPointerDown={drag.down}
      onDblClick={onFloatTitleDblClick(opts.id, () => !props.docked)}
    >
      <GripHorizontal size={14} class="dock-window__grip panel-title__grip" />
      <span class="panel-title__name">{opts.label}</span>
      <div class="dock-window__actions">
        <PinButton id={opts.id} />
        <Show when={!props.docked}>
          <FloatCollapseButton id={opts.id} />
        </Show>
        <button
          class="button button--icon panel-title__close"
          data-tip="Close"
          aria-label={`Close ${opts.label.toLowerCase()} panel`}
          onClick={() => opts.close()}
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );

  /** The floating window (placement 'home'/'float'); the docked form lives in DockZone. */
  const Window: Component<{ children: JSX.Element }> = (props) => (
    <div
      ref={setEl}
      class="dock-window"
      data-float-panel={opts.id}
      classList={{ ...floatCollapsedClass(opts.id, true), ...floatDropClass(opts.id) }}
      style={{ left: `${pos().x}px`, top: `${pos().y}px`, ...panelSizeStyle(opts.id), 'z-index': floatZ(opts.id) }}
      role="dialog"
      aria-label={opts.label}
    >
      {props.children}
      <FloatResizeHandles
        getEl={() => el}
        min={FLOAT_RESIZE[opts.id].min}
        onResize={(r) => {
          setPos({ x: r.x, y: r.y });
          setPanelSize(opts.id, { w: r.w, h: r.h });
        }}
      />
    </div>
  );

  return { drag, setEl, Title, Window };
}
