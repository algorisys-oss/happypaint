import { createGl, releaseGl } from '../../engine/renderer/gl-contexts';
import type { Component } from 'solid-js';
import { createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import type { ColorDepth, ColorSpace } from '../../engine/renderer/gl-utils';
import { sizeAdvice } from '../../engine/memory-budget';
import { deviceLayerLimitFor, deviceMemoryBudget } from '../../utils/device-memory';
import { DEFAULT_COLOR_DEPTH, DEFAULT_COLOR_SPACE } from '../../engine/renderer/gl-utils';
import { DEFAULT_DPI } from '../../storage/document-db';
import { pushEscape } from '../../utils/escape-stack';
import RectangleHorizontal from 'lucide-solid/icons/rectangle-horizontal';
import RectangleVertical from 'lucide-solid/icons/rectangle-vertical';

/**
 * NewDocumentDialog — name + canvas size + print resolution (presets or custom).
 * Width/Height can be entered in px, inches, mm or cm; physical units convert to
 * pixels through the DPI. Sizes are clamped to safe WebGL texture limits. DPI is
 * print metadata — it sets the physical size, not extra pixels.
 *
 * Color mode is shown read-only ("RGB · sRGB", v0.150.1): documents are always
 * RGB and there is nothing to choose, but print users were left guessing — the
 * hint points them at the soft-proof and CMYK TIFF export instead.
 */

import { PAPER_PRESETS, type PaperPreset } from '../../utils/paper-presets';
import PaperPicker from '../paper-picker/paper-picker';
import { CURRENT_WET_MODEL } from '../../engine/wet/wet-model';
import { CURRENT_PIGMENT_MODEL } from '../../engine/color/pigment-model';
import { CURRENT_ADD_MODEL } from '../../engine/color/add-model';
import type { SizePreset } from './saved-presets';
import { addRecentSize, addSavedPreset, removeSavedPreset, renameSavedPreset, savedPresetId } from './saved-presets';

export interface NewDocumentSpec {
  name: string;
  width: number;
  height: number;
  dpi: number;
  depth: ColorDepth;
  colorSpace: ColorSpace;
  /** Wet-sim paper (v0.135.1); undefined = smooth. */
  paper?: { grainId: string; scale?: number; strength: number };
  /** Live-watercolour physics for the new drawing (v0.199.0). */
  wetModel?: number;
  /** Pigment-mixing model (v0.257.0): 2 = spectral; absent = the original. */
  pigmentModel?: number;
  /** How Add sums in a float drawing (v0.272.5): 2 = as in 8-bit; absent = linear light. */
  addModel?: number;
  /** Background layer fill: a hex colour, or 'transparent' for none.
   *  Undefined = white (the classic default). */
  background?: string;
}


const DEPTHS: { value: ColorDepth; label: string; hint: string }[] = [
  { value: '8-bit', label: '8-bit', hint: 'Standard, smallest memory' },
  // Float drawings save their exact values, beyond white included (v0.207.0,
  // review F07) — at a storage cost the hints state.
  { value: '16-bit-float', label: '16-bit float', hint: 'Smoother gradients and colours brighter than white — recommended. Saves ~2× the size of 8-bit' },
  { value: '32-bit-float', label: '32-bit float', hint: 'Most precise, ~2× the memory of 16-bit. Saves ~5× the size of 8-bit' },
];

const COLOR_SPACES: { value: ColorSpace; label: string; hint: string }[] = [
  { value: 'srgb', label: 'sRGB', hint: 'Standard web/display gamut' },
  { value: 'display-p3', label: 'Display-P3', hint: 'Wide gamut (P3 screens)' },
];

/**
 * The Color-space selector is hidden for now. Phase A wired the Display-P3
 * *display* path (canvas tag + present re-encode + persistence), but until A.2
 * lands the *capture* side — a P3 colour picker and P3 image-import
 * preservation — a P3 document looks identical to sRGB (all content is in-gamut
 * sRGB), so offering the choice would be a visible no-op. The engine/persistence
 * support stays in place; flip this to `true` (with A.2) to re-expose it.
 */
const COLOR_SPACE_UI = false;

/** True when the browser can tag a WebGL canvas Display-P3 (else only sRGB). */
/** Asked only when the colour-space UI is on, and the probe context is
 *  released at once. Until v0.252.7 this ran when the module loaded and kept
 *  its context for the life of the page — one of the slots WebKit caps. */
let p3Cached: boolean | undefined;
const p3Supported = (): boolean => {
  if (p3Cached !== undefined) return p3Cached;
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = createGl(document.createElement('canvas'), 'probe');
    const g = gl as unknown as { drawingBufferColorSpace?: string } | null;
    if (!g || !('drawingBufferColorSpace' in g)) return (p3Cached = false);
    g.drawingBufferColorSpace = 'display-p3';
    return (p3Cached = g.drawingBufferColorSpace === 'display-p3');
  } catch {
    return (p3Cached = false);
  } finally {
    releaseGl(gl);
  }
};

type Unit = 'px' | 'in' | 'mm' | 'cm';
const UNITS: { value: Unit; label: string }[] = [
  { value: 'px', label: 'px' },
  { value: 'in', label: 'inch' },
  { value: 'cm', label: 'cm' },
  { value: 'mm', label: 'mm' },
];

const MIN_SIZE = 64;
/**
 * Largest side a new canvas may have: the GPU's texture limit, capped at the
 * 16384 Document Properties allows. This was a flat 4096 until round 22 — a
 * 60 × 30 cm print at 300 DPI (7087 × 3543) silently came out 4096 wide, though
 * Document Properties would then resize the same drawing to 7087 without
 * complaint. The engine clamps to MAX_TEXTURE_SIZE anyway (resizeCanvas); this
 * just stops the dialog being stricter than the engine.
 */
const MAX_SIZE = (() => {
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = createGl(document.createElement('canvas'), 'probe');
    if (!gl) return 4096;
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    return Math.max(MIN_SIZE, Math.min(16384, max || 4096));
  } catch {
    return 4096;
  } finally {
    releaseGl(gl); // don't hold a context slot
  }
})();
const MIN_DPI = 1;
const MAX_DPI = 1200;

/** Pixels per one of `unit` at `dpi` (1 in = 2.54 cm = 25.4 mm). */
const pxPerUnit = (unit: Unit, dpi: number): number =>
  unit === 'px' ? 1 : unit === 'in' ? dpi : unit === 'cm' ? dpi / 2.54 : dpi / 25.4;
const toPx = (value: number, unit: Unit, dpi: number) => value * pxPerUnit(unit, dpi);
const fromPx = (px: number, unit: Unit, dpi: number) => px / pxPerUnit(unit, dpi);
/** px values are integers; physical values keep 2 decimals. */
const roundUnit = (v: number, unit: Unit) => (unit === 'px' ? Math.round(v) : Math.round(v * 100) / 100);

const clampSize = (v: number) =>
  Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.round(v) || MIN_SIZE));
const clampDpi = (v: number) =>
  Math.min(MAX_DPI, Math.max(MIN_DPI, Math.round(v) || DEFAULT_DPI));

/**
 * Size presets, grouped by intent (v0.154.0). One flat list mixing screen and
 * print sizes made a print user hunt; Rebelle splits them into Print / Screen
 * tabs and shows the DPI on every entry, which is the information you actually
 * choose on. Screen presets carry the web-standard 72; print presets carry the
 * DPI that makes the paper size fit inside MAX_SIZE — a 300 DPI A3 would be
 * 4961 px, past the safe WebGL texture limit, so the bigger sheets are offered
 * at 200 (still a real print resolution, and what Rebelle itself defaults to).
 */
type PresetTab = 'recent' | 'print' | 'screen' | 'saved';


const PRINT_PRESETS: SizePreset[] = [
  { id: 'a4-300', name: 'A4', width: 2480, height: 3508, dpi: 300 },
  { id: 'a5-300', name: 'A5', width: 1748, height: 2480, dpi: 300 },
  { id: 'a3-200', name: 'A3', width: 2339, height: 3307, dpi: 200 },
  { id: 'letter-300', name: 'Letter', width: 2550, height: 3300, dpi: 300 },
  { id: 'legal-200', name: 'Legal', width: 1700, height: 2800, dpi: 200 },
  { id: 'tabloid-200', name: 'Tabloid', width: 2200, height: 3400, dpi: 200 },
  { id: 'photo-5x7', name: '5 × 7 in', width: 1500, height: 2100, dpi: 300 },
  { id: 'photo-8x10', name: '8 × 10 in', width: 2400, height: 3000, dpi: 300 },
];

const SCREEN_PRESETS: SizePreset[] = [
  { id: 'screen', name: 'Screen', width: 1600, height: 1200, dpi: 72 },
  { id: 'hd', name: 'HD', width: 1920, height: 1080, dpi: 72 },
  { id: 'uhd', name: '4K UHD', width: 3840, height: 2160, dpi: 72 },
  { id: 'square', name: 'Square', width: 2048, height: 2048, dpi: 72 },
  { id: 'social', name: 'Social square', width: 1080, height: 1080, dpi: 72 },
  { id: 'phone', name: 'Phone', width: 1170, height: 2532, dpi: 72 },
];

// ── Saved presets and recent sizes (localStorage) ──
const SAVED_KEY = 'happypaint:size-presets';
/** Sizes drawings were created at, newest first (round 44). */
const RECENT_KEY = 'happypaint:recent-sizes';

function loadSaved(key = SAVED_KEY): SizePreset[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.filter(
      (p): p is SizePreset =>
        !!p && typeof p.id === 'string' && typeof p.name === 'string' &&
        Number.isFinite(p.width) && Number.isFinite(p.height) && Number.isFinite(p.dpi),
    );
  } catch {
    return [];
  }
}

function persistSaved(list: SizePreset[], key = SAVED_KEY): void {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* private mode / quota — the preset just doesn't outlive the session */
  }
}

/** Physical size for pixel dims at `dpi`, in `unit`, to 2dp. */
const physical = (px: number, dpi: number, unit: 'in' | 'cm'): number => {
  if (!(dpi > 0)) return 0;
  const inches = px / dpi;
  return Math.round((unit === 'in' ? inches : inches * 2.54) * 100) / 100;
};

const NewDocumentDialog: Component<{
  onCreate(spec: NewDocumentSpec): void | Promise<void>;
  onClose(): void;
}> = (props) => {
  const [name, setName] = createSignal('Untitled');
  const [unit, setUnit] = createSignal<Unit>('px');
  // width/height are stored in the *current* unit; px is derived via the DPI.
  // The last size you made starts selected, under Recent (round 44), as
  // Photoshop's New Document opens on its Recent tab.
  const [recent, setRecent] = createSignal<SizePreset[]>(loadSaved(RECENT_KEY));
  const start = recent()[0] ?? SCREEN_PRESETS[0];
  const [width, setWidth] = createSignal<number>(start.width);
  const [height, setHeight] = createSignal<number>(start.height);
  const [dpi, setDpi] = createSignal(start.dpi);
  const [tab, setTab] = createSignal<PresetTab>(recent().length ? 'recent' : 'screen');
  const [saved, setSaved] = createSignal<SizePreset[]>(loadSaved());
  const [depth, setDepth] = createSignal<ColorDepth>(DEFAULT_COLOR_DEPTH);
  const [paper, setPaper] = createSignal('smooth');
  const [colorSpace, setColorSpace] = createSignal<ColorSpace>(DEFAULT_COLOR_SPACE);
  const [bgColor, setBgColor] = createSignal('#ffffff');
  const [bgTransparent, setBgTransparent] = createSignal(false);
  // The Background follows the paper's sheet colour until the artist picks a
  // colour of their own (v0.197.0).
  const [bgFromPaper, setBgFromPaper] = createSignal(true);
  const pickPaper = (p: PaperPreset) => {
    setPaper(p.id);
    if (bgFromPaper()) setBgColor(p.tint ?? '#ffffff');
  };
  let nameInput: HTMLInputElement | undefined;
  onMount(() => {
    onCleanup(pushEscape(() => props.onClose()));
    // Focus (and select) the name so you can type a title and hit Enter without
    // ever touching the mouse — and so Enter has a target inside the dialog.
    nameInput?.focus();
    nameInput?.select();
  });

  const widthPx = () => clampSize(toPx(width(), unit(), clampDpi(dpi())));
  const heightPx = () => clampSize(toPx(height(), unit(), clampDpi(dpi())));
  /** The typed size is past MAX_SIZE and will be cut down — say so rather than
   *  quietly create a smaller canvas than was asked for. */
  const overMax = () => {
    const d = clampDpi(dpi());
    return Math.round(toPx(width(), unit(), d)) > MAX_SIZE || Math.round(toPx(height(), unit(), d)) > MAX_SIZE;
  };

  // Switching unit preserves the physical size (convert the current values).
  const changeUnit = (next: Unit) => {
    const d = clampDpi(dpi());
    const wpx = toPx(width(), unit(), d);
    const hpx = toPx(height(), unit(), d);
    setUnit(next);
    setWidth(roundUnit(fromPx(wpx, next, d), next));
    setHeight(roundUnit(fromPx(hpx, next, d), next));
  };

  const usePreset = (p: SizePreset) => {
    setUnit('px'); // presets are defined in pixels
    setWidth(p.width);
    setHeight(p.height);
    setDpi(p.dpi);
  };

  const presets = (): SizePreset[] =>
    tab() === 'recent' ? recent() : tab() === 'print' ? PRINT_PRESETS : tab() === 'screen' ? SCREEN_PRESETS : saved();

  /** A preset is "active" when the current px size *and* DPI match it. Compared
   *  in px so it still lights up after a unit switch. */
  const isActive = (p: SizePreset) =>
    widthPx() === p.width && heightPx() === p.height && clampDpi(dpi()) === p.dpi;

  /** Portrait / Landscape (round 20; a bare ⇄ swap before): pick the
   *  orientation and the sides swap only if they don't already match, so A4
   *  flips without retyping and pressing the active one is a no-op. A square
   *  canvas has no orientation — neither button lights up. */
  const orientation = (): 'portrait' | 'landscape' | null =>
    widthPx() > heightPx() ? 'landscape' : widthPx() < heightPx() ? 'portrait' : null;
  const setOrientation = (o: 'portrait' | 'landscape') => {
    if (orientation() === null || orientation() === o) return;
    const w = width();
    setWidth(height());
    setHeight(w);
  };

  const commitSaved = (next: SizePreset[]) => {
    setSaved(next);
    persistSaved(next);
  };

  // The saved card whose name is being typed, if any. A fresh save opens its
  // name field straight away (artist feedback round 21: saved sizes couldn't be
  // named). The name is optional — leave it empty and the card reads W × H.
  const [editingId, setEditingId] = createSignal<string | null>(null);

  const saveCurrent = () => {
    const w = widthPx();
    const h = heightPx();
    const d = clampDpi(dpi());
    commitSaved(addSavedPreset(saved(), w, h, d));
    setTab('saved');
    setEditingId(savedPresetId(w, h, d));
  };

  const renameSaved = (id: string, name: string) => {
    commitSaved(renameSavedPreset(saved(), id, name));
    setEditingId(null);
  };

  const removeSaved = (id: string) => commitSaved(removeSavedPreset(saved(), id));
  const removeRecent = (id: string) => {
    const next = removeSavedPreset(recent(), id);
    setRecent(next);
    persistSaved(next, RECENT_KEY);
    if (!next.length && tab() === 'recent') setTab('screen');
  };
  /** Remember the size being created, named after the preset it matches. */
  const noteRecent = (w: number, h: number, d: number) => {
    const named = [...saved(), ...PRINT_PRESETS, ...SCREEN_PRESETS].find((p) => p.width === w && p.height === h && p.dpi === d && p.name);
    persistSaved(addRecentSize(recent(), w, h, d, named?.name ?? ''), RECENT_KEY);
  };

  // Creating a document writes to IndexedDB and then navigates, which takes a
  // moment on a big canvas — and the dialog only closes because the gallery
  // unmounts under it. So it has to say it is working: an un-guarded Create
  // button let an artist whose navigation had hung click it five more times,
  // making five stray drawings they never asked for (report, 2026-09-03).
  const memoryAdvice = () =>
    sizeAdvice(widthPx(), heightPx(), depth(), deviceMemoryBudget(), deviceLayerLimitFor(widthPx(), heightPx(), depth()));
  const [busy, setBusy] = createSignal(false);

  const create = () => {
    if (busy()) return;
    const pp = PAPER_PRESETS.find((x) => x.id === paper());
    setBusy(true);
    noteRecent(widthPx(), heightPx(), clampDpi(dpi()));
    const done = props.onCreate({
      name: name().trim() || 'Untitled',
      width: widthPx(),
      height: heightPx(),
      dpi: clampDpi(dpi()),
      depth: depth(),
      colorSpace: COLOR_SPACE_UI && p3Supported() ? colorSpace() : 'srgb',
      paper: pp?.paper,
      // New drawings get the current physics: paper absorbs (v0.199.0).
      wetModel: CURRENT_WET_MODEL,
      // …and spectral pigment mixing (v0.257.0).
      pigmentModel: CURRENT_PIGMENT_MODEL,
      addModel: CURRENT_ADD_MODEL,
      background: bgTransparent() ? 'transparent' : bgColor(),
    });
    // If it failed, let them try again rather than stranding the dialog.
    void Promise.resolve(done).catch(() => setBusy(false));
  };

  const depthHint = () => DEPTHS.find((d) => d.value === depth())?.hint ?? '';

  // Enter anywhere in the dialog = Create (the primary action), so the keyboard
  // path works from the size/DPI fields too, not just Name. Controls that own
  // the key themselves are skipped: buttons/links already fire on Enter (which
  // would double-trigger), and a select is mid-choice.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'BUTTON' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'A') return;
    e.preventDefault();
    create();
  };

  return (
    <div class="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div class="dialog dialog--wide" role="dialog" aria-label="New drawing" tabIndex={-1} onKeyDown={onKeyDown}>
        <h2 class="dialog__title">New drawing</h2>
        {/* Two columns on a wide screen (size & depth | colour & paper), one when
            narrow: the single column needed a long scroll on a laptop. */}
        <div class="dialog__columns">
          <div class="dialog__col">
            <label class="dialog__field">
              Name
              <input ref={nameInput} value={name()} onInput={(e) => setName(e.currentTarget.value)} />
            </label>

            <div class="dialog__field">
              Size
              <div class="preset-tabs" role="tablist" aria-label="Preset group">
                <For each={([['recent', 'Recent'], ['print', 'Print'], ['screen', 'Screen'], ['saved', 'Saved']] as const).filter(([id]) => id !== 'recent' || recent().length > 0)}>
                  {([id, label]) => (
                    <button
                      data-testid={`preset-tab-${id}`}
                      class="preset-tabs__tab"
                      classList={{ 'is-active': tab() === id }}
                      role="tab"
                      aria-selected={tab() === id}
                      onClick={() => setTab(id)}
                    >
                      {label}
                      <Show when={id === 'saved' && saved().length > 0}>
                        <span class="preset-tabs__count">{saved().length}</span>
                      </Show>
                    </button>
                  )}
                </For>
                <button
                  class="preset-tabs__save"
                  data-tip="Save the current size + DPI as a preset"
                  aria-label="Save current size as a preset"
                  onClick={() => saveCurrent()}
                >
                  + Save
                </button>
              </div>
              <div class="dialog__presets">
                <For each={presets()}>
                  {(p) => (
                    <Show
                      when={editingId() !== p.id}
                      fallback={
                        <input
                          class="preset-card preset-card__rename"
                          value={p.name}
                          placeholder={`${p.width} × ${p.height}`}
                          aria-label="Preset name"
                          maxLength={40}
                          ref={(el) => queueMicrotask(() => { el.focus(); el.select(); })}
                          onKeyDown={(e) => {
                            // Enter here names the preset; it must not also Create.
                            e.stopPropagation();
                            if (e.key === 'Enter') renameSaved(p.id, e.currentTarget.value);
                            else if (e.key === 'Escape') setEditingId(null);
                          }}
                          onBlur={(e) => editingId() === p.id && renameSaved(p.id, e.currentTarget.value)}
                        />
                      }
                    >
                    <button
                      class="preset-card"
                      classList={{ 'is-active': isActive(p) }}
                      onClick={() => usePreset(p)}
                    >
                      <Show when={p.name}>
                        <span class="preset-card__name">{p.name}</span>
                      </Show>
                      {/* Dimensions and DPI are what you actually choose on, so they
                          are on the card rather than hidden behind a tooltip. */}
                      <span class="preset-card__meta">
                        {p.width} × {p.height} · {p.dpi} DPI
                      </span>
                      <Show when={tab() === 'recent'}>
                        <span class="preset-card__actions">
                          <span
                            class="preset-card__action"
                            role="button"
                            aria-label={`Forget recent size ${p.width} × ${p.height}`}
                            data-tip="Remove from Recent"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeRecent(p.id);
                            }}
                          >
                            ✕
                          </span>
                        </span>
                      </Show>
                      <Show when={tab() === 'saved'}>
                        <span class="preset-card__actions">
                          <span
                            class="preset-card__action"
                            role="button"
                            aria-label={`Rename preset ${p.name || `${p.width} × ${p.height}`}`}
                            data-tip="Rename"
                            onClick={(e) => {
                              e.stopPropagation(); // don't also apply the preset
                              setEditingId(p.id);
                            }}
                          >
                            ✎
                          </span>
                          <span
                            class="preset-card__action"
                            role="button"
                            aria-label={`Remove preset ${p.name || `${p.width} × ${p.height}`}`}
                            data-tip="Remove"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeSaved(p.id);
                            }}
                          >
                            ✕
                          </span>
                        </span>
                      </Show>
                    </button>
                    </Show>
                  )}
                </For>
                <Show when={tab() === 'saved' && saved().length === 0}>
                  <p class="dialog__hint">
                    No saved sizes yet — set a width, height and DPI, then press
                    “+ Save”.
                  </p>
                </Show>
              </div>
            </div>

            <div class="dialog__row">
              <label class="dialog__field">
                Width
                <input
                  type="number"
                  min={0}
                  step={unit() === 'px' ? 1 : 0.01}
                  value={width()}
                  onInput={(e) => setWidth(Number(e.currentTarget.value))}
                />
              </label>
              <label class="dialog__field">
                Height
                <input
                  type="number"
                  min={0}
                  step={unit() === 'px' ? 1 : 0.01}
                  value={height()}
                  onInput={(e) => setHeight(Number(e.currentTarget.value))}
                />
              </label>
              <label class="dialog__field">
                Unit
                <select value={unit()} onChange={(e) => changeUnit(e.currentTarget.value as Unit)}>
                  <For each={UNITS}>{(u) => <option value={u.value}>{u.label}</option>}</For>
                </select>
              </label>
              <label class="dialog__field">
                DPI
                <input
                  type="number"
                  min={MIN_DPI}
                  max={MAX_DPI}
                  value={dpi()}
                  onInput={(e) => setDpi(Number(e.currentTarget.value))}
                />
              </label>
            </div>

            {/* Its own row (round 20): beside Width/Height it squeezed the
                size fields until the numbers were cut off. */}
            <div class="dialog__row dialog__orientation">
              <span id="newdoc-orientation">Orientation</span>
              <div class="toolbar__seg" role="group" aria-labelledby="newdoc-orientation">
                <button
                  class="button button--icon"
                  classList={{ 'is-active': orientation() === 'portrait' }}
                  data-tip="Portrait (taller than wide)"
                  aria-label="Portrait"
                  aria-pressed={orientation() === 'portrait'}
                  onClick={() => setOrientation('portrait')}
                >
                  <RectangleVertical size={18} />
                </button>
                <button
                  class="button button--icon"
                  classList={{ 'is-active': orientation() === 'landscape' }}
                  data-tip="Landscape (wider than tall)"
                  aria-label="Landscape"
                  aria-pressed={orientation() === 'landscape'}
                  onClick={() => setOrientation('landscape')}
                >
                  <RectangleHorizontal size={18} />
                </button>
              </div>
            </div>

            {/* All three units at once (v0.154.0). A print user thinks in cm or
                inches, a screen user in px, and everyone eventually needs the other
                — showing one and making you switch the Unit control to see the rest
                was busywork. */}
            <dl class="size-info">
              <div class="size-info__row">
                <dt>Pixels</dt>
                <dd>{widthPx()} × {heightPx()}</dd>
              </div>
              <div class="size-info__row">
                <dt>cm</dt>
                <dd>
                  {physical(widthPx(), clampDpi(dpi()), 'cm')} ×{' '}
                  {physical(heightPx(), clampDpi(dpi()), 'cm')}
                </dd>
              </div>
              <div class="size-info__row">
                <dt>Inches</dt>
                <dd>
                  {physical(widthPx(), clampDpi(dpi()), 'in')} ×{' '}
                  {physical(heightPx(), clampDpi(dpi()), 'in')}
                </dd>
              </div>
            </dl>

            <Show when={overMax()}>
              <p class="dialog__hint dialog__hint--warn" role="status">
                Capped at {MAX_SIZE} px per side, the largest canvas this device's graphics card
                supports. Lower the DPI to keep the physical size.
              </p>
            </Show>
            <label class="dialog__field">
              Color depth
              <select value={depth()} onChange={(e) => setDepth(e.currentTarget.value as ColorDepth)}>
                <For each={DEPTHS}>
                  {(d) => <option value={d.value}>{d.label}</option>}
                </For>
              </select>
            </label>
            <p class="dialog__hint">{depthHint()}</p>
            {/* Graphics memory this size and depth need (review F15). A warning,
                never a refusal: browsers don't report GPU memory, so the budget is
                a guess. */}
            <p
              class="dialog__hint"
              classList={{ 'dialog__hint--warn': memoryAdvice().level !== 'ok' }}
              role={memoryAdvice().level === 'ok' ? undefined : 'status'}
            >
              {memoryAdvice().text}
            </p>

          </div>
          <div class="dialog__col">
            <div class="dialog__field">
              Color mode
              <span class="dialog__static">RGB · sRGB</span>
            </div>
            <p class="dialog__hint">
              Painting is always RGB. For print, use View → Print preview (CMYK
              proof) and Export → TIFF (CMYK), which accepts your press's .icc
              profile.
            </p>

            <div class="dialog__field">
              Paper
              <PaperPicker value={paper()} onPick={pickPaper} />
            </div>
            <p class="dialog__hint">
              {PAPER_PRESETS.find((x) => x.id === paper())?.hint ?? ''} · You'll see
              the surface on the canvas, and wet media spreads and granulates into
              its tooth. Picking a paper also sets the Background to its colour.
            </p>

            <label class="dialog__field">
              Background
              <span class="dialog__bg-row">
                <input
                  type="color"
                  value={bgColor()}
                  disabled={bgTransparent()}
                  aria-label="Background colour"
                  onInput={(e) => {
                    setBgColor(e.currentTarget.value);
                    setBgFromPaper(false);
                  }}
                />
                <label class="dialog__bg-check">
                  <input
                    type="checkbox"
                    checked={bgTransparent()}
                    onChange={(e) => setBgTransparent(e.currentTarget.checked)}
                  />
                  Transparent
                </label>
              </span>
            </label>

            <Show when={COLOR_SPACE_UI && p3Supported()}>
              <label class="dialog__field">
                Color space
                <select
                  value={colorSpace()}
                  onChange={(e) => setColorSpace(e.currentTarget.value as ColorSpace)}
                >
                  <For each={COLOR_SPACES}>{(s) => <option value={s.value}>{s.label}</option>}</For>
                </select>
              </label>
              <p class="dialog__hint">
                {COLOR_SPACES.find((s) => s.value === colorSpace())?.hint ?? ''}
              </p>
            </Show>
          </div>
        </div>

        <div class="dialog__actions">
          <button class="button" onClick={() => props.onClose()}>
            Cancel
          </button>
          <button class="button button--primary" onClick={create} disabled={busy()}>
            {busy() ? 'Creating…' : 'Create'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default NewDocumentDialog;
