/**
 * The fonts a drawing's text uses (R5 part 2, v0.241.27).
 *
 * A text object names its font by the CSS family string picked in the text
 * panel (`TextSpec.fontFamily`). The app's own fonts are bundled
 * (`data/bundled-fonts.ts`) and the old built-in stacks are system fonts;
 * both are always "here". A font the artist imported lives only in this
 * browser, so a drawing carries it:
 *
 * - **Embedded** (default): a font added from a file or URL is stored with
 *   the drawing (an asset of kind `font`, with its SHA-256), and opened
 *   elsewhere it is registered for that session — not added to the library.
 * - **Linked**: a stylesheet font (Google Fonts) is recorded by its URL and
 *   loaded from it on opening. Only fonts.googleapis.com is followed: a file
 *   must not make the app fetch from any host it names.
 * - A per-drawing switch (`meta.embedFonts: false`) stores neither.
 *
 * A font that is here under the same name but is a different font (another
 * file someone named alike) does not replace the drawing's: the drawing's is
 * registered under `<family>--<sha8>` and its text renamed to it on opening.
 *
 * A text layer whose font is still missing keeps its stored pixels: the
 * engine neither redraws nor edits it (`PaintEngine.missingFontOf`).
 */
import { createSignal } from 'solid-js';
import type { StoredAsset, StoredFontLink } from '../storage/document-db';
import { BUILTIN_FONTS, SYSTEM_FONTS, firstFamily, fontsRegistered, libraryFont, libraryFontBytes, setDrawingFontsSource, sha256Hex } from './text-store';

/**
 * How long opening a drawing waits for fonts. A slow or unreachable web font
 * must not hold the drawing back: text whose font has not arrived shows its
 * stored pixels, and the font is used once it loads.
 */
const FONT_WAIT_MS = 4000;
const within = (p: Promise<unknown>, ms = FONT_WAIT_MS): Promise<unknown> =>
  Promise.race([p, new Promise((resolve) => setTimeout(resolve, ms))]);

/** Fonts registered for this session from drawings: family → bytes. */
const sessionFonts = new Map<string, { blob: Blob; label: string; sha256?: string }>();

const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'math', 'emoji', 'fangsong']);

export { firstFamily };

/** The app's own stacks (bundled or system): they are always "here". */
function isAppStack(stack: string): boolean {
  return BUILTIN_FONTS.some((f) => f.family === stack) || SYSTEM_FONTS.some((f) => f.family === stack);
}

let probe: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
const SAMPLE = 'mmmmmmmmmmlli1WQ@#';

/** Whether the system has a font by this name (metrics differ from the generic fallbacks). */
function systemHas(name: string): boolean {
  probe ??= typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(8, 8).getContext('2d') : document.createElement('canvas').getContext('2d');
  if (!probe) return true;
  const q = `"${name.replace(/"/g, '')}"`;
  for (const generic of ['monospace', 'serif', 'sans-serif']) {
    probe.font = `72px ${generic}`;
    const base = probe.measureText(SAMPLE).width;
    probe.font = `72px ${q}, ${generic}`;
    if (probe.measureText(SAMPLE).width !== base) return true;
  }
  return false;
}

const missingCache = new Map<string, boolean>();
if (typeof document !== 'undefined' && document.fonts) {
  document.fonts.addEventListener?.('loadingdone', () => missingCache.clear());
}

/**
 * Whether a text's font is missing here: not one of the app's stacks, not a
 * registered font face that loaded, and not a font the system has.
 */
export function fontMissing(stack: string): boolean {
  if (!stack || isAppStack(stack)) return false;
  const hit = missingCache.get(stack);
  if (hit !== undefined) return hit;
  const name = firstFamily(stack);
  let missing: boolean;
  if (!name || GENERIC.has(name.toLowerCase())) missing = false;
  else {
    const faces = [...(document.fonts as unknown as Iterable<FontFace>)].filter((f) => firstFamily(f.family) === name);
    if (faces.some((f) => f.status === 'loaded' || f.status === 'loading' || f.status === 'unloaded')) missing = false;
    else missing = !systemHas(name);
  }
  missingCache.set(stack, missing);
  return missing;
}

/** The fonts a save stores for these text families. */
export function fontsForSave(families: readonly string[], embed: boolean): { assets?: StoredAsset[]; links?: StoredFontLink[] } {
  if (!embed) return {};
  const assets: StoredAsset[] = [];
  const links: StoredFontLink[] = [];
  for (const family of [...new Set(families)].sort()) {
    if (isAppStack(family)) continue;
    const lib = libraryFont(family);
    const bytes = libraryFontBytes(family);
    if (lib && bytes) {
      assets.push({ kind: 'font', id: family, name: lib.label, data: bytes.blob, ...(bytes.sha256 ? { sha256: bytes.sha256 } : {}) });
      continue;
    }
    if (lib?.kind === 'css' && lib.url && isAllowedLink(lib.url)) {
      links.push({ family, label: lib.label, url: lib.url });
      continue;
    }
    const s = sessionFonts.get(family);
    if (s) assets.push({ kind: 'font', id: family, name: s.label, data: s.blob, ...(s.sha256 ? { sha256: s.sha256 } : {}) });
  }
  return { ...(assets.length ? { assets } : {}), ...(links.length ? { links } : {}) };
}

function isAllowedLink(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname === 'fonts.googleapis.com';
  } catch {
    return false;
  }
}

/** A family name usable as a FontFace family (letters, digits, - and _). */
const SAFE_FAMILY = /^[A-Za-z0-9_-]{1,120}$/;

/**
 * Make a drawing's fonts available before it draws. Returns the renames to
 * apply to its text (a font here under the same name but different bytes).
 */
export async function registerDrawingFonts(
  assets: readonly StoredAsset[] | undefined,
  links: readonly StoredFontLink[] | undefined,
): Promise<Map<string, string>> {
  const renames = new Map<string, string>();
  await within(fontsRegistered);
  const loads: Promise<unknown>[] = [];
  for (const a of assets ?? []) {
    if (a.kind !== 'font' || !SAFE_FAMILY.test(a.id)) continue;
    try {
      const sha = a.sha256 ?? (await sha256Hex(a.data));
      const here = libraryFontBytes(a.id) ?? sessionFonts.get(a.id);
      let family = a.id;
      if (here || libraryFont(a.id)) {
        const hereSha = here?.sha256 ?? (here ? await sha256Hex(here.blob) : undefined);
        if (!sha || !hereSha || hereSha === sha) continue; // the same font is here
        family = `${a.id}--${sha.slice(0, 8)}`;
        renames.set(a.id, family);
        if (sessionFonts.has(family)) continue;
      }
      const face = new FontFace(family, await a.data.arrayBuffer());
      document.fonts.add(face);
      sessionFonts.set(family, { blob: a.data, label: a.name ?? a.id, ...(sha ? { sha256: sha } : {}) });
      loads.push(face.load().catch(() => document.fonts.delete(face)));
    } catch (err) {
      console.warn('[fonts] could not use the drawing’s font', a.id, err);
    }
  }
  for (const l of links ?? []) {
    if (libraryFont(l.family) || !isAllowedLink(l.url)) continue;
    if (document.querySelector(`link[data-hp-font="${CSS.escape(l.family)}"]`)) continue;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = l.url;
    link.dataset.hpFont = l.family;
    loads.push(new Promise((resolve) => {
      link.onload = link.onerror = () => resolve(document.fonts.load(`16px ${l.family}`).catch(() => undefined));
      setTimeout(resolve, 5000);
    }));
    document.head.appendChild(link);
  }
  await within(Promise.all(loads));
  missingCache.clear();
  return renames;
}

/** The session's fonts from drawings, for the font picker ("In this drawing"). */
export function sessionFontOptions(): { label: string; family: string }[] {
  return [...sessionFonts].map(([family, f]) => ({ label: f.label, family }));
}
setDrawingFontsSource(sessionFontOptions);

/** The bytes of a font that came with an open drawing (by family name), or null. */
export function sessionFontBlob(name: string): Blob | null {
  return sessionFonts.get(name)?.blob ?? null;
}

/**
 * Load the faces a drawing's text needs before it draws (bundled faces load
 * on demand; a redraw before they arrive would use the fallback).
 */
export async function loadTextFonts(specs: readonly { fontFamily: string; fontSizePx: number; bold?: boolean; italic?: boolean; text?: string; runs?: { fontFamily?: string; bold?: boolean; italic?: boolean; text?: string }[] }[]): Promise<void> {
  const jobs = new Map<string, string>();
  const add = (family: string, bold: boolean | undefined, italic: boolean | undefined, text: string) => {
    const key = `${italic ? 'italic ' : ''}${bold ? '700 ' : '400 '}16px ${family}`;
    jobs.set(key, (jobs.get(key) ?? '') + text);
  };
  for (const s of specs) {
    add(s.fontFamily, s.bold, s.italic, s.text ?? '');
    for (const r of s.runs ?? []) add(r.fontFamily ?? s.fontFamily, r.bold ?? s.bold, r.italic ?? s.italic, r.text ?? '');
  }
  await within(Promise.all([...jobs].map(([font, text]) => document.fonts.load(font, text || 'A').catch(() => undefined))));
  missingCache.clear();
}

/** Apply `renames` to text specs and their runs (in place on fresh copies). */
export function renameFonts<T extends { fontFamily?: string; runs?: { fontFamily?: string }[] }>(texts: T[] | undefined, renames: Map<string, string>): T[] | undefined {
  if (!texts || renames.size === 0) return texts;
  return texts.map((t) => ({
    ...t,
    ...(t.fontFamily && renames.has(t.fontFamily) ? { fontFamily: renames.get(t.fontFamily) } : {}),
    ...(t.runs ? { runs: t.runs.map((r) => (r.fontFamily && renames.has(r.fontFamily) ? { ...r, fontFamily: renames.get(r.fontFamily) } : r)) } : {}),
  }));
}

type WithTexts = { texts?: import('../engine/text/text-renderer').TextSpec[]; children?: unknown[] };

/** Every text object in decoded layers (groups walked). */
export function layerTexts(nodes: readonly WithTexts[]): import('../engine/text/text-renderer').TextSpec[] {
  return nodes.flatMap((n) => [...(n.texts ?? []), ...layerTexts((n.children ?? []) as WithTexts[])]);
}

/** Apply font renames (a drawing's font that clashes with one here) to decoded layers. */
export function renameLayerFonts<T extends WithTexts>(nodes: T[], renames: Map<string, string>): T[] {
  if (renames.size === 0) return nodes;
  return nodes.map((n) => ({
    ...n,
    ...(n.texts ? { texts: renameFonts(n.texts, renames) } : {}),
    ...(n.children ? { children: renameLayerFonts(n.children as T[], renames) } : {}),
  }));
}

// ── The per-drawing switch (Document properties) ─────────────────────────────

const [embedOn, setEmbedOn] = createSignal(true);
let embedHandler: ((on: boolean) => void) | null = null;

/** Whether the open drawing carries its fonts (`meta.embedFonts !== false`). */
export const embedFontsOn = embedOn;

/** The open canvas owns the switch: it shows `on` and saves changes through `onChange`. */
export function bindEmbedFonts(on: boolean, onChange: ((on: boolean) => void) | null): void {
  setEmbedOn(on);
  embedHandler = onChange;
}

/** Turn carrying fonts on or off for the open drawing. */
export function setEmbedFonts(on: boolean): void {
  setEmbedOn(on);
  embedHandler?.(on);
}
