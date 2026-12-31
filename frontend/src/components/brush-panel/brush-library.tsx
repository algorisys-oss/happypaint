import type { Component } from 'solid-js';
import { createEffect, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import { pushEscape } from '../../utils/escape-stack';
import Download from 'lucide-solid/icons/download';
import Trash2 from 'lucide-solid/icons/trash-2';
import Stamp from 'lucide-solid/icons/stamp';
import Upload from 'lucide-solid/icons/upload';
import Ellipsis from 'lucide-solid/icons/ellipsis';
import { BRUSH_CATEGORIES, BRUSH_PRESETS } from '../../engine/brush/brush-presets';
import { tipMaskToBase64 } from '../../engine/brush/brush-tips';
import { imageToTipMask, TIP_SIZE } from '../../engine/brush/tip-mask';
import { applyBrush, brushState, effectiveBrush, setPreset } from '../../state/brush-store';
import ChevronDown from 'lucide-solid/icons/chevron-down';
import PanelRight from 'lucide-solid/icons/panel-right';
import { importBrushesFromFile, isBrushFile } from '../../state/brush-import';
import { encodeHappyBrush } from '../../storage/happybrush';
import type { BrushSettings } from '../../engine/brush/brush-presets';
import { floatDropClass, FloatCollapseButton, PinButton, floatCollapsedClass, onFloatTitleDblClick } from '../dock/float-collapse';
import { floatZ } from '../../state/float-stack';
import { applyPanelDrop, FLOAT_RESIZE, panelDropPreview, panelFloat, panelSizeStyle, placement, resizeFloatingPanel, setDockPreview, setPanelFloat, setPlacement, toggleDockCollapsed } from '../../state/dock-store';
import { FloatResizeHandles } from '../dock/float-resize-handles';
import { createFloatDrag } from '../../utils/float-drag';
import { addCapturedBrush, addCustomBrush, customBrushes, removeCustomBrush } from '../../state/custom-brushes';
import { captureBrushTip } from '../../state/document-store';
import { flashNotice, isCompact } from '../../state/ui-store';
import { switchPanel } from '../../state/panel-toggle';
import { revealPanel } from '../../state/reveal-color-panel';
import { toolState } from '../../state/tool-store';
import { BrushDragGhost, BrushGroupMenu, BrushGroupsSection, BrushTile, resolveBrush, SectionHead, sectionOpen, type GroupableBrush } from './brush-groups-section';
import { recentBrushIds } from '../../state/brush-library-prefs';
import { setBrushLibView, settingsState, type BrushLibView } from '../../state/settings-store';
import { brushLibCurrentStage, brushLibStage, setBrushLibCurrentStage } from './brush-lib-stage';

const BRUSH_LIB_VIEW_LABELS: [BrushLibView, string][] = [
  ['large', 'Large'],
  ['compact', 'Compact'],
  ['list', 'List'],
];

/**
 * Tiles follow the panel's own width (v0.258.4): watch the box the library
 * is laid out in (modal, floating window or dock section) and mark it with
 * the view and stage; CSS sizes the tiles from those (global.css
 * `[data-lib-stage]`).
 */
function watchLibraryWidth(pin: HTMLElement): () => void {
  const box = pin.parentElement;
  if (!box) return () => {};
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const apply = () => {
    const view = settingsState.brushLibView;
    const stage = brushLibStage(box.clientWidth, view, coarse);
    box.dataset.libView = view;
    box.dataset.libStage = stage;
    setBrushLibCurrentStage(stage);
  };
  apply();
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(apply) : null;
  ro?.observe(box);
  return () => {
    ro?.disconnect();
    delete box.dataset.libView;
    delete box.dataset.libStage;
  };
}
import { fallbackNote, saveRendered } from '../../storage/save-file';

/**
 * BrushLibrary — modal listing built-in presets and the user's saved brushes,
 * plus "save current brush" and "Capture brush" (turn what you drew into a
 * custom stamp tip, Photoshop/Krita style).
 *
 * **Tool-scoped (v0.152.0.)** With the eraser active the list opens on the
 * Eraser category alone, and the title says so — Rebelle's model, which an
 * artist called out as "only one panel that changes, very easy to understand":
 * you never scroll past 90 painting brushes hunting for an eraser.
 *
 * We stop short of Rebelle's *hard* filter, though. Their erasers are a
 * separate species; since v0.151.0 any of our brushes works as an eraser and
 * keeps its own slot, which is a capability artists asked for by name. So the
 * scope is a default, not a cage — one tap on "All brushes" shows everything.
 */

const [open, setOpen] = createSignal(false);

/** The library is a free-floating window (not the centred modal, not docked). */
const libFloating = (): boolean => placement('library').kind === 'float' && !isCompact();

/**
 * Open the library — beside the brush panel when that panel is docked, rather
 * than as a centred modal on top of it.
 *
 * Picking a brush and tuning it is one task, and a modal that covers the
 * parameters makes it two ("keep the brush panel and the brush dynamics panel
 * together, or snap-able" — artist report). Docking them into the same zone
 * tab-stacks them, which is the behaviour that was already possible but that
 * nobody found. Only moves a library still sitting at its `home` default, so a
 * placement the user chose deliberately is never overridden.
 */

export const openBrushLibrary = () => {
  const brush = placement('brush');
  if (placement('library').kind === 'home' && !isCompact()) {
    if (brush.kind === 'dock') {
      setPlacement('library', { kind: 'dock', side: brush.side });
    } else if (brush.kind === 'float') {
      // Snap alongside the floating brush panel (.brush-panel is a fixed 288px
      // wide), clamped so it can't open off-screen on a narrow window.
      const x = Math.max(8, Math.min(window.innerWidth - 300, brush.x + 288 + 8));
      setPlacement('library', { kind: 'float', x, y: brush.y });
    }
  }
  setOpen(true);
};

/** Category the active tool scopes the library to (null = no scoping). */
const SCOPE_FOR_TOOL: Record<string, string | undefined> = { eraser: 'Eraser' };

/** Render a 128² coverage mask as a preview (dark = opaque ink on white). */
function maskPreviewUrl(data: Uint8Array, size: number): string {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = 255 - data[i]; // coverage → ink
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v;
    img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

// ── Dockable chrome (module scope: the library renders as a modal, a floating
// window, or inside a dock zone — all share this) ───────────────────────────
export const brushLibraryOpen = open;
export const closeBrushLibrary = (): void => {
  setOpen(false);
};
/** Show the library wherever it sits (its tab, unfolded, in front). */
export const revealBrushLibrary = (): void => revealPanel('library', openBrushLibrary);
/** The Brushes button: into view, or closed when it is all in view. */
export const toggleBrushLibrary = (): void =>
  switchPanel('library', { isOpen: open, set: (o) => (o ? openBrushLibrary() : closeBrushLibrary()) });
let libEl: HTMLDivElement | undefined;
// Exported for DockZone: the docked library must register its element too, or
// tearing it off a dock measures the modal/float element that is no longer on
// the page (the pin-at-current-rect in createFloatDrag reads a detached node).
export const setLibEl = (el: HTMLDivElement): void => {
  libEl = el;
};
export const libDrag = createFloatDrag(
  () => libEl,
  (pos) => setPanelFloat('library', pos),
  {
    onMove: (e) => setDockPreview(panelDropPreview(e, libEl)),
    onDrop: (e) => {
      setDockPreview(null);
      applyPanelDrop('library', e, libEl);
    },
  },
);
/** Save `settings` as a `.happybrush` file (the open format), asking where. */
const exportHappyBrush = async (name: string, settings: BrushSettings): Promise<void> => {
  try {
    const filename = `${name.replace(/[^\w\- ]+/g, '').trim() || 'brush'}.happybrush`;
    const out = await saveRendered(
      filename,
      { description: 'HappyPaint brush', mime: 'application/octet-stream', ext: '.happybrush' },
      () => encodeHappyBrush(name, settings),
    );
    const note = fallbackNote(out);
    if (note) flashNotice(note, 6000);
  } catch {
    flashNotice('Could not export that brush');
  }
};

/** Picking a brush dismisses the modal, but a docked/floating library stays
 *  open — it's a persistent picker (Krita-style). Compact always renders the
 *  modal, so it always dismisses there. */
const closeAfterPick = (): void => {
  if (placement('library').kind === 'home' || isCompact()) setOpen(false);
};

/** The library's content — rendered by the modal, the floating window, and
 *  dock zones alike. Internal state (search, capture flow) is per-host. */
export const BrushLibraryBody: Component = () => {
  const [name, setName] = createSignal('');
  const [query, setQuery] = createSignal('');
  // Docked (Pro's right dock, or anyone's), the management row folds behind a
  // ⋯ button: it took ~200px before the first brush (pro-workspace spec,
  // phase 3). The modal and the floating window keep it open, as before.
  const docked = () => placement('library').kind === 'dock' && !isCompact();
  // Save · Export · Capture · Import sit behind the … button when docked, and
  // in a window narrowed to previews only, where they would fill it (v0.258.4).
  const tucked = () => docked() || brushLibCurrentStage() === 'icons';
  const [manageOpen, setManageOpen] = createSignal(false);

  // Land on the search box when the library opens so you can just start typing
  // to filter. Skip on compact/tablet so we don't pop the on-screen keyboard.
  let searchEl: HTMLInputElement | undefined;
  onMount(() => {
    if (!isCompact()) searchEl?.focus();
  });

  const save = () => {
    const b = addCustomBrush(name() || 'My brush', effectiveBrush());
    applyBrush(b); // keep editing the brush you just saved
    setName('');
  };

  // ── Custom stamp tip: from the canvas ("Capture") or an image file ("Import") ──
  const [captured, setCaptured] = createSignal<{ base64: string; url: string } | null>(null);
  const [invert, setInvert] = createSignal(false);
  // When set, the pending tip came from this image (so Invert re-processes it,
  // not the canvas).
  const [imported, setImported] = createSignal<ImageBitmap | null>(null);
  let fileInput: HTMLInputElement | undefined;

  const setMaskFromData = (data: Uint8Array | null, emptyMsg: string): void => {
    if (!data) {
      flashNotice(emptyMsg);
      return;
    }
    setCaptured({ base64: tipMaskToBase64(data), url: maskPreviewUrl(data, TIP_SIZE) });
  };

  const doCapture = (inv: boolean) => {
    setImported(null);
    setInvert(inv);
    const tip = captureBrushTip(inv);
    setMaskFromData(tip?.data ?? null, 'Nothing to capture — draw something first');
  };

  const applyImport = (inv: boolean) => {
    const bmp = imported();
    if (!bmp) return;
    setInvert(inv);
    setMaskFromData(imageToTipMask(bmp, bmp.width, bmp.height, inv), 'Could not read that image');
  };

  const onPickFile = async (e: Event & { currentTarget: HTMLInputElement }) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = ''; // allow re-picking the same file
    if (!file) return;
    // Brush files (.abr / .brush / .brushset) batch-import whole packs into
    // "My brushes"; plain images go through the single-tip preview flow.
    if (isBrushFile(file.name)) {
      try {
        const { brushes, grains, persisted } = await importBrushesFromFile(file);
        const grainNote = grains ? ` + ${grains} grain${grains === 1 ? '' : 's'}` : '';
        const persistNote = persisted ? '' : ' — could not be saved (storage unavailable), this session only';
        flashNotice(
          brushes
            ? `Imported ${brushes} brush${brushes === 1 ? '' : 'es'}${grainNote}${persistNote}`
            : 'No brushes found in that file',
          persisted ? undefined : 5000,
        );
      } catch {
        flashNotice('Could not read that brush file');
      }
      return;
    }
    try {
      setImported(await createImageBitmap(file));
      applyImport(invert());
    } catch {
      flashNotice('Could not read that image');
    }
  };

  // Invert toggle re-processes whichever source the pending tip came from.
  const reinvert = (inv: boolean) => (imported() ? applyImport(inv) : doCapture(inv));

  const saveCaptured = () => {
    const cap = captured();
    if (!cap) return;
    // A captured/imported stamp reads best with a little spacing between dabs.
    const settings = { ...effectiveBrush(), spacing: Math.max(effectiveBrush().spacing, 0.1) };
    const b = addCapturedBrush(name() || (imported() ? 'Imported brush' : 'Captured brush'), settings, cap.base64);
    applyBrush(b);
    setCaptured(null);
    setImported(null);
    setInvert(false);
    setName('');
  };

  const cancelCapture = () => {
    setCaptured(null);
    setImported(null);
    setInvert(false);
  };

  const matches = (n: string, cat?: string) => {
    const q = query().trim().toLowerCase();
    if (!q) return true;
    return n.toLowerCase().includes(q) || (cat ?? '').toLowerCase().includes(q);
  };
  const presetsFor = (cat: string) =>
    BRUSH_PRESETS.filter((p) => p.category === cat && matches(p.name, p.category));
  const customMatches = () => customBrushes().filter((b) => matches(b.name));
  const anyResults = () =>
    BRUSH_CATEGORIES.some((c) => presetsFor(c).length > 0) || customMatches().length > 0;

  // ── Tool scoping ──
  const scope = () => SCOPE_FOR_TOOL[toolState.tool] ?? null;
  const [showAll, setShowAll] = createSignal(false);
  // Leaving and re-entering a scoped tool should land on its own brushes again,
  // so the escape hatch never becomes a sticky setting you forgot you flipped.
  createEffect(() => {
    toolState.tool;
    setShowAll(false);
  });
  /** Searching means you want the whole library — a query beats the scope. */
  const scoped = () => scope() !== null && !showAll() && query().trim() === '';
  const categories = () => {
    const s = scope();
    if (scoped()) return [s as string];
    if (!s) return BRUSH_CATEGORIES;
    // Unscoped but on a scoped tool: keep its category at the top.
    return [s, ...BRUSH_CATEGORIES.filter((c) => c !== s)];
  };
  const title = () => (scope() && scoped() ? `${scope()} brushes` : 'Brushes');
  const searching = () => query().trim() !== '';
  const recentTiles = () =>
    recentBrushIds(toolState.tool)
      .map(resolveBrush)
      .filter((b): b is GroupableBrush => !!b);

  return (
    <>
            {/* Title bar + search stay pinned while the list scrolls — the title
                is the only drag handle, and it scrolled out of reach (artist
                feedback round 32). Sticky to whichever box scrolls: the modal,
                the floating window's inner scroller, or the dock section. */}
            <div
              class="brush-lib__pin"
              ref={(el) => {
                // Re-measure when the view changes, not only on resize.
                let stop = () => {};
                createEffect(() => {
                  void settingsState.brushLibView;
                  stop();
                  stop = watchLibraryWidth(el);
                });
                onCleanup(() => stop());
              }}
            >
            <header
              class="brush-lib__header brush-lib__header--drag panel-title"
              onPointerDown={(e) => {
                if (!isCompact()) libDrag.down(e); // compact keeps the modal
              }}
              onDblClick={onFloatTitleDblClick('library', libFloating)}
            >
              <span class="panel-title__name">{title()}</span>
              <PinButton id="library" class="brush-lib__close" />
              <Show when={libFloating()}>
                <FloatCollapseButton id="library" class="brush-lib__close" />
              </Show>
              <Show when={placement('library').kind === 'dock' && !isCompact()}>
                <button
                  class="brush-lib__close panel-title__collapse"
                  data-tip="Collapse to title (accordion)"
                  aria-label="Collapse brushes section"
                  onClick={() => toggleDockCollapsed('library')}
                >
                  <ChevronDown size={14} />
                </button>
              </Show>
              <Show when={placement('library').kind !== 'home' && !isCompact()}>
                <button
                  class="brush-lib__close"
                  aria-label="Restore brush library modal"
                  data-tip="Back to the centred window"
                  onClick={() => setPlacement('library', { kind: 'home' })}
                >
                  <PanelRight size={14} />
                </button>
              </Show>
              <button class="brush-lib__close panel-title__close" aria-label="Close" onClick={() => setOpen(false)}>
                ✕
              </button>
            </header>

            <div class="brush-lib__search">
              <input
                ref={searchEl}
                class="brush-lib__search-input"
                type="search"
                placeholder="Search brushes…"
                value={query()}
                onInput={(e) => setQuery(e.currentTarget.value)}
                // The box is focused on open, and the global Escape stack skips
                // text fields — so Escape here clears the search, then closes.
                onKeyDown={(e) => {
                  if (e.key !== 'Escape') return;
                  e.preventDefault();
                  e.stopPropagation();
                  if (query()) setQuery('');
                  else closeBrushLibrary();
                }}
              />
              <Show when={tucked()}>
                <button
                  class="button button--icon brush-lib__manage"
                  classList={{ 'is-active': manageOpen() }}
                  aria-pressed={manageOpen()}
                  aria-label="Save, export, capture or import brushes"
                  data-tip="Save · Export · Capture · Import"
                  data-testid="brush-lib-manage"
                  onClick={() => setManageOpen((v) => !v)}
                >
                  <Ellipsis size={15} />
                </button>
              </Show>
            </div>
            </div>

            <Show when={scope()}>
              <div class="brush-lib__scope" role="group" aria-label="Brush list scope">
                {/* Broad to narrow: All brushes, then the tool's own. The
                    tool's list is still what opens selected. */}
                <button
                  class="brush-lib__scope-btn"
                  classList={{ 'is-active': !scoped() }}
                  aria-pressed={!scoped()}
                  onClick={() => setShowAll(true)}
                >
                  All brushes
                </button>
                <button
                  class="brush-lib__scope-btn"
                  classList={{ 'is-active': scoped() }}
                  aria-pressed={scoped()}
                  onClick={() => setShowAll(false)}
                >
                  {scope()}s
                </button>
                <span class="brush-lib__scope-hint">
                  Any brush works as an eraser — it stays on the eraser tool.
                </span>
              </div>
            </Show>

            {/* Save / Export / Capture / Import sit at the top of the list,
                not under every brush: reaching them meant scrolling the whole
                library (artist feedback round 34). */}
            <Show
              when={captured()}
              fallback={
                <Show when={!tucked() || manageOpen()}>
                <div class="brush-lib__view" role="radiogroup" aria-label="Brush tile size">
                  <span class="brush-lib__view-label">View</span>
                  <For each={BRUSH_LIB_VIEW_LABELS}>
                    {([v, label]) => (
                      <button
                        class="brush-lib__view-btn"
                        classList={{ 'is-active': settingsState.brushLibView === v }}
                        role="radio"
                        aria-checked={settingsState.brushLibView === v}
                        data-testid={`brush-lib-view-${v}`}
                        onClick={() => setBrushLibView(v)}
                      >
                        {label}
                      </button>
                    )}
                  </For>
                </div>
                <div class="brush-lib__save" data-testid="brush-lib-save">
                  <input
                    class="brush-lib__name"
                    placeholder="New brush name…"
                    value={name()}
                    onInput={(e) => setName(e.currentTarget.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') save();
                    }}
                  />
                  <button
                    class="button"
                    data-tip="Download the current brush as a .happybrush file (open format — share it anywhere)"
                    onClick={() => void exportHappyBrush(name() || 'My brush', effectiveBrush())}
                  >
                    <Download size={15} /> Export
                  </button>
                  <button class="button" onClick={() => save()}>
                    Save current
                  </button>
                  <button
                    class="button"
                    data-tip="Turn what you drew (active layer / selection) into a brush stamp"
                    onClick={() => doCapture(invert())}
                  >
                    <Stamp size={15} /> Capture brush
                  </button>
                  <button
                    class="button"
                    data-tip="Import brushes from a file — PNG/JPEG image, Photoshop .abr, Procreate .brush/.brushset, .happybrush"
                    onClick={() => fileInput?.click()}
                  >
                    <Upload size={15} /> Import
                  </button>
                  <input
                    ref={fileInput}
                    type="file"
                    accept="image/*,.abr,.brush,.brushset,.happybrush"
                    style={{ display: 'none' }}
                    onChange={(e) => void onPickFile(e)}
                  />
                </div>
                </Show>
              }
            >
              {(cap) => (
                <div class="brush-lib__capture">
                  <img class="brush-lib__capture-preview" src={cap().url} alt="Brush tip preview" />
                  <div class="brush-lib__capture-fields">
                    <input
                      class="brush-lib__name"
                      placeholder={imported() ? 'Imported brush name…' : 'Captured brush name…'}
                      value={name()}
                      onInput={(e) => setName(e.currentTarget.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') saveCaptured();
                      }}
                    />
                    <label class="brush-lib__capture-invert">
                      <input
                        type="checkbox"
                        checked={invert()}
                        onChange={(e) => reinvert(e.currentTarget.checked)}
                      />
                      Invert
                    </label>
                  </div>
                  <div class="brush-lib__capture-actions">
                    <button class="button button--primary" onClick={() => saveCaptured()}>
                      Save brush
                    </button>
                    <button class="button" onClick={() => cancelCapture()}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </Show>

            {/* Recently picked brushes, per tool (round 34). */}
            <Show when={!searching() && recentTiles().length > 0}>
              <SectionHead key="recent" label="Recent" />
              <Show when={sectionOpen('recent', false)}>
                <div class="brush-lib__grid">
                  <For each={recentTiles()}>
                    {(b) => (
                      <BrushTile
                        id={b.id}
                        name={b.name}
                        settings={b.settings}
                        onPick={() => {
                          b.pick();
                          closeAfterPick();
                        }}
                      />
                    )}
                  </For>
                </div>
              </Show>
            </Show>

            {/* The user's own groups lead: they are the quick-access shelf
                (artist feedback round 15). Hidden under a tool scope like the
                saved brushes, for the same reason — "All brushes" shows them. */}
            <Show when={!scoped()}>
              <BrushGroupsSection
                matches={(n) => matches(n)}
                searching={searching()}
                onPicked={closeAfterPick}
              />
            </Show>

            <For each={categories()}>
              {(cat) => {
                const presets = () => presetsFor(cat);
                return (
                  <Show when={presets().length > 0}>
                    <SectionHead key={`cat:${cat}`} label={cat} />
                    <Show when={sectionOpen(`cat:${cat}`, searching())}>
                    <div class="brush-lib__grid">
                      <For each={presets()}>
                        {(p) => (
                          <BrushTile
                            id={p.id}
                            name={p.name}
                            settings={p}
                            onPick={() => {
                              setPreset(p.id);
                              closeAfterPick();
                            }}
                          />
                        )}
                      </For>
                    </div>
                    </Show>
                  </Show>
                );
              }}
            </For>

            <Show when={!anyResults()}>
              <div class="brush-lib__empty">No brushes match “{query()}”.</div>
            </Show>

            {/* Saved brushes carry no category, so they'd read as erasers if
                shown under an Eraser-scoped list — "All brushes" reveals them. */}
            <Show when={customMatches().length > 0 && !scoped()}>
              <SectionHead key="mine" label="My brushes" />
              <Show when={sectionOpen('mine', searching())}>
              <div class="brush-lib__grid">
                <For each={customMatches()}>
                  {(b) => (
                    <div class="brush-lib__custom" classList={{ 'is-active': brushState.presetId === b.id }}>
                      <BrushTile
                        id={b.id}
                        name={b.name}
                        settings={b}
                        custom
                        onPick={() => {
                          applyBrush(b);
                          closeAfterPick();
                        }}
                      />
                      <button
                        class="brush-lib__del brush-lib__export"
                        aria-label={`Export ${b.name}`}
                        data-tip="Export as .happybrush (open format)"
                        onClick={() => {
                          const { id: _i, name: _n, tip: _t, ...settings } = b;
                          void exportHappyBrush(b.name, settings);
                        }}
                      >
                        <Download size={14} />
                      </button>
                      <button
                        class="brush-lib__del"
                        aria-label={`Delete ${b.name}`}
                        data-tip="Delete brush"
                        onClick={() => removeCustomBrush(b.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  )}
                </For>
              </div>
              </Show>
            </Show>

            <BrushGroupMenu />
            <BrushDragGhost />
    </>
  );
};

/**
 * Host for the modal (home) and floating placements; a docked library is
 * rendered by its DockZone instead. Esc closes except when docked (a docked
 * panel isn't an overlay).
 */
const BrushLibrary: Component = () => {
  // Compact has no dock zones — every placement falls back to the centred
  // modal so the library never becomes unreachable on a rotated tablet.
  const effectiveKind = () => (isCompact() ? 'home' : placement('library').kind);
  createEffect(() => {
    if (open() && effectiveKind() !== 'dock' && effectiveKind() !== 'group') {
      onCleanup(pushEscape(() => setOpen(false)));
    }
  });
  return (
    <Portal>
      <Show when={open() && effectiveKind() !== 'dock' && effectiveKind() !== 'group'}>
        <Show
          when={effectiveKind() === 'float'}
          fallback={
            <div class="brush-lib__backdrop" onClick={() => setOpen(false)}>
              <div class="brush-lib" ref={setLibEl} onClick={(e) => e.stopPropagation()}>
                <BrushLibraryBody />
              </div>
            </div>
          }
        >
          <div
            class="brush-lib brush-lib--float"
            data-float-panel="library"
            classList={{ ...floatCollapsedClass('library', true), ...floatDropClass('library') }}
            ref={setLibEl}
            style={{ left: `${panelFloat('library')!.x}px`, top: `${panelFloat('library')!.y}px`, ...panelSizeStyle('library'), 'z-index': floatZ('library') }}
          >
            <div class="brush-lib__scroll">
              <BrushLibraryBody />
            </div>
            <FloatResizeHandles
              getEl={() => libEl}
              min={FLOAT_RESIZE.library.min}
              onResize={(r) => resizeFloatingPanel('library', r)}
            />
          </div>
        </Show>
      </Show>
    </Portal>
  );
};

export default BrushLibrary;
