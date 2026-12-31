/**
 * docs-search — search inside the manual (v0.272.4).
 *
 * The manual is served twice: as the app's `/docs` route, and as a static page
 * at `/docs/` that carries no app code. Both run THIS module (the prerender
 * script bundles it to `public/docs/search.js`), so it uses no framework and
 * reads the page itself: there is no second copy of the text to keep in step.
 *
 * The matching half is pure; `mountDocsSearch` wires it to the search box.
 */

/** Lower case, no accents, and one way to write a shortcut: "Ctrl + Z",
 *  "ctrl+z" and "Ctrl/⌘ + Z" all contain "ctrl+z". Curly quotes are straight. */
export function foldDocs(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/ctrl\/(?:cmd|⌘)/g, 'ctrl')
    .replace(/\s*\+\s*/g, '+')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface DocsEntry {
  /** The setting, tool or heading this passage is about. */
  title: string;
  /** Where it sits: "Animation" or "Vector shapes › Shape Builder". */
  crumb: string;
  text: string;
}

export interface DocsHit<T extends DocsEntry> {
  entry: T;
  score: number;
}

/** How well `word` fits `text`: a whole word, a word's start, inside one, none. */
function fit(text: string, word: string): number {
  let best = 0;
  for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + 1)) {
    const starts = i === 0 || !/[\p{L}\p{N}]/u.test(text[i - 1]);
    const ends = !/[\p{L}\p{N}]/u.test(text[i + word.length] ?? ' ');
    best = Math.max(best, starts ? (ends ? 3 : 2) : 1);
    if (best === 3) break;
  }
  return best;
}

/**
 * The passages holding every word of `query`, best first. A word in the title
 * counts most, then the heading above, then the text; a whole word beats part
 * of one ("pen" is not first found in "opens"). Ties keep the manual's order.
 */
export function searchDocs<T extends DocsEntry>(entries: readonly T[], query: string): DocsHit<T>[] {
  const phrase = foldDocs(query);
  const words = phrase.split(' ').filter(Boolean);
  if (!words.length) return [];
  const hits: DocsHit<T>[] = [];
  for (const entry of entries) {
    const title = foldDocs(entry.title);
    const crumb = foldDocs(entry.crumb);
    const text = foldDocs(entry.text);
    let score = 0;
    const all = words.every((w) => {
      const s = Math.max(fit(title, w) * 10, fit(crumb, w) * 3, fit(text, w) * 2);
      score += s;
      return s > 0;
    });
    if (!all) continue;
    if (title === phrase) score += 60;
    else if (fit(title, phrase) >= 2) score += 25;
    else if (words.length > 1 && fit(text, phrase) >= 2) score += 12;
    hits.push({ entry, score });
  }
  return hits.sort((a, b) => b.score - a.score);
}

/** About `length` characters of `text` around the first query word in it. */
export function snippet(text: string, query: string, length = 150): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= length) return clean;
  const at = markRanges(clean, query)[0]?.[0] ?? 0;
  let from = Math.max(0, Math.min(at - Math.floor(length / 3), clean.length - length));
  if (from > 0) from = clean.indexOf(' ', from) + 1 || from;
  let to = Math.min(clean.length, from + length);
  if (to < clean.length) to = Math.max(clean.lastIndexOf(' ', to), from + 1);
  return `${from > 0 ? '… ' : ''}${clean.slice(from, to)}${to < clean.length ? ' …' : ''}`;
}

/** Where the query's words sit in `text`, as [start, end) pairs in order. */
export function markRanges(text: string, query: string): [number, number][] {
  // Fold letter by letter, so positions still point into the original text.
  let folded = '';
  const at: number[] = [];
  [...text].reduce((i, ch) => {
    const f = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[‘’]/, "'");
    for (let k = 0; k < f.length; k++) at.push(i);
    folded += f;
    return i + ch.length;
  }, 0);
  at.push(text.length);
  const found: [number, number][] = [];
  // Shortcuts are written with spaces round the plus: mark their parts.
  for (const w of new Set(foldDocs(query).split(/[ +]/).filter(Boolean))) {
    const starts: number[] = [];
    for (let i = folded.indexOf(w); i >= 0; i = folded.indexOf(w, i + w.length)) starts.push(i);
    const atWord = starts.filter((i) => i === 0 || !/[\p{L}\p{N}]/u.test(folded[i - 1]));
    for (const i of atWord.length ? atWord : starts) found.push([at[i], at[i + w.length]]);
  }
  found.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const out: [number, number][] = [];
  for (const r of found) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else out.push([...r]);
  }
  return out;
}

// ── The page ──

interface PageEntry extends DocsEntry {
  el: HTMLElement;
}

const UNITS = 'h2, h3, p, li, tr, figcaption, pre';
const MAX_SHOWN = 40;

/** Every passage of the manual: a heading, a table row, a bullet, a paragraph. */
function readPage(root: HTMLElement): PageEntry[] {
  const out: PageEntry[] = [];
  for (const section of root.querySelectorAll<HTMLElement>('.docs__body section')) {
    const h2 = section.querySelector('h2')?.textContent?.trim() ?? '';
    let h3 = '';
    for (const el of section.querySelectorAll<HTMLElement>(UNITS)) {
      if (el.parentElement?.closest('p, li, tr, figcaption, pre')) continue; // part of its parent
      const text = el.textContent?.trim() ?? '';
      if (!text) continue;
      if (el.tagName === 'H2' || el.tagName === 'H3') {
        h3 = el.tagName === 'H3' ? text : '';
        out.push({ title: text, crumb: h3 ? h2 : '', text: '', el });
        continue;
      }
      const key = el.querySelector<HTMLElement>('.docs__k');
      const lead = el.querySelector('strong');
      const leads = !!lead && text.startsWith(lead.textContent?.trim() || '\0');
      const title = key?.textContent?.trim() ?? (leads ? lead!.textContent!.trim().replace(/:$/, '') : '');
      const body = title && text.startsWith(title) ? text.slice(title.length).replace(/^[\s:—–-]+/, '') : text;
      out.push({ title, crumb: h3 ? `${h2} › ${h3}` : h2, text: body, el });
    }
  }
  return out;
}

/** `text` with the query's words in <mark>. Text nodes only, never HTML. */
function marked(text: string, query: string): DocumentFragment {
  const frag = document.createDocumentFragment();
  let from = 0;
  for (const [a, b] of markRanges(text, query)) {
    frag.append(text.slice(from, a));
    const m = document.createElement('mark');
    m.textContent = text.slice(a, b);
    frag.append(m);
    from = b;
  }
  frag.append(text.slice(from));
  return frag;
}

/** Wire the search box inside `root` (the `main.docs`). Returns a cleanup. */
export function mountDocsSearch(root: HTMLElement): () => void {
  const box = root.querySelector<HTMLElement>('.docs__search');
  const input = box?.querySelector<HTMLInputElement>('input');
  const clear = box?.querySelector<HTMLButtonElement>('.docs__search-clear');
  const panel = box?.querySelector<HTMLElement>('.docs__results');
  const count = box?.querySelector<HTMLElement>('.docs__results-count');
  const list = box?.querySelector<HTMLElement>('[role="listbox"]');
  if (!box || !input || !clear || !panel || !count || !list) return () => {};
  box.hidden = false; // hidden in the static page until its script runs

  let entries: PageEntry[] | null = null;
  let shown: PageEntry[] = [];
  let picked = -1;
  let stopSettling = (): void => {};
  const off = new AbortController();
  const on = { signal: off.signal };

  const setOpen = (open: boolean): void => {
    panel.hidden = !open;
    input.setAttribute('aria-expanded', String(open));
    if (!open) input.removeAttribute('aria-activedescendant');
  };
  const pick = (i: number): void => {
    picked = i;
    [...list.children].forEach((li, k) => {
      li.setAttribute('aria-selected', String(k === i));
      if (k === i) li.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    });
    if (i >= 0) input.setAttribute('aria-activedescendant', `docs-hit-${i}`);
    else input.removeAttribute('aria-activedescendant');
  };
  const render = (): void => {
    const q = input.value;
    clear.hidden = !q;
    if (!foldDocs(q)) {
      setOpen(false);
      return;
    }
    entries ??= readPage(root);
    const hits = searchDocs(entries, q);
    shown = hits.slice(0, MAX_SHOWN).map((h) => h.entry);
    count.textContent = !hits.length
      ? 'Nothing found. Try fewer or shorter words.'
      : hits.length > MAX_SHOWN
        ? `Best ${MAX_SHOWN} of ${hits.length} results`
        : `${hits.length} result${hits.length === 1 ? '' : 's'}`;
    list.replaceChildren(
      ...shown.map((e, i) => {
        const li = document.createElement('li');
        li.id = `docs-hit-${i}`;
        li.className = 'docs__hit';
        li.setAttribute('role', 'option');
        const part = (cls: string, text: string): void => {
          if (!text) return;
          const s = document.createElement('span');
          s.className = cls;
          s.append(marked(text, q));
          li.append(s);
        };
        part('docs__hit-crumb', e.crumb);
        part('docs__hit-title', e.title);
        part('docs__hit-text', snippet(e.text, q));
        return li;
      }),
    );
    panel.scrollTop = 0;
    setOpen(true);
    pick(shown.length ? 0 : -1);
  };

  /** Bring `el` under the search box and keep it there while screenshots above
   *  it load and push it down, until the reader moves the page themselves. */
  const goTo = (el: HTMLElement): void => {
    stopSettling();
    const align = (): void => el.scrollIntoView({ block: 'start', behavior: 'instant' });
    align();
    const done = new AbortController();
    const watch = new ResizeObserver(align);
    watch.observe(root.querySelector('.docs__body') ?? root);
    const timer = setTimeout(() => done.abort(), 2500);
    done.signal.addEventListener('abort', () => {
      watch.disconnect();
      clearTimeout(timer);
    });
    for (const type of ['wheel', 'pointerdown', 'touchstart', 'keydown']) {
      window.addEventListener(type, () => done.abort(), { signal: done.signal, passive: true });
    }
    stopSettling = () => done.abort();
  };
  const open = (i: number): void => {
    const e = shown[i];
    if (!e) return;
    setOpen(false);
    input.blur(); // puts a tablet's keyboard away
    goTo(e.el);
    e.el.classList.remove('docs__found');
    void e.el.offsetWidth; // restart the highlight when the same one is opened twice
    e.el.classList.add('docs__found');
    e.el.addEventListener('animationend', () => e.el.classList.remove('docs__found'), { once: true });
    e.el.tabIndex = -1; // reading and tabbing go on from here
    e.el.focus({ preventScroll: true });
  };

  input.addEventListener('input', render, on);
  input.addEventListener('focus', () => foldDocs(input.value) && panel.hidden && render(), on);
  input.addEventListener(
    'keydown',
    (e) => {
      if (e.isComposing) return;
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && shown.length && !panel.hidden) {
        e.preventDefault();
        pick((picked + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length);
      } else if (e.key === 'Enter' && !panel.hidden) {
        e.preventDefault();
        open(picked);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (!panel.hidden) setOpen(false);
        else if (input.value) {
          input.value = '';
          render();
        } else input.blur();
      }
    },
    on,
  );
  clear.addEventListener(
    'click',
    () => {
      input.value = '';
      render();
      input.focus();
    },
    on,
  );
  list.addEventListener(
    'click',
    (e) => {
      const li = (e.target as Element).closest('.docs__hit');
      if (li) open([...list.children].indexOf(li));
    },
    on,
  );
  document.addEventListener('pointerdown', (e) => !box.contains(e.target as Node) && setOpen(false), on);
  box.addEventListener('focusout', (e) => e.relatedTarget && !box.contains(e.relatedTarget as Node) && setOpen(false), on);
  // "/" or Ctrl/Cmd + K from anywhere on the page.
  document.addEventListener(
    'keydown',
    (e) => {
      const typing = (e.target as Element | null)?.closest?.('input, textarea, select, [contenteditable]');
      const slash = e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !typing;
      const chord = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k';
      if (!slash && !chord) return;
      e.preventDefault();
      input.focus();
      input.select();
    },
    on,
  );
  return () => {
    stopSettling();
    off.abort();
  };
}
