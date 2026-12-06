import { createStore } from 'solid-js/store';
import type { BalloonSpec, TextAlign, TextSpec } from '../engine/text/text-renderer';
import { DEFAULT_TEXT } from '../engine/text/text-renderer';
import { deleteFontSrc, loadFontSrc, putFontSrc } from '../storage/font-db';

/**
 * Text store — the active text styling (used for new text and as the editor's
 * defaults) plus the user's custom fonts. Built-in fonts are system/web-safe
 * stacks (zero bundle weight); custom fonts are loaded from uploaded files or a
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

/** Built-in system / web-safe families. */
export const BUILTIN_FONTS: FontOption[] = [
  { label: 'Sans', family: 'system-ui, sans-serif' },
  { label: 'Serif', family: 'Georgia, "Times New Roman", serif' },
  { label: 'Mono', family: '"SFMono-Regular", Menlo, Consolas, monospace' },
  { label: 'Rounded', family: '"Segoe UI", "Helvetica Neue", Arial, sans-serif' },
  { label: 'Condensed', family: '"Arial Narrow", "Roboto Condensed", sans-serif' },
  { label: 'Slab', family: '"Rockwell", "Roboto Slab", Georgia, serif' },
  // Dancing Script is bundled (@fontsource, imported in index.tsx) so this
  // renders a real script everywhere, not the OS-dependent `cursive` fallback.
  { label: 'Cursive', family: '"Dancing Script", "Brush Script MT", cursive' },
];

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

/** All fonts (built-in + custom) for the picker. */
export function allFonts(): FontOption[] {
  return [...BUILTIN_FONTS, ...state.customFonts.map((f) => ({ label: f.label, family: f.family }))];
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

/** Sanitize a label into a CSS-safe family id (no spaces/quotes needed). */
function familyId(label: string): string {
  const base = label.replace(/\.[a-z0-9]+$/i, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  let id = base || 'CustomFont';
  let n = 1;
  const taken = new Set(state.customFonts.map((f) => f.family));
  while (taken.has(id)) id = `${base}-${++n}`;
  return id;
}

async function registerFont(f: CustomFont): Promise<void> {
  if (f.kind === 'css') {
    // The family is stored quoted (`"Label"`): escape it, or the selector
    // is invalid and adding any stylesheet font throws (v0.9.0 → v0.241.18).
    if (!document.querySelector(`link[data-hp-font="${CSS.escape(f.family)}"]`)) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = f.src;
      link.dataset.hpFont = f.family;
      document.head.appendChild(link);
    }
    return;
  }
  const src = f.src === SRC_IN_DB ? await loadFontSrc(f.family) : f.src;
  if (!src) return; // bytes gone (site data cleared) — rasterize falls back
  const face = new FontFace(f.family, `url("${src}")`);
  document.fonts.add(face);
  await face.load().catch(() => {
    /* leave it added; rasterize falls back to the next stack entry */
  });
}

/** Add a custom font from an uploaded file (.ttf/.otf/.woff/.woff2). */
export async function addFontFromFile(file: File): Promise<FontOption | null> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  }).catch(() => null);
  if (!dataUrl) return null;
  const label = file.name.replace(/\.[a-z0-9]+$/i, '');
  const font: CustomFont = { kind: 'file', label, family: familyId(label), src: dataUrl };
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
void Promise.all(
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
);
