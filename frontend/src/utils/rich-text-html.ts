import type { TextStyleRun } from '../engine/text/text-renderer';

/**
 * rich-text-html — DOM ↔ TextStyleRun[] for the contenteditable text editor
 * (rich-text P2, docs/rich-text-spec.md; adapted from yappy's
 * rich-text-utils, minus lists). The editor keeps line breaks as <br> (Enter
 * is intercepted to insertLineBreak), so blocks never appear.
 *
 * Runs carry only the fields that DIFFER from the object's base style — an
 * edit with uniform styling collapses to `runs: undefined` and the object
 * stays on the classic whole-object path.
 */

/** The object-level style runs diff against. */
export interface RunBaseStyle {
  bold: boolean;
  italic: boolean;
  color: string;
  fontSizePx: number;
  fontFamily: string;
}

const escapeHtml = (t: string): string =>
  t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** '#rgb'/'#rrggbb'/'rgb(a)' → '#rrggbb' (lowercase); other formats pass through. */
export function normalizeColor(c: string): string {
  const s = c.trim().toLowerCase();
  const hex3 = /^#([0-9a-f]{3})$/.exec(s);
  if (hex3) return `#${hex3[1].split('').map((ch) => ch + ch).join('')}`;
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(s);
  if (rgb) {
    const h = (n: string) => Math.min(255, Number(n)).toString(16).padStart(2, '0');
    return `#${h(rgb[1])}${h(rgb[2])}${h(rgb[3])}`;
  }
  return s;
}

/** Same family modulo quotes/whitespace (computed styles add quotes). */
function sameFamily(a: string, b: string): boolean {
  const norm = (f: string) => f.replace(/["']/g, '').replace(/\s*,\s*/g, ',').trim().toLowerCase();
  return norm(a) === norm(b);
}

/**
 * Runs → editor HTML. Sizes are written relative to the editor root via `em`
 * (run px ÷ base px), so the markup is viewport-zoom independent.
 */
export function runsToHtml(runs: TextStyleRun[], base: RunBaseStyle): string {
  let html = '';
  for (const run of runs) {
    const styles: string[] = [];
    if (run.bold !== undefined && run.bold !== base.bold) styles.push(`font-weight:${run.bold ? 700 : 400}`);
    if (run.italic !== undefined && run.italic !== base.italic)
      styles.push(`font-style:${run.italic ? 'italic' : 'normal'}`);
    const deco: string[] = [];
    if (run.underline) deco.push('underline');
    if (run.strikethrough) deco.push('line-through');
    if (deco.length) styles.push(`text-decoration:${deco.join(' ')}`);
    if (run.color && normalizeColor(run.color) !== normalizeColor(base.color)) styles.push(`color:${run.color}`);
    if (run.fontSizePx !== undefined && run.fontSizePx !== base.fontSizePx)
      styles.push(`font-size:${run.fontSizePx / base.fontSizePx}em`);
    if (run.fontFamily && !sameFamily(run.fontFamily, base.fontFamily)) styles.push(`font-family:${run.fontFamily}`);
    const content = escapeHtml(run.text).replace(/\n/g, '<br>');
    html += styles.length ? `<span style="${styles.join(';')}">${content}</span>` : content;
  }
  return html;
}

/** Plain text → editor HTML (escape + <br>). */
export function plainToHtml(text: string): string {
  return escapeHtml(text).replace(/\n/g, '<br>');
}

/** Ancestor scan (root-exclusive) for properties that don't compute-inherit. */
function ancestorFlags(node: Node, root: HTMLElement): { underline: boolean; strikethrough: boolean } {
  let underline = false;
  let strikethrough = false;
  for (let el = node.parentElement; el && el !== root; el = el.parentElement) {
    const tag = el.tagName;
    const td = el.style.textDecoration + ' ' + el.style.textDecorationLine;
    if (tag === 'U' || td.includes('underline')) underline = true;
    if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL' || td.includes('line-through')) strikethrough = true;
  }
  return { underline, strikethrough };
}

/**
 * Editor DOM → runs + plain text. Colour/size/family come from computed
 * style (resolving nested `em` sizing exactly); the root's own computed
 * font-size anchors the doc-px conversion, so viewport zoom cancels out.
 * Returns `runs: undefined` when every character matches the base style.
 */
export function htmlToRuns(
  root: HTMLElement,
  base: RunBaseStyle,
): { runs: TextStyleRun[] | undefined; text: string } {
  const rootSize = parseFloat(getComputedStyle(root).fontSize) || 1;
  const runs: TextStyleRun[] = [];
  const push = (run: TextStyleRun) => {
    const prev = runs[runs.length - 1];
    const sameStyle = (a: TextStyleRun, b: TextStyleRun) =>
      a.bold === b.bold &&
      a.italic === b.italic &&
      a.underline === b.underline &&
      a.strikethrough === b.strikethrough &&
      a.color === b.color &&
      a.fontSizePx === b.fontSizePx &&
      a.fontFamily === b.fontFamily;
    if (prev && sameStyle(prev, run)) prev.text += run.text;
    else runs.push(run);
  };

  const walk = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? '';
      if (!text) return;
      const parent = node.parentElement ?? root;
      const cs = getComputedStyle(parent);
      const run: TextStyleRun = { text };
      const bold = (parseInt(cs.fontWeight, 10) || 400) >= 600;
      if (bold !== base.bold) run.bold = bold;
      const italic = cs.fontStyle.includes('italic') || cs.fontStyle.includes('oblique');
      if (italic !== base.italic) run.italic = italic;
      const flags = ancestorFlags(node, root);
      if (flags.underline) run.underline = true;
      if (flags.strikethrough) run.strikethrough = true;
      const color = normalizeColor(cs.color);
      if (color !== normalizeColor(base.color)) run.color = color;
      const sizePx = (parseFloat(cs.fontSize) / rootSize) * base.fontSizePx;
      if (Math.abs(sizePx - base.fontSizePx) > 0.1) run.fontSizePx = Math.round(sizePx * 100) / 100;
      if (!sameFamily(cs.fontFamily, base.fontFamily)) run.fontFamily = cs.fontFamily.replace(/["']/g, '');
      push(run);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    if (el.tagName === 'BR') {
      push({ text: '\n' });
      return;
    }
    // Blocks the browser may still create (paste, etc.): break line before a
    // non-first block sibling.
    const isBlock = el.tagName === 'DIV' || el.tagName === 'P';
    if (isBlock && el.previousSibling) push({ text: '\n' });
    for (const child of Array.from(el.childNodes)) walk(child);
  };
  for (const child of Array.from(root.childNodes)) walk(child);

  const text = runs.map((r) => r.text).join('');
  const anyStyle = runs.some(
    (r) =>
      r.bold !== undefined ||
      r.italic !== undefined ||
      r.underline ||
      r.strikethrough ||
      r.color !== undefined ||
      r.fontSizePx !== undefined ||
      r.fontFamily !== undefined,
  );
  return { runs: anyStyle ? runs : undefined, text };
}
