import { type Component, createSignal, For, Show } from 'solid-js';
import Eye from 'lucide-solid/icons/eye';
import Check from 'lucide-solid/icons/check';
import { toggleGrayscale, uiState } from '../../state/ui-store';
import { toggleFillShapeMode, toolState } from '../../state/tool-store';
import {
  guidesState,
  toggleGuidesVisible,
  toggleSymmetryAxis,
  toggleSymmetryEditing,
} from '../../state/guides-store';
import './view-menu.css';

/**
 * View menu — a finger-friendly home for the *non-destructive* view toggles
 * (grayscale value-check, fill mode, symmetry mirrors). These are modes/views,
 * deliberately kept out of the Adjustments menu (which holds destructive pixel
 * ops). Mirrors Krita/Photoshop, where these live under "View". Each item is a
 * checkbox-style toggle; the menu stays open so several can be flipped at once.
 */
const ViewMenu: Component = () => {
  const [open, setOpen] = createSignal(false);

  const symVert = () => guidesState.symmetry.mode === 'vertical' || guidesState.symmetry.mode === 'both';
  const symHoriz = () => guidesState.symmetry.mode === 'horizontal' || guidesState.symmetry.mode === 'both';
  const symOn = () => guidesState.symmetry.mode !== 'off';

  const guideOn = () =>
    guidesState.grid.enabled || guidesState.perspective.enabled || symOn() || guidesState.snapHV;

  /** Any view mode active → light up the button so the state is visible. */
  const anyActive = () =>
    uiState.grayscale || toolState.fillShapeMode || symOn() || (guideOn() && !guidesState.visible);

  const items = () => [
    { label: 'Grayscale (value-check)', active: uiState.grayscale, onClick: () => toggleGrayscale() },
    { label: 'Fill mode (silhouette)', active: toolState.fillShapeMode, onClick: () => toggleFillShapeMode() },
    {
      label: 'Show guides (snapping stays on)',
      active: guidesState.visible,
      disabled: !guideOn(),
      onClick: () => toggleGuidesVisible(),
    },
    { divider: true as const },
    { label: 'Symmetry — vertical', active: symVert(), onClick: () => toggleSymmetryAxis('vertical') },
    { label: 'Symmetry — horizontal', active: symHoriz(), onClick: () => toggleSymmetryAxis('horizontal') },
    {
      label: 'Move symmetry axis',
      active: guidesState.symmetry.editing,
      disabled: !symOn(),
      onClick: () => toggleSymmetryEditing(),
    },
  ];

  return (
    <div class="view-menu">
      <button
        class="button button--icon tip-right"
        classList={{ 'is-active': open() || anyActive() }}
        data-tip="View toggles (grayscale · fill · symmetry)"
        aria-label="View toggles"
        aria-haspopup="menu"
        aria-expanded={open()}
        onClick={() => setOpen((o) => !o)}
      >
        <Eye size={18} />
      </button>
      <Show when={open()}>
        <div class="view-menu__backdrop" onClick={() => setOpen(false)} />
        <div class="view-menu__menu" role="menu">
          <For each={items()}>
            {(item) =>
              'divider' in item ? (
                <div class="view-menu__divider" />
              ) : (
                <button
                  class="view-menu__item"
                  classList={{ 'is-active': item.active }}
                  role="menuitemcheckbox"
                  aria-checked={item.active}
                  disabled={item.disabled}
                  onClick={() => item.onClick()}
                >
                  <span class="view-menu__check">
                    <Show when={item.active}>
                      <Check size={14} />
                    </Show>
                  </span>
                  {item.label}
                </button>
              )
            }
          </For>
        </div>
      </Show>
    </div>
  );
};

export default ViewMenu;
