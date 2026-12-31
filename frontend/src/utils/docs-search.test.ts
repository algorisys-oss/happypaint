import { describe, expect, test } from 'bun:test';
import { type DocsEntry, foldDocs, markRanges, searchDocs, snippet } from './docs-search';

const entry = (title: string, text = '', crumb = ''): DocsEntry => ({ title, text, crumb });
const titles = (es: DocsEntry[], q: string) => searchDocs(es, q).map((h) => h.entry.title);

describe('searching the manual', () => {
  test('every word must be there, in any order, ignoring case and accents', () => {
    const es = [entry('Onion skins', 'Ghost the café frames'), entry('Frames', 'Hold')];
    expect(titles(es, 'CAFE onion')).toEqual(['Onion skins']);
    expect(titles(es, 'onion hold')).toEqual([]);
    expect(titles(es, '   ')).toEqual([]);
  });

  test('titles first, then headings, then text; whole words before parts', () => {
    const es = [
      entry('File menu', 'opens a pen drawing'),
      entry('Smoothing', 'steady', 'Pen'),
      entry('Pencil'),
      entry('Pen'),
      entry('Open'),
    ];
    expect(titles(es, 'pen')).toEqual(['Pen', 'Pencil', 'Open', 'Smoothing', 'File menu']);
  });

  test('words can be split over the heading, the title and the text', () => {
    const es = [entry('Pivot', 'turns about this point', 'Animation')];
    expect(titles(es, 'animation pivot turns')).toEqual(['Pivot']);
  });

  test('a shortcut is found however it is spaced or named', () => {
    const es = [entry('Ctrl/⌘ + Shift + Z', 'Redo'), entry('Undo', 'Ctrl/Cmd + Z')];
    expect(titles(es, 'ctrl+shift+z')).toEqual(['Ctrl/⌘ + Shift + Z']);
    expect(titles(es, 'Ctrl + Z')).toEqual(['Undo']);
  });

  test('punctuation in a query is text, not a pattern', () => {
    expect(titles([entry('? '), entry('[ / ]')], '[')).toEqual(['[ / ]']);
    expect(titles([entry('a.b'), entry('axb')], 'a.b')).toEqual(['a.b']);
    expect(foldDocs('frame’s “hold”')).toBe('frame\'s "hold"');
  });
});

describe('showing a match', () => {
  test('marks point into the original text, accents and all', () => {
    const t = 'Um café e outro CAFÉ';
    expect(markRanges(t, 'cafe').map(([a, b]) => t.slice(a, b))).toEqual(['café', 'CAFÉ']);
    const e = '😀 pen Pencil open';
    expect(markRanges(e, 'pen').map(([a, b]) => e.slice(a, b))).toEqual(['pen', 'Pen']);
    expect(markRanges('open', 'pen')).toEqual([[1, 4]]);
    expect(markRanges('pens', 'pe pen')).toEqual([[0, 3]]);
  });

  test('the snippet is cut round the match, at words', () => {
    const t = `${'before '.repeat(40)}needle ${'after '.repeat(40)}`;
    const s = snippet(t, 'needle', 100);
    expect(s).toContain('needle');
    expect(s.length).toBeLessThan(110);
    expect(s).toMatch(/^… before.*after …$/);
    expect(snippet('short text', 'x')).toBe('short text');
  });
});
