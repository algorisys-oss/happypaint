/**
 * font-face-css — read a web-font stylesheet (Google Fonts and the like) to
 * find the font *file* for a weight and style, so Create Outlines can read
 * the real glyph shapes (engine/text/font-source.ts).
 *
 * Google serves one `@font-face` per weight × style × unicode subset; the
 * file to take is the one whose weight is nearest the one asked for, in the
 * asked style, whose `unicode-range` covers the most of the text.
 */

export interface FontFaceRule {
  family: string;
  /** 100..900; a range "300 700" (variable font) keeps both ends. */
  weight: [number, number];
  style: 'normal' | 'italic';
  url: string;
  /** Code-point ranges; empty = everything. */
  ranges: [number, number][];
}

const unquote = (s: string) => s.trim().replace(/^['"]|['"]$/g, '');

/** Every `@font-face` rule with a usable `url(...)`. */
export function parseFontFaceCss(css: string, base?: string): FontFaceRule[] {
  const out: FontFaceRule[] = [];
  const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of noComments.matchAll(/@font-face\s*\{([^}]*)\}/gi)) {
    const body = m[1];
    const prop = (name: string) => new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`, 'i').exec(body)?.[1]?.trim();
    const family = unquote(prop('font-family') ?? '');
    const src = prop('src') ?? '';
    // Prefer woff2, then any url.
    const urls = [...src.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)\s*(?:format\(\s*['"]?([\w-]+)['"]?\s*\))?/gi)].map((u) => ({ url: u[2], format: (u[3] ?? '').toLowerCase() }));
    const pick = urls.find((u) => u.format === 'woff2') ?? urls[0];
    if (!family || !pick) continue;
    let url = pick.url;
    try {
      url = new URL(pick.url, base).href;
    } catch {
      /* keep as written */
    }
    const w = (prop('font-weight') ?? '400').split(/\s+/).map((v) => (v === 'bold' ? 700 : v === 'normal' ? 400 : Number(v)));
    const weight: [number, number] = [w[0] || 400, w[1] || w[0] || 400];
    const style = /italic|oblique/i.test(prop('font-style') ?? '') ? 'italic' : 'normal';
    const ranges: [number, number][] = [];
    for (const r of (prop('unicode-range') ?? '').split(',')) {
      const t = r.trim().replace(/^U\+/i, '');
      if (!t) continue;
      if (t.includes('?')) {
        ranges.push([parseInt(t.replace(/\?/g, '0'), 16), parseInt(t.replace(/\?/g, 'F'), 16)]);
      } else {
        const [a, b] = t.split('-').map((x) => parseInt(x, 16));
        if (Number.isFinite(a)) ranges.push([a, Number.isFinite(b) ? b : a]);
      }
    }
    out.push({ family, weight, style, url, ranges });
  }
  return out;
}

/** How far a face's weight is from `want` (0 inside a variable range). */
function weightDistance(f: FontFaceRule, want: number): number {
  if (want >= f.weight[0] && want <= f.weight[1]) return 0;
  return Math.min(Math.abs(want - f.weight[0]), Math.abs(want - f.weight[1]));
}

/** Code points of `text` a face covers. */
function coverage(f: FontFaceRule, text: string): number {
  if (!f.ranges.length) return text.length;
  let n = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (f.ranges.some(([a, b]) => cp >= a && cp <= b)) n++;
  }
  return n;
}

/**
 * The faces to use for `text` in this weight and style: the nearest weight
 * in the right style (falling back to the other style), then every subset of
 * it that covers part of the text, most-covering first. Empty if none.
 */
export function pickFaces(faces: readonly FontFaceRule[], bold: boolean, italic: boolean, text: string): FontFaceRule[] {
  const want = bold ? 700 : 400;
  const style = italic ? 'italic' : 'normal';
  const inStyle = faces.filter((f) => f.style === style);
  const pool = inStyle.length ? inStyle : faces;
  if (!pool.length) return [];
  const best = Math.min(...pool.map((f) => weightDistance(f, want)));
  return pool
    .filter((f) => weightDistance(f, want) === best)
    .map((f) => ({ f, n: coverage(f, text) }))
    .filter((e) => e.n > 0)
    .sort((a, b) => b.n - a.n)
    .map((e) => e.f);
}

/** Does this pick match the weight and style exactly (no synthesis needed)? */
export function exactStyle(f: FontFaceRule, bold: boolean, italic: boolean): boolean {
  return weightDistance(f, bold ? 700 : 400) === 0 && f.style === (italic ? 'italic' : 'normal');
}
