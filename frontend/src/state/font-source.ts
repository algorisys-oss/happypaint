import type { FontkitFont } from 'fontkit';
import dancing400 from '@fontsource/dancing-script/files/dancing-script-latin-400-normal.woff2?url';
import dancing700 from '@fontsource/dancing-script/files/dancing-script-latin-700-normal.woff2?url';
import { exactStyle, parseFontFaceCss, pickFaces } from '../engine/text/font-face-css';
import { browserAxes, type FontAxes as Axes } from '../engine/text/font-axes';
import type { GlyphFont, ResolveFont } from '../engine/text/text-outlines';
import type { OutlinePiece } from '../engine/text/text-renderer';
import { loadFontSrc } from '../storage/font-db';
import { BUNDLED_FACES } from '../data/bundled-fonts.gen';
import { sessionFontBlob } from './drawing-fonts';
import { textState } from './text-store';

/**
 * font-source — the font *file* behind a text run, for Create Outlines
 * (v0.231.0). The canvas draws text by CSS family name and never exposes the
 * glyphs, so the bytes come from wherever the font came from:
 *
 * - a custom font added from a file or URL: its bytes in IndexedDB;
 * - a custom Google Fonts stylesheet: the `@font-face` file for the weight
 *   and style (font-face-css.ts);
 * - the bundled Dancing Script, and the bundled "happypaint …" fonts
 *   (v0.241.27: the face whose weight, style and character range fit);
 * - a font that came with the open drawing (state/drawing-fonts.ts);
 * - an installed font: Chrome's Local Font Access (a permission prompt).
 *
 * Null whenever the browser would not draw exactly that face (a family that
 * is not installed, a synthesized bold or italic, a generic like
 * `sans-serif`): the caller then traces the rendered text instead.
 * fontkit is loaded on first use only.
 */

const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|math|emoji|fangsong|ui-[\w-]+)$/i;

/** The names of a CSS font-family stack, unquoted, in order. */
export function familyNames(stack: string): string[] {
  const out: string[] = [];
  for (const m of stack.matchAll(/\s*(?:"([^"]*)"|'([^']*)'|([^,]+))\s*(?:,|$)/g)) {
    const name = (m[1] ?? m[2] ?? m[3] ?? '').trim();
    if (name) out.push(name);
  }
  return out;
}

type FontkitModule = typeof import('fontkit');
let fontkit: Promise<FontkitModule> | null = null;
const loadFontkit = () => (fontkit ??= import('fontkit'));

async function parse(bytes: ArrayBuffer, postscriptName?: string): Promise<FontkitFont | null> {
  try {
    const fk = await loadFontkit();
    const f = fk.create(new Uint8Array(bytes), postscriptName);
    if ('fonts' in f) return f.fonts.find((x) => x.postscriptName === postscriptName) ?? f.fonts[0] ?? null;
    return f;
  } catch {
    return null;
  }
}

async function fetchBytes(url: string): Promise<ArrayBuffer | null> {
  try {
    const r = await fetch(url);
    return r.ok ? await r.arrayBuffer() : null;
  } catch {
    return null;
  }
}

// ── Local fonts (Chrome) ────────────────────────────────────────────────────

interface LocalFontData {
  family: string;
  style: string;
  postscriptName: string;
  blob(): Promise<Blob>;
}
let localFonts: Promise<LocalFontData[]> | null = null;

/**
 * Ask for the installed fonts now. Call it straight from the click, before
 * anything awaits: Chrome only shows its permission prompt during a user
 * gesture. Resolves to [] where unsupported or refused.
 */
export function primeLocalFonts(): Promise<LocalFontData[]> {
  if (localFonts) return localFonts;
  const q = (globalThis as { queryLocalFonts?: () => Promise<LocalFontData[]> }).queryLocalFonts;
  localFonts = q ? q().catch(() => []) : Promise.resolve([]);
  return localFonts;
}

const isBold = (style: string) => /bold|black|heavy|semibold|demibold/i.test(style);
const isItalic = (style: string) => /italic|oblique/i.test(style);

// ── Resolution ──────────────────────────────────────────────────────────────

const cache = new Map<string, Promise<GlyphFont | null>>();

async function fromCustom(name: string, bold: boolean, italic: boolean, text: string): Promise<GlyphFont | null | undefined> {
  const f = textState.customFonts.find((c) => familyNames(c.family)[0] === name || c.label === name);
  if (!f) return undefined;
  if (f.kind === 'css') {
    try {
      const css = await (await fetch(f.src)).text();
      const faces = pickFaces(parseFontFaceCss(css, f.src), bold, italic, text);
      const face = faces[0];
      if (!face || !exactStyle(face, bold, italic)) return null;
      const bytes = await fetchBytes(face.url);
      return bytes ? parse(bytes) : null;
    } catch {
      return null;
    }
  }
  // A file / URL font is registered as one regular face: bold or italic
  // would be synthesized by the browser.
  if (bold || italic) return null;
  const src = f.src === 'idb' ? await loadFontSrc(f.family) : f.src;
  const bytes = src ? await fetchBytes(src) : null;
  return bytes ? parse(bytes) : null;
}

/** Whether every character of `text` falls in a CSS unicode-range list. */
function covers(range: string, text: string): boolean {
  const spans = range.split(',').map((r) => {
    const m = r.trim().match(/^U\+([0-9A-F?]+)(?:-([0-9A-F]+))?$/i);
    if (!m) return [0, -1];
    if (m[1].includes('?')) return [parseInt(m[1].replace(/\?/g, '0'), 16), parseInt(m[1].replace(/\?/g, 'F'), 16)];
    return [parseInt(m[1], 16), parseInt(m[2] ?? m[1], 16)];
  });
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (c < 0x20 || ch === '\n') continue;
    if (!spans.some(([a, b]) => c >= a && c <= b)) return false;
  }
  return true;
}

async function fromBundled(name: string, bold: boolean, italic: boolean, text: string): Promise<GlyphFont | null> {
  const face = BUNDLED_FACES.find((f) => f.family === name && f.weight === (bold ? '700' : '400') && f.style === (italic ? 'italic' : 'normal') && covers(f.unicodeRange, text));
  if (!face) return null; // a synthesized style, or text across subsets: trace instead
  const bytes = await fetchBytes(face.src);
  return bytes ? parse(bytes) : null;
}

async function fromLocal(name: string, bold: boolean, italic: boolean): Promise<GlyphFont | null | undefined> {
  const all = await primeLocalFonts();
  const family = all.filter((f) => f.family.toLowerCase() === name.toLowerCase());
  if (!family.length) return undefined; // not installed: the browser tries the next name
  const face = family.find((f) => isBold(f.style) === bold && isItalic(f.style) === italic);
  if (!face) return null; // installed, but this style would be synthesized
  try {
    const bytes = await (await face.blob()).arrayBuffer();
    return parse(bytes, face.postscriptName);
  } catch {
    return null;
  }
}

// ── Variable fonts ──────────────────────────────────────────────────────────

const instances = new WeakMap<FontkitFont, Map<string, FontkitFont>>();

/** The font at the axes the browser uses for `piece` (the font itself when static). */
export function instanceFor(font: FontkitFont, piece: Pick<OutlinePiece, 'bold' | 'italic' | 'size'>): FontkitFont {
  let axes: Axes;
  try {
    axes = (font as unknown as { variationAxes?: Axes }).variationAxes ?? {};
  } catch {
    return font;
  }
  const want = browserAxes(axes, piece);
  if (!want) return font;
  const key = Object.entries(want)
    .map(([k, v]) => `${k}=${Math.round(v * 100) / 100}`)
    .join(',');
  let byKey = instances.get(font);
  if (!byKey) instances.set(font, (byKey = new Map()));
  let hit = byKey.get(key);
  if (!hit) {
    try {
      hit = (font as unknown as { getVariation(s: Record<string, number>): FontkitFont }).getVariation(want);
    } catch {
      hit = font; // no gvar / CFF2 data: the advance check decides
    }
    byKey.set(key, hit);
  }
  return hit;
}

/** The font the browser draws `piece` with, read from its file; or null. */
export const resolveOutlineFont: ResolveFont = async (piece: OutlinePiece) => {
  const font = (await resolveFile(piece)) as FontkitFont | null;
  return font ? instanceFor(font, piece) : null;
};

/** The font file (default instance) behind `piece`; or null. */
const resolveFile: ResolveFont = (piece: OutlinePiece) => {
  // Stylesheet fonts come in subsets: text beyond Latin-1 may need another file.
  const key = `${piece.family}|${piece.bold}|${piece.italic}|${/[^\u0000-\u00ff]/.test(piece.text) ? 'ext' : 'latin'}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const job = (async (): Promise<GlyphFont | null> => {
    for (const name of familyNames(piece.family)) {
      if (GENERIC.test(name)) return null; // which font that is, only the browser knows
      const custom = await fromCustom(name, piece.bold, piece.italic, piece.text);
      if (custom !== undefined) return custom;
      if (BUNDLED_FACES.some((f) => f.family === name)) return fromBundled(name, piece.bold, piece.italic, piece.text);
      const carried = sessionFontBlob(name);
      if (carried) {
        if (piece.bold || piece.italic) return null; // one regular face: the browser synthesizes
        return parse(await carried.arrayBuffer());
      }
      if (name.toLowerCase() === 'dancing script') {
        if (piece.italic) return null;
        const bytes = await fetchBytes(piece.bold ? dancing700 : dancing400);
        return bytes ? parse(bytes) : null;
      }
      const local = await fromLocal(name, piece.bold, piece.italic);
      if (local !== undefined) return local;
    }
    return null;
  })();
  cache.set(key, job);
  return job;
};
