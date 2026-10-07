import { type Component, createSignal, For, Show } from 'solid-js';
import Eye from 'lucide-solid/icons/eye';
import Check from 'lucide-solid/icons/check';
import {
  cycleProofGamutWarn,
  flashNotice,
  toggleBrushPanel,
  toggleChrome,
  toggleGrayscale,
  toggleHelp,
  toggleLayersPanel,
  toggleProofBlackInk,
  toggleProofPaperWhite,
  togglePropertiesPanel,
  toggleScrollbars,
  toggleReference,
  toggleSettings,
  toggleSoftProof,
  toggleToolbarOrientation,
  uiState,
} from '../../state/ui-store';
import { clearPressProfile, loadPressProfileFile, pressProfile } from '../../state/press-profile-store';
import { toggleFillShapeMode, toolState } from '../../state/tool-store';
import {
  guidesState,
  toggleGuidesEditing,
  toggleGuidesVisible,
  toggleMeasuring,
  toggleRulers,
  toggleSymmetryAxis,
  toggleSymmetryEditing,
} from '../../state/guides-store';
import { combosFor } from '../../state/settings-store';
import { isAboutOpen, openAbout } from '../about-dialog/about-dialog';
import { type ActionId, formatCombo } from '../../input/keybindings';
import './view-menu.css';

/**
 * View menu — the single, discoverable home for *non-destructive* view state:
 * view modes (grayscale value-check, fill mode, symmetry mirrors) **and** the
 * show/hide toggles for panels (Layers, Brush, Reference, …) and the workspace
 * chrome (Zen mode, toolbar orientation). Mirrors Krita/Photoshop's "View" /
 * "Window" menus and the sibling yappy app, where panel visibility lives in one
 * checkbox menu instead of being scattered across toolbars. Destructive pixel
 * ops stay in the Adjustments menu. Each item is a checkbox-style toggle and the
 * menu stays open so several can be flipped at once.
 */

type MenuItem =
  | { divider: true }
  | { header: string }
  | { label: string; active: boolean; onClick: () => void; disabled?: boolean; shortcut?: string };

/** Primary (first) combo currently bound to an action, pretty-printed. */
const shortcutFor = (id: ActionId): string => {
  const combo = combosFor(id)[0];
  return combo ? formatCombo(combo) : '';
};

/** Pick a press `.icc` to proof (and separate) through. Same profile the TIFF
 *  export uses — loading it from either place is the same press. */
const pickPressProfile = (): void => {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.icc,.icm';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const p = await loadPressProfileFile(file);
      flashNotice(`Press profile loaded: ${p.name}`);
    } catch (e) {
      flashNotice(`Couldn't use that profile: ${(e as Error).message}`, 4000);
    }
  };
  input.click();
};

const ViewMenu: Component = () => {
  const [open, setOpen] = createSignal(false);

  const symVert = () => guidesState.symmetry.mode === 'vertical' || guidesState.symmetry.mode === 'both';
  const symHoriz = () => guidesState.symmetry.mode === 'horizontal' || guidesState.symmetry.mode === 'both';
  const symOn = () => guidesState.symmetry.mode !== 'off';

  const guideOn = () =>
    guidesState.grid.enabled ||
    guidesState.perspective.enabled ||
    symOn() ||
    guidesState.snapHV ||
    guidesState.rulers ||
    guidesState.lines.length > 0;

  /** Any view mode active → light up the button so the state is visible. */
  const anyActive = () =>
    uiState.grayscale ||
    uiState.softProof ||
    uiState.proofGamutWarn > 0 ||
    toolState.fillShapeMode ||
    symOn() ||
    (guideOn() && !guidesState.visible);

  const items = (): MenuItem[] => [
    { header: 'View' },
    { label: 'Grayscale (value-check)', active: uiState.grayscale, shortcut: 'Ctrl + Y', onClick: () => toggleGrayscale() },
    { label: 'Print preview (CMYK proof)', active: uiState.softProof, onClick: () => toggleSoftProof() },
    {
      // Independent of the proof (Photoshop/Affinity behave the same): the
      // proof shows what a colour becomes, this shows where the press moved it.
      label: `Non-printable colours${uiState.proofGamutWarn ? ` (ΔE > ${uiState.proofGamutWarn})` : ''}`,
      active: uiState.proofGamutWarn > 0,
      onClick: () => cycleProofGamutWarn(),
    },
    // Press options only matter once you're proofing, so they fold away with it.
    ...(uiState.softProof
      ? ([
          {
            label: `　Press: ${pressProfile()?.name ?? 'Generic coated (built-in)'}`,
            active: !!pressProfile(),
            onClick: () => (pressProfile() ? clearPressProfile() : pickPressProfile()),
          },
          {
            label: '　Simulate paper white',
            active: uiState.proofPaperWhite,
            onClick: () => toggleProofPaperWhite(),
          },
          {
            label: '　Simulate black ink',
            active: uiState.proofBlackInk,
            onClick: () => toggleProofBlackInk(),
          },
        ] as MenuItem[])
      : []),
    {
      label: 'Fill mode (silhouette)',
      active: toolState.fillShapeMode,
      shortcut: shortcutFor('toggle-fill-shape'),
      onClick: () => toggleFillShapeMode(),
    },
    {
      label: 'Show guides (snapping stays on)',
      active: guidesState.visible,
      disabled: !guideOn(),
      onClick: () => toggleGuidesVisible(),
    },
    {
      label: 'Rulers',
      active: guidesState.rulers,
      shortcut: shortcutFor('toggle-rulers'),
      onClick: () => toggleRulers(),
    },
    {
      label: 'Scrollbars',
      active: uiState.scrollbars,
      onClick: () => toggleScrollbars(),
    },
    {
      label: 'Edit guides (draw / move / angle)',
      active: guidesState.linesEditing,
      onClick: () => toggleGuidesEditing(),
    },
    {
      label: 'Measure',
      active: guidesState.measuring,
      onClick: () => toggleMeasuring(),
    },
    { label: 'Symmetry — vertical', active: symVert(), onClick: () => toggleSymmetryAxis('vertical') },
    { label: 'Symmetry — horizontal', active: symHoriz(), onClick: () => toggleSymmetryAxis('horizontal') },
    {
      label: 'Move symmetry axis',
      active: guidesState.symmetry.editing,
      disabled: !symOn(),
      onClick: () => toggleSymmetryEditing(),
    },
    { divider: true },
    { header: 'Panels' },
    {
      label: 'Layers',
      active: uiState.layersPanelOpen,
      shortcut: shortcutFor('toggle-layers-panel'),
      onClick: () => toggleLayersPanel(),
    },
    {
      label: 'Properties',
      active: uiState.propertiesOpen,
      onClick: () => togglePropertiesPanel(),
    },
    {
      label: 'Brush settings',
      active: uiState.brushPanelOpen,
      shortcut: shortcutFor('toggle-brush-panel'),
      onClick: () => toggleBrushPanel(),
    },
    {
      label: 'Reference image',
      active: uiState.referenceOpen,
      shortcut: shortcutFor('toggle-reference'),
      onClick: () => toggleReference(),
    },
    { label: 'Settings', active: uiState.settingsOpen, onClick: () => toggleSettings() },
    {
      label: 'Shortcuts & gestures',
      active: uiState.helpOpen,
      shortcut: shortcutFor('toggle-help'),
      onClick: () => toggleHelp(),
    },
    { divider: true },
    { header: 'Workspace' },
    {
      label: 'Zen mode (hide all chrome)',
      active: uiState.chromeHidden,
      shortcut: 'Tab',
      onClick: () => toggleChrome(),
    },
    {
      label: 'Horizontal toolbar',
      active: uiState.toolbar.orientation === 'horizontal',
      onClick: () => toggleToolbarOrientation(),
    },
    { divider: true },
    { header: 'App' },
    { label: 'About HappyPaint', active: isAboutOpen(), onClick: () => openAbout() },
  ];

  return (
    <div class="view-menu">
      <button
        class="button button--icon tip-right"
        classList={{ 'is-active': open() || anyActive() }}
        data-tip="View · panels · workspace"
        aria-label="View and panels menu"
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
              ) : 'header' in item ? (
                <div class="view-menu__header">{item.header}</div>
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
                  <span class="view-menu__label">{item.label}</span>
                  <Show when={item.shortcut}>
                    <span class="view-menu__shortcut">{item.shortcut}</span>
                  </Show>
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
