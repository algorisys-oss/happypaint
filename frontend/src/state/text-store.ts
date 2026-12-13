import { createStore } from 'solid-js/store';
import type { BalloonSpec, TextAlign, TextSpec } from '../engine/text/text-renderer';
import { DEFAULT_TEXT } from '../engine/text/text-renderer';
import { deleteFontSrc, loadFontSrc, putFontSrc } from '../storage/font-db';
import { BUNDLED_FACES } from '../data/bundled-fonts.gen';

/**
 * Text store — the active text styling (used for new text and as the editor's
 * defaults) plus the user's custom fonts. Built-in fonts are bundled
 * (v0.241.27; the older system stacks remain as SYSTEM_FONTS); custom fonts are loaded from uploaded files or a
 * URL via the CSS Font Loading API and persisted so they survive reloads:
 * metadata in localStorage (synchronous at startup), font bytes in IndexedDB
 * (`storage/font-db.ts` — localStorage's ~5 MB quota silently dropped large
 * fonts pre-0.137.1), falling back to inline bytes when IndexedDB is
 * unavailable.
 */

export interface FontOption {
  /** Menu label. */
  label: string;
  /** CSS font-family value used directly in `ctx.font` / TextSpec.fontFamily. */
  family: string;
}

/** Sentinel `src` in localStorage marking "font bytes live in the font DB". */
const SRC_IN_DB = 'idb';

/** A persisted custom font: how to re-register it on startup. */
interface CustomFont extends FontOption {
  /** 'file'/'url' → a FontFace from `src`; 'css' → inject a stylesheet `src`. */
  kind: 'file' | 'url' | 'css';
  /**
   * 'file'/'url' fonts are downloaded at add time and stored as a data: URL —
   * normally in IndexedDB (`src` is the SRC_IN_DB sentinel), inline here only
   * when IndexedDB is unavailable. A remote URL remains only when CORS blocked
   * the add-time fetch. 'css' stays a remote stylesheet URL — the service
   * worker's runtime cache (vite.config.ts) keeps those working offline.
   */
  src: string;
}

/**
 * The app's own fonts (v0.241.27, R5): bundled open-licence fonts under our
 * own family names (data/bundled-fonts.gen.ts), so text set in them looks the
 * same on every computer. Dancing Script was bundled before (index.tsx).
 */
export const BUILTIN_FONTS: FontOption[] = [
  { label: 'Sans', family: '"happypaint Sans", system-ui, sans-serif' },
  { label: 'Serif', family: '"happypaint Serif", Georgia, serif' },
  { label: 'Mono', family: '"happypaint Mono", monospace' },
  { label: 'Condensed', family: '"happypaint Condensed", sans-serif' },
  { label: 'Slab', family: '"happypaint Slab", Georgia, serif' },
  { label: 'Rounded', family: '"happypaint Rounded", sans-serif' },
  { label: 'Cursive', family: '"Dancing Script", "Brush Script MT", cursive' },
];

/**
 * The built-in stacks before v0.241.27: whatever this computer has. Text set
 * in them keeps them (an update never changes how a drawing looks); they stay
 * in the picker as system fonts. Never change these strings: they are how
 * saved text names its font.
 */
export const SYSTEM_FONTS: FontOption[] = [
  { label: 'System sans', family: 'system-ui, sans-serif' },
  { label: 'System serif', family: 'Georgia, "Times New Roman", serif' },
  { label: 'System mono', family: '"SFMono-Regular", Menlo, Consolas, monospace' },
  { label: 'System rounded', family: '"Segoe UI", "Helvetica Neue", Arial, sans-serif' },
  { label: 'System condensed', family: '"Arial Narrow", "Roboto Condensed", sans-serif' },
  { label: 'System slab', family: '"Rockwell", "Roboto Slab", Georgia, serif' },
];

// The bundled faces, registered unloaded: the browser fetches a face only when
// text needs it (its weight, style and characters).
if (typeof document !== 'undefined' && typeof FontFace !== 'undefined') {
  for (const f of BUNDLED_FACES) {
    try {
      document.fonts.add(new FontFace(f.family, `url("${f.src}") format("woff2")`, { weight: f.weight, style: f.style, unicodeRange: f.unicodeRange, display: 'block' }));
    } catch {
      /* a face the browser refuses: text falls back down its stack */
    }
  }
}

const FONTS_KEY = 'happypaint-custom-fonts';
const STYLE_KEY = 'happypaint-text-style';

type TextStyle = Pick<
  TextSpec,
  | 'fontFamily'
  | 'fontSizePx'
  | 'align'
  | 'lineHeight'
  | 'bold'
  | 'italic'
  | 'letterSpacing'
  | 'bgColor'
  | 'balloon'
  | 'outlineWidth'
  | 'outlineColor'
  | 'underline'
>;

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw) as T;
  } catch {
    /* corrupt — fall back */
  }
  return fallback;
}
function saveJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full/unavailable — non-fatal */
  }
}

const DEFAULT_STYLE: TextStyle = {
  fontFamily: BUILTIN_FONTS[0].family,
  fontSizePx: DEFAULT_TEXT.fontSizePx,
  align: DEFAULT_TEXT.align,
  lineHeight: DEFAULT_TEXT.lineHeight,
  bold: DEFAULT_TEXT.bold,
  italic: DEFAULT_TEXT.italic,
  letterSpacing: DEFAULT_TEXT.letterSpacing,
  bgColor: undefined, // transparent background by default
  outlineWidth: 0, // no outline by default
  outlineColor: '#000000',
  underline: false,
};

const [state, setState] = createStore<{ style: TextStyle; customFonts: CustomFont[] }>({
  style: loadJson<TextStyle>(STYLE_KEY, DEFAULT_STYLE),
  customFonts: loadJson<CustomFont[]>(FONTS_KEY, []),
});

export const textState = state;

/** Fonts registered from open drawings (state/drawing-fonts.ts sets this). */
let drawingFonts: () => FontOption[] = () => [];
export function setDrawingFontsSource(fn: () => FontOption[]): void {
  drawingFonts = fn;
}

/**
 * All fonts for the picker: the app's, the library's, those that came with
 * an open drawing, then the system stacks. `current` (the text's own font)
 * is listed even when it is none of these, so the picker shows it.
 */
export function allFonts(current?: string): FontOption[] {
  const list = [
    ...BUILTIN_FONTS,
    ...state.customFonts.map((f) => ({ label: f.label, family: f.family })),
    ...drawingFonts().map((f) => ({ label: `${f.label} (in this drawing)`, family: f.family })),
    ...SYSTEM_FONTS,
  ];
  if (current && !list.some((f) => f.family === current)) list.push({ label: current.replace(/"/g, '').split(',')[0], family: current });
  return list;
}

export function setTextStyle(patch: Partial<TextStyle>): void {
  const next = { ...state.style, ...patch };
  setState('style', next);
  saveJson(STYLE_KEY, next);
}

export const setFontFamily = (family: string) => setTextStyle({ fontFamily: family });
export const setFontSize = (v: number) => setTextStyle({ fontSizePx: Math.max(4, Math.min(1000, v)) });
export const setTextAlign = (a: TextAlign) => setTextStyle({ align: a });
export const setLineHeight = (v: number) => setTextStyle({ lineHeight: Math.max(0.5, Math.min(3, v)) });
export const setBold = (b: boolean) => setTextStyle({ bold: b });
export const setItalic = (b: boolean) => setTextStyle({ italic: b });
export const setLetterSpacing = (v: number) => setTextStyle({ letterSpacing: Math.max(-20, Math.min(80, v)) });
/** Set the text background fill (hex), or `undefined` for none (transparent). */
export const setTextBgColor = (hex: string | undefined) => setTextStyle({ bgColor: hex });
/**
 * Set (or clear) the speech balloon around the text (docs/manga-spec.md P3).
 * `undefined` removes it. A balloon is a generalisation of `bgColor`, so the
 * two are mutually exclusive in the UI even though the format allows both.
 */
export const setTextBalloon = (b: BalloonSpec | undefined) => setTextStyle({ balloon: b });
/** Change one field of the current balloon, creating a default one if needed. */
export const patchTextBalloon = (patch: Partial<BalloonSpec>) =>
  setTextStyle({ balloon: { shape: 'oval', fill: '#ffffff', stroke: '#000000', strokeWidth: 3, ...textState.style.balloon, ...patch } });
export const setOutlineWidth = (v: number) => setTextStyle({ outlineWidth: Math.max(0, Math.min(40, v)) });
export const setOutlineColor = (hex: string) => setTextStyle({ outlineColor: hex });
export const setUnderline = (b: boolean) => setTextStyle({ underline: b });

/**
 * Reset the live text style to defaults. Called when a brand-new document is
 * created so a fresh canvas starts clean — otherwise decorations (outline,
 * background) picked up from a text object edited in a previous document would
 * silently carry over into the new one. Custom fonts are kept.
 */
export function resetTextStyle(): void {
  setState('style', { ...DEFAULT_STYLE });
  saveJson(STYLE_KEY, DEFAULT_STYLE);
}

/** The first family of a CSS font-family list, unquoted. */
export function firstFamily(stack: string): string {
  const m = stack.trim().match(/^\s*(?:"([^"]*)"|'([^']*)'|([^,]*))/);
  return (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim();
}

/** Sanitize a label into a CSS-safe family id (no spaces/quotes needed). */
function familyId(label: string): string {
  const base = label.replace(/\.[a-z0-9]+$/i, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  let id = base || 'CustomFont';
  let n = 1;
  const taken = new Set(state.customFonts.map((f) => f.family));
  while (taken.has(id)) id = `${base}-${++n}`;
  return id;
}

/**
 * The bytes of each library font registered from a file or URL, kept so a
 * drawing can carry the fonts its text uses (R5, state/drawing-fonts.ts).
 * `sha256` arrives a moment after the blob (hashing is async).
 */
const libraryBytes = new Map<string, { blob: Blob; sha256?: string }>();

/** A library font's family, label, kind and — for a stylesheet font — its URL. */
export function libraryFont(family: string): { label: string; kind: CustomFont['kind']; url?: string } | null {
  const f = state.customFonts.find((x) => x.family === family);
  return f ? { label: f.label, kind: f.kind, ...(f.kind === 'css' ? { url: f.src } : {}) } : null;
}

/** A library font's bytes and fingerprint, when it was added from a file or URL. */
export function libraryFontBytes(family: string): { blob: Blob; sha256?: string } | null {
  return libraryBytes.get(family) ?? null;
}

async function keepBytes(family: string, src: string): Promise<void> {
  try {
    const blob = await (await fetch(src)).blob();
    const entry: { blob: Blob; sha256?: string } = { blob };
    libraryBytes.set(family, entry);
    entry.sha256 = await sha256Hex(blob);
  } catch {
    /* no bytes to carry: the drawing records the font's name only */
  }
}

/** SHA-256 of a blob as hex; undefined where Web Crypto is unavailable. */
export async function sha256Hex(blob: Blob): Promise<string | undefined> {
  if (!globalThis.crypto?.subtle) return undefined;
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** How long adding a stylesheet font waits for the sheet (offline, a hung
 *  request): the font is used once it arrives either way. */
const SHEET_WAIT_MS = 4000;
/** Stylesheet loads in progress or done, by family. */
const sheetLoads = new Map<string, Promise<void>>();
const sheetLoaded = (link: HTMLLinkElement): Promise<void> =>
  new Promise((resolve) => {
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener('error', () => resolve(), { once: true });
  });

async function registerFont(f: CustomFont): Promise<void> {
  if (f.kind === 'css') {
    // The family is stored quoted (`"Label"`): escape it, or the selector
    // is invalid and adding any stylesheet font throws (v0.9.0 → v0.241.18).
    if (!document.querySelector(`link[data-hp-font="${CSS.escape(f.family)}"]`)) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = f.src;
      link.dataset.hpFont = f.family;
      sheetLoads.set(f.family, sheetLoaded(link));
      document.head.appendChild(link);
    }
    // Wait for the stylesheet: until it has loaded its @font-face does not
    // exist, so `document.fonts.load` finds nothing to wait for and text is
    // drawn in the fallback font (and outlined by tracing): 2026-12-13.
    const loading = sheetLoads.get(f.family);
    if (loading) await Promise.race([loading, new Promise((r) => setTimeout(r, SHEET_WAIT_MS))]);
    return;
  }
  const src = f.src === SRC_IN_DB ? await loadFontSrc(f.family) : f.src;
  if (!src) return; // bytes gone (site data cleared) — rasterize falls back
  if (src.startsWith('data:')) await keepBytes(f.family, src);
  // Registered under the first name of its family list: a font added for a
  // drawing's missing font keeps that text's exact family string (R5).
  const face = new FontFace(firstFamily(f.family), `url("${src}")`);
  document.fonts.add(face);
  await face.load().catch(() => {
    /* leave it added; rasterize falls back to the next stack entry */
  });
}

/**
 * Add a custom font from an uploaded file (.ttf/.otf/.woff/.woff2). `family`
 * (a missing font's exact family string, from the Layers panel) makes the
 * file answer for that text instead of taking a name from the file.
 */
export async function addFontFromFile(file: File, family?: string): Promise<FontOption | null> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  }).catch(() => null);
  if (!dataUrl) return null;
  const label = family ? firstFamily(family) || file.name : file.name.replace(/\.[a-z0-9]+$/i, '');
  const font: CustomFont = { kind: 'file', label, family: family ?? familyId(label), src: dataUrl };
  await registerFont(font);
  await persistFont(font);
  return { label: font.label, family: font.family };
}

/** Download a URL and return its bytes as a data: URL, or null (CORS/offline). */
async function fetchAsDataUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as string);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/**
 * Add a custom font from a URL. A direct font file (.ttf/.otf/.woff2) is
 * downloaded and persisted as embedded bytes (so it keeps working offline),
 * falling back to loading from the remote URL if the host blocks CORS. A
 * stylesheet URL (e.g. Google Fonts) is injected as a <link> and the family is
 * the provided `label` exactly (the CSS @font-face name).
 */
export async function addFontFromUrl(label: string, url: string): Promise<FontOption | null> {
  if (!label.trim() || !url.trim()) return null;
  const isCss = /\.css(\?|$)/i.test(url) || /fonts\.googleapis\.com/i.test(url);
  const font: CustomFont = isCss
    ? { kind: 'css', label, family: `"${label}"`, src: url }
    : { kind: 'url', label, family: familyId(label), src: (await fetchAsDataUrl(url)) ?? url };
  await registerFont(font);
  await persistFont(font);
  return { label: font.label, family: font.family };
}

/**
 * Persist a font: bytes (a data: URL) go to IndexedDB with only the sentinel
 * in localStorage; if IndexedDB fails, the bytes stay inline in localStorage
 * (best-effort — saveJson swallows a quota overflow, matching old behavior).
 */
async function persistFont(font: CustomFont): Promise<void> {
  let stored = font;
  if (font.src.startsWith('data:') && (await putFontSrc(font.family, font.src))) {
    stored = { ...font, src: SRC_IN_DB };
  }
  const next = [...state.customFonts.filter((f) => f.family !== font.family), stored];
  setState('customFonts', next);
  saveJson(FONTS_KEY, next);
}

export function removeCustomFont(family: string): void {
  const next = state.customFonts.filter((f) => f.family !== family);
  setState('customFonts', next);
  saveJson(FONTS_KEY, next);
  void deleteFontSrc(family);
}

/** Ensure a family's glyphs are loaded before rasterizing (best-effort). */
export async function ensureFontReady(spec: TextSpec): Promise<void> {
  try {
    await document.fonts.load(`${spec.fontSizePx}px ${spec.fontFamily}`, spec.text || 'A');
    await document.fonts.ready;
  } catch {
    /* fall back to whatever the family stack resolves to */
  }
}

// Re-register persisted custom fonts on startup, migrating pre-v0.137.1
// shapes as they're met: a still-remote 'url' font is downloaded and stored
// (it used to re-fetch every session — offline it silently fell back); inline
// data: bytes move from localStorage into the font DB via persistFont.
/** Resolves once the library's fonts are registered (and their bytes kept). */
export const fontsRegistered: Promise<void> = Promise.all(
  state.customFonts.map(async (f) => {
    if (f.kind === 'url' && f.src !== SRC_IN_DB && !f.src.startsWith('data:')) {
      const data = await fetchAsDataUrl(f.src);
      if (data) {
        const upgraded = { ...f, src: data };
        await registerFont(upgraded);
        await persistFont(upgraded);
        return;
      }
    } else if (f.src.startsWith('data:')) {
      await persistFont(f); // inline bytes → font DB (localStorage shrinks)
    }
    await registerFont(f);
  }),
).then(
  () => undefined,
  () => undefined,
);
