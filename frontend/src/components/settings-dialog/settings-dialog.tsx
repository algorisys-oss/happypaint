import { dockHiddenCount, openCustomiseDock } from '../../state/vector-dock-prefs';
import { drawingSoundPrefs, setDrawingSoundsOn, setDrawingSoundsVolume } from '../../state/drawing-sounds-store';
import { dockFollowsLayer, setDockFollowsLayer } from '../../state/tool-dock';
import { type Component, For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from 'solid-js';
import { canScaleUi, UI_SCALES } from '../../utils/ui-scale';
import RotateCcw from 'lucide-solid/icons/rotate-ccw';
import { toggleSettings } from '../../state/ui-store';
import { DEFAULT_MAX_HISTORY_ENTRIES } from '../../engine/history/history';
import { deviceHistoryBudget } from '../../utils/device-memory';
import { historyState } from '../../state/history-store';
import {
  AUTOSAVE_MODES,
  type AutosaveMode,
  BRUSH_SIZE_HARD_MAX,
  type BrushCursorStyle,
  actionForEvent,
  DEFAULT_MAX_OPEN_TABS,
  MAX_HISTORY_STEPS,
  MAX_OPEN_TABS,
  MIN_HISTORY_STEPS,
  MIN_OPEN_TABS,
  combosFor,
  resetAllKeybindings,
  resetKeybinding,
  setBrushCursor,
  setBrushSizeScaling,
  setCursorThickness,
  setCursorTipShape,
  setCursorUseColor,
  setPenDipRecovery,
  setPanelAutoTarget,
  setQuickShape,
  setQuickShapeHoldMs,
  setQuickShapeMouse,
  DEFAULT_QUICKSHAPE_HOLD_MS,
  setKeybinding,
  setAutosave,
  setCompactLayers,
  setKeepPsdData,
  setSavePicture,
  setDocumentTabs,
  setSideSliders,
  setUiScale,
  setSideSlidersMode,
  setMaxBrushSize,
  setMaxHistorySteps,
  setMaxOpenTabs,
  settingsState,
} from '../../state/settings-store';
import { SIDE_SLIDER_MODES, type SideSlidersMode } from '../../utils/side-sliders-placement';
import {
  type ActionId,
  KEY_ACTIONS,
  type KeyAction,
  eventToCombo,
  formatCombo,
} from '../../input/keybindings';
import PenPressureSetting from './pen-pressure-setting';
import { checkStorage, describeStorage, requestPersistentStorage, type StorageReading } from '../../storage/storage-health';
import './settings-dialog.css';

/** QuickShape hold times offered in Settings (ms). */
const QUICKSHAPE_HOLD_CHOICES = [400, 600, 800, 1000, 1500, 2000];

/** How much browser storage the drawings use (2026-12-24). */
const StorageRow: Component = () => {
  const [reading, setReading] = createSignal<StorageReading | null | undefined>(undefined);
  onMount(() => {
    void requestPersistentStorage()
      .then(() => checkStorage())
      .then(setReading);
  });
  return (
    <div class="settings__row">
      <span class="settings__label">
        Storage
        <span class="settings__sublabel">
          Drawings are kept in this browser’s storage (in the desktop app, the app’s own). “Persistent”
          means it is not cleared when the disk runs low. Save important drawings to files as well.
        </span>
      </span>
      <div class="settings__binding" data-testid="settings-storage">
        {reading() === undefined ? 'Checking…' : reading() ? describeStorage(reading()!) : 'Not reported by this browser'}
      </div>
    </div>
  );
};

const CATEGORIES: KeyAction['category'][] = ['Tools', 'Brush', 'View', 'Animation'];

/** Bytes → whole megabytes, for the history memory readout. */
const mb = (bytes: number) => Math.round(bytes / (1024 * 1024));

const SettingsDialog: Component = () => {
  const [capturing, setCapturing] = createSignal<ActionId | null>(null);
  /**
   * Search (v0.241.12, tester request): filter the rows as you type — by a
   * setting's name or description, a shortcut's action or keys. A group whose
   * title matches shows whole; groups and shortcut categories left empty
   * hide. On the DOM, so every row (the pen-pressure pad included) is
   * searchable without each needing its own keywords.
   */
  const [query, setQuery] = createSignal('');
  let dialogEl: HTMLDivElement | undefined;
  const [noMatch, setNoMatch] = createSignal(false);
  createEffect(() => {
    const q = query().trim().toLowerCase();
    const root = dialogEl;
    if (!root) return;
    let any = false;
    for (const group of Array.from(root.querySelectorAll<HTMLElement>('.settings__group'))) {
      const title = group.querySelector('.settings__group-title')?.textContent?.toLowerCase() ?? '';
      const whole = !q || title.includes(q);
      let shown = 0;
      for (const row of Array.from(group.querySelectorAll<HTMLElement>('.settings__row'))) {
        const hit = whole || (row.textContent ?? '').toLowerCase().includes(q);
        row.hidden = !hit;
        if (hit) shown++;
      }
      for (const cat of Array.from(group.querySelectorAll<HTMLElement>('.settings__cat'))) {
        cat.hidden = !cat.querySelector('.settings__row:not([hidden])');
      }
      for (const hint of Array.from(group.querySelectorAll<HTMLElement>('.settings__hint'))) hint.hidden = !!q && !whole;
      group.hidden = shown === 0;
      if (shown) any = true;
    }
    setNoMatch(!!q && !any);
  });

  // Combos bound to more than one action — flagged so the user can fix clashes.
  const duplicates = createMemo(() => {
    void settingsState.keybindings; // track overrides
    const count = new Map<string, number>();
    for (const a of KEY_ACTIONS) {
      for (const c of combosFor(a.id)) count.set(c, (count.get(c) ?? 0) + 1);
    }
    return new Set([...count].filter(([, n]) => n > 1).map(([c]) => c));
  });

  const onCaptureKey = (e: KeyboardEvent) => {
    const id = capturing();
    if (!id) {
      if (e.key === 'Escape') {
        e.preventDefault();
        // A search in progress: Esc clears it first (v0.241.12); the next
        // Esc closes the dialog.
        if (query()) setQuery('');
        else toggleSettings(false);
      }
      // The canvas keyboard handler stands down while this dialog is open, so
      // the Settings chord has to close it from here — otherwise Ctrl+, opens
      // but never toggles shut. This listener is on the CAPTURE phase, so it
      // must also stop the event: the canvas handler would otherwise see the
      // store already flipped to closed and re-open the dialog in the same
      // keystroke.
      if (actionForEvent(e) === 'toggle-settings') {
        e.preventDefault();
        e.stopImmediatePropagation();
        toggleSettings(false);
      }
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === 'Escape') {
      setCapturing(null);
      return;
    }
    // Wait for a real key, not a lone modifier.
    if (['Control', 'Meta', 'Alt', 'Shift'].includes(e.key)) return;
    setKeybinding(id, eventToCombo(e));
    setCapturing(null);
  };

  onMount(() => window.addEventListener('keydown', onCaptureKey, true));
  onCleanup(() => window.removeEventListener('keydown', onCaptureKey, true));

  const primaryCombo = (id: ActionId) => combosFor(id)[0] ?? '';
  const isOverridden = (id: ActionId) => settingsState.keybindings[id] != null;

  return (
    <div
      class="dialog-backdrop"
      onPointerDown={(e) => e.target === e.currentTarget && toggleSettings(false)}
    >
      <div class="dialog dialog--settings" role="dialog" aria-label="Settings" ref={dialogEl}>
        <h2 class="dialog__title">Settings</h2>
        <input
          class="settings__search"
          type="search"
          placeholder="Search settings and shortcuts"
          aria-label="Search settings"
          data-testid="settings-search"
          value={query()}
          onInput={(e) => setQuery(e.currentTarget.value)}
        />
        <Show when={noMatch()}>
          <p class="settings__hint" data-testid="settings-no-match">No setting matches “{query().trim()}”.</p>
        </Show>

        <section class="settings__group">
          <h3 class="settings__group-title">Keyboard shortcuts</h3>
          <p class="settings__hint">
            Click a shortcut, then press the new key combination. Esc cancels.
          </p>

          <For each={CATEGORIES}>
            {(cat) => (
              <div class="settings__cat">
                <h4 class="settings__cat-title">{cat}</h4>
                <For each={KEY_ACTIONS.filter((a) => a.category === cat)}>
                  {(action) => (
                    <div class="settings__row">
                      <span class="settings__label">{action.label}</span>
                      <div class="settings__binding">
                        <Show when={duplicates().has(primaryCombo(action.id))}>
                          <span class="settings__dup" title="This shortcut is used by another action">
                            duplicate
                          </span>
                        </Show>
                        <button
                          class="settings__key"
                          classList={{ 'is-capturing': capturing() === action.id }}
                          onClick={() =>
                            setCapturing((c) => (c === action.id ? null : action.id))
                          }
                        >
                          {capturing() === action.id
                            ? 'Press keys…'
                            : formatCombo(primaryCombo(action.id))}
                        </button>
                        <button
                          class="settings__reset"
                          title="Reset to default"
                          disabled={!isOverridden(action.id)}
                          onClick={() => resetKeybinding(action.id)}
                          aria-label={`Reset ${action.label} shortcut`}
                        >
                          <RotateCcw size={13} />
                        </button>
                      </div>
                    </div>
                  )}
                </For>
              </div>
            )}
          </For>
        </section>

        <section class="settings__group">
          <h3 class="settings__group-title">Documents</h3>
          <div class="settings__row">
            <span class="settings__label">
              Auto-save
              <span class="settings__sublabel">
                When your drawing is saved to this browser, so the gallery has it. Saving
                runs alongside drawing and only writes what changed. On Manual, save with
                Ctrl/Cmd+S; switching drawings or leaving the editor still saves, and
                closing the tab with unsaved changes asks first.
              </span>
            </span>
            <div class="settings__binding">
              <select
                class="settings__select"
                aria-label="Auto-save"
                value={settingsState.autosave}
                onChange={(e) => setAutosave(e.currentTarget.value as AutosaveMode)}
              >
                <For each={AUTOSAVE_MODES}>{(m) => <option value={m.id}>{m.label}</option>}</For>
              </select>
            </div>
          </div>
          <div class="settings__row">
            <span class="settings__label">
              Compact layer storage
              <span class="settings__sublabel">
                Layers you are not working on keep only their painted parts, so drawings
                with many layers need far less graphics memory. The picture is exactly
                the same. Turn off only if a drawing misbehaves; every layer then goes
                back to full size.
              </span>
            </span>
            <div class="settings__binding">
              <label class="settings__toggle">
                <input
                  type="checkbox"
                  checked={settingsState.compactLayers}
                  onChange={(e) => setCompactLayers(e.currentTarget.checked)}
                />
                <span>{settingsState.compactLayers ? 'On' : 'Off'}</span>
              </label>
            </div>
          </div>
          <div class="settings__row">
            <span class="settings__label">
              Keep Photoshop data
              <span class="settings__sublabel">
                When you open a PSD, keep Photoshop’s own data for each layer (text, smart
                objects, effects, 16-bit values), stored compactly, so layers you don’t paint
                on go back to Photoshop exactly as they came. Turn off if you won’t take the
                drawing back to Photoshop: it opens as plain layers and takes less space, and
                exporting it as PSD writes a new file. Applies to PSDs you open from now on;
                Image ▸ Remove Photoshop data does it for one drawing.
              </span>
            </span>
            <div class="settings__binding">
              <label class="settings__toggle">
                <input
                  type="checkbox"
                  checked={settingsState.keepPsdData}
                  onChange={(e) => setKeepPsdData(e.currentTarget.checked)}
                />
                <span>{settingsState.keepPsdData ? 'On' : 'Off'}</span>
              </label>
            </div>
          </div>
          <StorageRow />
          <div class="settings__row">
            <span class="settings__label">
              Save a full-size picture
              <span class="settings__sublabel">
                Each .happypaint file you save also holds the finished drawing as one PNG, as
                Export PNG makes it, so it can still be seen where happypaint can’t open it.
                It roughly doubles the size of a one-layer drawing. Turn off for smaller
                files; the next Save follows the setting.
              </span>
            </span>
            <div class="settings__binding">
              <label class="settings__toggle">
                <input
                  type="checkbox"
                  checked={settingsState.savePicture}
                  onChange={(e) => setSavePicture(e.currentTarget.checked)}
                />
                <span>{settingsState.savePicture ? 'On' : 'Off'}</span>
              </label>
            </div>
          </div>
          <div class="settings__row">
            <span class="settings__label">
              Open documents in tabs
              <span class="settings__sublabel">
                Keep several drawings open and switch between them from a strip above
                the canvas, instead of going back to the gallery each time. Only the
                drawing you are looking at is loaded, so the others cost nothing to
                keep open — but switching reloads, and the undo history of the drawing
                you leave is not kept.
              </span>
            </span>
            <div class="settings__binding">
              <label class="settings__toggle">
                <input
                  type="checkbox"
                  checked={settingsState.documentTabs}
                  onChange={(e) => setDocumentTabs(e.currentTarget.checked)}
                />
                <span>{settingsState.documentTabs ? 'On' : 'Off'}</span>
              </label>
            </div>
          </div>
          <div class="settings__row">
            <span class="settings__label">
              Most tabs at once
              <span class="settings__sublabel">
                Opening one past this closes whichever you looked at longest ago
                ({MIN_OPEN_TABS}–{MAX_OPEN_TABS}). Its work is saved first.
              </span>
            </span>
            <div class="settings__binding">
              <input
                class="settings__num"
                type="number"
                min={MIN_OPEN_TABS}
                max={MAX_OPEN_TABS}
                step="1"
                disabled={!settingsState.documentTabs}
                value={settingsState.maxOpenTabs}
                onChange={(e) => setMaxOpenTabs(Number(e.currentTarget.value))}
              />
              <button
                class="settings__reset"
                title={`Reset to default (${DEFAULT_MAX_OPEN_TABS})`}
                disabled={settingsState.maxOpenTabs === DEFAULT_MAX_OPEN_TABS}
                onClick={() => setMaxOpenTabs(DEFAULT_MAX_OPEN_TABS)}
                aria-label="Reset maximum open tabs"
              >
                <RotateCcw size={13} />
              </button>
            </div>
          </div>
        </section>

        <section class="settings__group">
          <h3 class="settings__group-title">Interface</h3>
          <div class="settings__row">
            <span class="settings__label">
              Interface size
              <span class="settings__sublabel">
                <Show
                  when={canScaleUi()}
                  fallback={<>In a browser tab, use the browser’s own zoom (its menu ▸ Zoom) — it scales happypaint the same way. This setting works in the desktop app.</>}
                >
                  Makes buttons, panels and text larger or smaller, for a big or
                  high-resolution screen. The canvas stays sharp at any size.
                </Show>
              </span>
            </span>
            <div class="settings__binding">
              <select
                class="settings__num"
                data-testid="settings-ui-scale"
                disabled={!canScaleUi()}
                value={String(settingsState.uiScale)}
                onChange={(e) => setUiScale(Number(e.currentTarget.value))}
              >
                <For each={UI_SCALES}>{(v) => <option value={String(v)}>{Math.round(v * 100)}%</option>}</For>
              </select>
            </div>
          </div>
          <div class="settings__row">
            <span class="settings__label">
              Tool dock follows the layer
              <span class="settings__sublabel">
                On a vector layer the tool dock shows the vector tools (shapes, the Pen,
                cutting and point editing) and hides the tools that only paint pixels;
                a paint layer brings them back. A tool that works on both kinds stays picked.
                Turn off to keep one dock for every layer.
              </span>
            </span>
            <div class="settings__binding">
              <label class="settings__toggle">
                <input
                  type="checkbox"
                  data-testid="settings-dock-follows-layer"
                  checked={dockFollowsLayer()}
                  onChange={(e) => setDockFollowsLayer(e.currentTarget.checked)}
                />
                <span>{dockFollowsLayer() ? 'On' : 'Off'}</span>
              </label>
            </div>
          </div>
          <div class="settings__row">
            <span class="settings__label">
              Vector toolbar tools
              <span class="settings__sublabel">
                Choose which tools the vector dock shows (also: click its VECTOR heading).
                {dockHiddenCount() ? ` ${dockHiddenCount()} hidden.` : ''}
              </span>
            </span>
            <div class="settings__binding">
              <button class="button" data-testid="settings-customise-dock" onClick={() => openCustomiseDock()}>
                Customise…
              </button>
            </div>
          </div>
        </section>

        <section class="settings__group">
          <h3 class="settings__group-title">Side sliders</h3>
          <div class="settings__row">
            <span class="settings__label">
              Size &amp; opacity sliders
              <span class="settings__sublabel">
                Procreate's sidebar beside the canvas: brush size, the eyedropper,
                opacity, undo and redo. Drag its grip to move it.
              </span>
            </span>
            <div class="settings__binding">
              <label class="settings__toggle">
                <input
                  type="checkbox"
                  checked={settingsState.sideSliders}
                  onChange={(e) => setSideSliders(e.currentTarget.checked)}
                />
                <span>{settingsState.sideSliders ? 'On' : 'Off'}</span>
              </label>
            </div>
          </div>
          <div class="settings__row">
            <span class="settings__label">
              Placement
              <span class="settings__sublabel">
                An edge (right suits left-handed painting), floating anywhere, or inside the
                tool panel. Pulling the grip away from an edge also floats it.
              </span>
            </span>
            <div class="settings__binding">
              <select
                class="settings__num"
                disabled={!settingsState.sideSliders}
                value={settingsState.sideSlidersMode}
                onChange={(e) => setSideSlidersMode(e.currentTarget.value as SideSlidersMode)}
              >
                <For each={SIDE_SLIDER_MODES}>{(m) => <option value={m.id}>{m.label}</option>}</For>
              </select>
            </div>
          </div>
        </section>

        <section class="settings__group">
          <h3 class="settings__group-title">Brush</h3>
          <div class="settings__row">
            <span class="settings__label">
              Max brush size
              <span class="settings__sublabel">slider ceiling, in document px (10–{BRUSH_SIZE_HARD_MAX})</span>
            </span>
            <div class="settings__binding">
              <input
                class="settings__num"
                type="number"
                min="10"
                max={BRUSH_SIZE_HARD_MAX}
                step="10"
                value={settingsState.maxBrushSize}
                onChange={(e) => setMaxBrushSize(Number(e.currentTarget.value))}
              />
              <button
                class="settings__reset"
                title="Reset to default (1000)"
                disabled={settingsState.maxBrushSize === 1000}
                onClick={() => setMaxBrushSize(1000)}
                aria-label="Reset max brush size"
              >
                <RotateCcw size={13} />
              </button>
            </div>
          </div>
          <div class="settings__row">
            <span class="settings__label">
              Brush size follows
              <span class="settings__sublabel">
                What happens when you zoom in. Canvas = the size is a fixed width in the
                drawing, so the mark looks thicker (Krita/Photoshop). Screen = the same
                on-screen thickness at any zoom (Procreate).
              </span>
            </span>
            <div class="settings__binding">
              <select
                class="settings__select"
                value={settingsState.brushSizeScaling}
                onChange={(e) =>
                  setBrushSizeScaling(e.currentTarget.value === 'screen' ? 'screen' : 'canvas')
                }
              >
                <option value="canvas">Relative to canvas</option>
                <option value="screen">Relative to screen</option>
              </select>
            </div>
          </div>
          <div class="settings__row">
            <span class="settings__label">
              Rejoin broken pen strokes
              <span class="settings__sublabel">
                For pens whose tip cuts out at light pressure, so one slow line comes
                out as dashes. Joins a stroke across a brief lift. Leave it off
                otherwise: it also joins marks you make close together on purpose,
                such as hatching or small details when zoomed in.
              </span>
            </span>
            <div class="settings__binding">
              <label class="settings__toggle">
                <input
                  type="checkbox"
                  checked={settingsState.penDipRecovery}
                  onChange={(e) => setPenDipRecovery(e.currentTarget.checked)}
                />
                Rejoin after a brief lift
              </label>
            </div>
          </div>
          <div class="settings__row">
            <span class="settings__label">
              QuickShape
              <span class="settings__sublabel">
                Draw and hold the pen still at the end of a stroke, and it snaps
                into a straight line, circle, ellipse, rectangle or polygon you can
                adjust. If your strokes turn into shapes when you only paused or
                drew slowly, give it a longer hold, or turn it off. On a laptop
                trackpad, lifting your finger to reposition it mid-drag counts as
                a hold: untick “Also with a mouse or trackpad” to keep QuickShape
                for the pen only.
              </span>
            </span>
            <div class="settings__binding settings__binding--stack">
              <label class="settings__toggle">
                <input
                  type="checkbox"
                  checked={settingsState.quickShape}
                  onChange={(e) => setQuickShape(e.currentTarget.checked)}
                />
                Snap to a shape when you hold
              </label>
              <label class="settings__toggle">
                <input
                  type="checkbox"
                  checked={settingsState.quickShapeMouse}
                  disabled={!settingsState.quickShape}
                  onChange={(e) => setQuickShapeMouse(e.currentTarget.checked)}
                />
                Also with a mouse or trackpad
              </label>
              <select
                class="settings__select"
                value={String(settingsState.quickShapeHoldMs)}
                disabled={!settingsState.quickShape}
                onChange={(e) => setQuickShapeHoldMs(Number(e.currentTarget.value))}
                aria-label="QuickShape hold time"
              >
                <For each={QUICKSHAPE_HOLD_CHOICES}>
                  {(ms) => <option value={String(ms)}>{`Hold ${(ms / 1000).toFixed(1)} s${ms === DEFAULT_QUICKSHAPE_HOLD_MS ? ' (default)' : ''}`}</option>}
                </For>
                <Show when={!QUICKSHAPE_HOLD_CHOICES.includes(settingsState.quickShapeHoldMs)}>
                  <option value={String(settingsState.quickShapeHoldMs)}>{`Hold ${(settingsState.quickShapeHoldMs / 1000).toFixed(2)} s`}</option>
                </Show>
              </select>
            </div>
          </div>
          <div class="settings__row">
            <span class="settings__label">
              Draw in the panel under the pen
              <span class="settings__sublabel">
                Manga pages: a stroke that starts inside another panel draws
                on that panel’s layer, the one you last drew on there, so you
                need not pick it in Layers first. Strokes in a gutter, or while
                a layer outside the panels is picked, stay on the picked layer.
              </span>
            </span>
            <div class="settings__binding">
              <label class="settings__toggle">
                <input
                  type="checkbox"
                  data-testid="panel-auto-target-toggle"
                  checked={settingsState.panelAutoTarget}
                  onChange={(e) => setPanelAutoTarget(e.currentTarget.checked)}
                />
                On
              </label>
            </div>
          </div>
          <PenPressureSetting />
          <div class="settings__row">
            <span class="settings__label">
              Drawing sounds
              <span class="settings__sublabel">
                The sound of the real tool while you draw: a pencil’s scratch,
                charcoal’s rasp, a nib on paper, a felt marker, the airbrush’s
                hiss. Louder and brighter as you draw faster or press harder.
                Other brushes stay silent.
              </span>
            </span>
            <div class="settings__binding">
              <label class="settings__toggle">
                <input
                  type="checkbox"
                  data-testid="drawing-sounds-toggle"
                  checked={drawingSoundPrefs().on}
                  onChange={(e) => setDrawingSoundsOn(e.currentTarget.checked)}
                />
                Play sounds
              </label>
            </div>
          </div>
          <Show when={drawingSoundPrefs().on}>
            <div class="settings__row">
              <span class="settings__label">
                Sound volume
                <span class="settings__sublabel">{Math.round(drawingSoundPrefs().volume * 100)}%</span>
              </span>
              <div class="settings__binding">
                <input
                  type="range"
                  min="0"
                  max="100"
                  aria-label="Drawing sound volume"
                  data-testid="drawing-sounds-volume"
                  value={Math.round(drawingSoundPrefs().volume * 100)}
                  onInput={(e) => setDrawingSoundsVolume(Number(e.currentTarget.value) / 100)}
                />
              </div>
            </div>
          </Show>
          <div class="settings__row">
            <span class="settings__label">
              Brush cursor
              <span class="settings__sublabel">
                What follows the pointer on the canvas. A crosshair marks the exact
                centre — useful with a big soft brush, where the ring alone doesn’t
                tell you where the mark lands.
              </span>
            </span>
            <div class="settings__binding">
              <select
                class="settings__select"
                value={settingsState.brushCursor}
                aria-label="Brush cursor style"
                onChange={(e) => setBrushCursor(e.currentTarget.value as BrushCursorStyle)}
              >
                <option value="ring">Ring (brush size)</option>
                <option value="crosshair">Crosshair</option>
                <option value="both">Ring + crosshair</option>
                <option value="dot">Dot</option>
              </select>
            </div>
          </div>
          <div class="settings__row">
            <span class="settings__label">
              Follow brush shape
              <span class="settings__sublabel">
                Traces the cursor from the tip the brush actually stamps — a leaf
                brush shows a leaf, not a circle (Photoshop's brush-tip cursor).
                Round and square tips are unaffected.
              </span>
            </span>
            <div class="settings__binding">
              <label class="settings__toggle">
                <input
                  type="checkbox"
                  checked={settingsState.cursorTipShape}
                  onChange={(e) => setCursorTipShape(e.currentTarget.checked)}
                />
                Trace the tip
              </label>
            </div>
          </div>
          <div class="settings__row">
            <span class="settings__label">
              Cursor in paint colour
              <span class="settings__sublabel">
                Draws the cursor in the colour you’re painting with instead of a
                neutral outline — easier to see on a busy canvas.
              </span>
            </span>
            <div class="settings__binding">
              <label class="settings__toggle">
                <input
                  type="checkbox"
                  checked={settingsState.cursorUseColor}
                  onChange={(e) => setCursorUseColor(e.currentTarget.checked)}
                />
                Use paint colour
              </label>
            </div>
          </div>
          <div class="settings__row">
            <span class="settings__label">
              Cursor thickness
              <span class="settings__sublabel">
                Outline width in pixels (1–4). A hairline can vanish against a
                textured canvas.
              </span>
            </span>
            <div class="settings__binding">
              <input
                class="settings__num"
                type="number"
                min="1"
                max="4"
                value={settingsState.cursorThickness}
                aria-label="Cursor thickness"
                onInput={(e) => setCursorThickness(Number(e.currentTarget.value))}
              />
            </div>
          </div>
        </section>

        <section class="settings__group">
          <h3 class="settings__group-title">History</h3>
          <div class="settings__row">
            <span class="settings__label">
              Undo steps
              <span class="settings__sublabel">
                How far back Undo and Redo can go ({MIN_HISTORY_STEPS}–{MAX_HISTORY_STEPS} steps).
                Each step holds the pixels it changed, so fewer steps free
                memory on a big canvas — and steps may still be dropped earlier once
                they add up to the engine’s memory budget. Lowering this discards the
                oldest steps immediately.
              </span>
              <span class="settings__sublabel settings__history-usage" aria-live="polite">
                Now holding {historyState.stats.steps} undo{' '}
                {historyState.stats.steps === 1 ? 'step' : 'steps'} ·{' '}
                {mb(historyState.stats.bytes)} of {mb(deviceHistoryBudget())} MB
              </span>
              <Show when={historyState.stats.memoryLimited}>
                <span class="settings__sublabel settings__history-warn">
                  Older steps were dropped to stay within memory, before reaching
                  your step limit. Big edits on a large canvas use the most.
                </span>
              </Show>
            </span>
            <div class="settings__binding">
              <input
                class="settings__num"
                type="number"
                min={MIN_HISTORY_STEPS}
                max={MAX_HISTORY_STEPS}
                step="10"
                value={settingsState.maxHistorySteps}
                aria-label="Maximum undo steps"
                onChange={(e) => setMaxHistorySteps(Number(e.currentTarget.value))}
              />
              <button
                class="settings__reset"
                title={`Reset to default (${DEFAULT_MAX_HISTORY_ENTRIES})`}
                disabled={settingsState.maxHistorySteps === DEFAULT_MAX_HISTORY_ENTRIES}
                onClick={() => setMaxHistorySteps(DEFAULT_MAX_HISTORY_ENTRIES)}
                aria-label="Reset undo steps"
              >
                <RotateCcw size={13} />
              </button>
            </div>
          </div>
        </section>

        <p class="settings__note">More settings coming soon.</p>

        <div class="dialog__actions">
          <button class="button" onClick={() => resetAllKeybindings()}>
            Reset all shortcuts
          </button>
          <button class="button button--primary" onClick={() => toggleSettings(false)}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

export default SettingsDialog;
