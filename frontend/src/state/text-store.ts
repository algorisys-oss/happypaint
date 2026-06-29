import { createStore } from 'solid-js/store';
import type { TextAlign, TextSpec } from '../engine/text/text-renderer';
import { DEFAULT_TEXT } from '../engine/text/text-renderer';

/**
 * Text store — the active text styling (used for new text and as the editor's
 * defaults) plus the user's custom fonts. Built-in fonts are system/web-safe
 * stacks (zero bundle weight); custom fonts are loaded from uploaded files or a
 * URL via the CSS Font Loading API and persisted to localStorage so they survive
 * reloads.
 */

export interface FontOption {
  /** Menu label. */
  label: string;
  /** CSS font-family value used directly in `ctx.font` / TextSpec.fontFamily. */
  family: string;
}

/** A persisted custom font: how to re-register it on startup. */
interface CustomFont extends FontOption {
  /** 'file'/'url' → a FontFace from `src`; 'css' → inject a stylesheet `src`. */
  kind: 'file' | 'url' | 'css';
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
    if (!document.querySelector(`link[data-hp-font="${f.family}"]`)) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = f.src;
      link.dataset.hpFont = f.family;
      document.head.appendChild(link);
    }
    return;
  }
  const face = new FontFace(f.family, `url("${f.src}")`);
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
  persistFont(font);
  return { label: font.label, family: font.family };
}

/**
 * Add a custom font from a URL. A direct font file (.ttf/.otf/.woff2) loads via
 * FontFace under `label`. A stylesheet URL (e.g. Google Fonts) is injected as a
 * <link> and the family is the provided `label` exactly (the CSS @font-face name).
 */
export async function addFontFromUrl(label: string, url: string): Promise<FontOption | null> {
  if (!label.trim() || !url.trim()) return null;
  const isCss = /\.css(\?|$)/i.test(url) || /fonts\.googleapis\.com/i.test(url);
  const font: CustomFont = isCss
    ? { kind: 'css', label, family: `"${label}"`, src: url }
    : { kind: 'url', label, family: familyId(label), src: url };
  await registerFont(font);
  persistFont(font);
  return { label: font.label, family: font.family };
}

function persistFont(font: CustomFont): void {
  const next = [...state.customFonts.filter((f) => f.family !== font.family), font];
  setState('customFonts', next);
  saveJson(FONTS_KEY, next);
}

export function removeCustomFont(family: string): void {
  const next = state.customFonts.filter((f) => f.family !== family);
  setState('customFonts', next);
  saveJson(FONTS_KEY, next);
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

// Re-register persisted custom fonts on startup.
void Promise.all(state.customFonts.map(registerFont));
