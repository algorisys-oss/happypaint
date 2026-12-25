import { createSignal, onCleanup, Show, type Component } from 'solid-js';
import {
  dipInkActive,
  dipInkPrefs,
  dipNib,
  inkLevel,
  setInkWellPos,
} from '../../state/dip-ink-store';
import { brushState } from '../../state/brush-store';
import { toolState } from '../../state/tool-store';
import { isCompact } from '../../state/ui-store';
import { formatCombo } from '../../input/keybindings';
import { combosFor } from '../../state/settings-store';

/**
 * Dip-ink mode UI (v0.256.0): the ink-bottle gauge for the toolbar and the
 * optional ink well on the canvas. Both dip the nib when pressed.
 */

/** An ink bottle whose ink shows how much is left on the nib (0..1). */
export const InkBottleIcon: Component<{ level: number; size?: number }> = (props) => {
  const size = () => props.size ?? 20;
  // Inside of the bottle body: y 10..21 (11 units tall).
  const h = () => 11 * Math.min(1, Math.max(0, props.level));
  return (
    <svg width={size()} height={size()} viewBox="0 0 24 24" aria-hidden="true" class="ink-bottle">
      <rect class="ink-bottle__ink" x="5.5" y={21 - h()} width="13" height={h()} rx="1.5" />
      <path
        d="M9 3h6v3l3 3v11.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 20.5V9l3-3z"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linejoin="round"
      />
      <path d="M8.5 6h7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
    </svg>
  );
};

const pct = (l: number) => `${Math.round(l * 100)}%`;
const dipKey = (): string => formatCombo(combosFor('dip-ink')[0] ?? '');

/** Visible when the current brush is an Ink brush and dip-ink mode is on. */
export const dipInkShown = (): boolean => toolState.tool === 'brush' && dipInkActive(brushState.presetId);

/** Toolbar button: the gauge, and a press dips the nib. Not on a phone, whose
 *  header has no room (the title went under the icons): the ink well stands
 *  in for it there. */
export const InkBottleButton: Component<{ iconSize: number }> = (props) => (
  <Show when={dipInkShown() && !isCompact()}>
    <button
      class="button button--icon tip-right ink-bottle-button"
      classList={{ 'is-low': inkLevel() < 0.15 }}
      data-tip={`Ink ${pct(inkLevel())} — press to dip the pen${dipKey() ? ` (${dipKey()})` : ''}`}
      aria-label={`Dip the pen, ink ${pct(inkLevel())}`}
      data-testid="ink-bottle"
      onClick={() => dipNib()}
    >
      <InkBottleIcon level={inkLevel()} size={props.iconSize} />
      <span class="editor__tools-label">Ink {pct(inkLevel())}</span>
    </button>
  </Show>
);

const WELL = 56;
const clampPos = (x: number, y: number) => ({
  x: Math.min(Math.max(0, x), Math.max(0, window.innerWidth - WELL)),
  y: Math.min(Math.max(0, y), Math.max(0, window.innerHeight - WELL)),
});

/**
 * The ink well on the canvas: touch it with the pen (or tap it) to dip; drag
 * it to move it. It sits above the canvas, so the touch never paints.
 */
export const InkWell: Component = () => {
  const pos = () => {
    const p = dipInkPrefs().wellPos;
    // Default: lower left, clear of the tool column and the layer panel (and,
    // on a phone, above the bottom tool strip).
    return p ? clampPos(p.x, p.y) : clampPos(150, window.innerHeight - WELL - (window.innerWidth < 700 ? 200 : 72));
  };
  const [drag, setDrag] = createSignal<{ id: number; dx: number; dy: number; sx: number; sy: number; moved: boolean } | null>(null);
  const [live, setLive] = createSignal<{ x: number; y: number } | null>(null);
  const [dipped, setDipped] = createSignal(false);
  let flash: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(flash));
  const at = () => live() ?? pos();

  const down = (e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const p = at();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    setDrag({ id: e.pointerId, dx: e.clientX - p.x, dy: e.clientY - p.y, sx: e.clientX, sy: e.clientY, moved: false });
  };
  const move = (e: PointerEvent) => {
    const d = drag();
    if (!d || d.id !== e.pointerId) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 8) return;
    if (!d.moved) setDrag({ ...d, moved: true });
    setLive(clampPos(e.clientX - d.dx, e.clientY - d.dy));
  };
  const up = (e: PointerEvent) => {
    const d = drag();
    if (!d || d.id !== e.pointerId) return;
    setDrag(null);
    if (d.moved) {
      const p = live();
      setLive(null);
      if (p) setInkWellPos(p);
      return;
    }
    dipNib();
    setDipped(true);
    clearTimeout(flash);
    flash = setTimeout(() => setDipped(false), 350);
  };

  return (
    <div
      class="ink-well"
      classList={{ 'is-dipped': dipped(), 'is-low': inkLevel() < 0.15 }}
      style={{ left: `${at().x}px`, top: `${at().y}px`, width: `${WELL}px`, height: `${WELL}px` }}
      role="button"
      tabIndex={0}
      aria-label={`Ink well: touch to dip the pen, ink ${pct(inkLevel())}`}
      title={`Touch with the pen to dip (ink ${pct(inkLevel())}); drag to move`}
      data-testid="ink-well"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => {
        setDrag(null);
        setLive(null);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          dipNib();
        }
      }}
    >
      <InkBottleIcon level={inkLevel()} size={34} />
    </div>
  );
};

/** Mount point: shows the well when it is wanted (always on a phone, where
 *  it is the gauge too) and dip ink applies. */
export const InkWellLayer: Component = () => (
  <Show when={(dipInkPrefs().well || isCompact()) && dipInkShown()}>
    <InkWell />
  </Show>
);
