import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'fs';
import * as fontkit from 'fontkit';
import type { FontkitFont } from 'fontkit';
import { embeddable, glyphHex, pdfFontName, PdfFontSubset, subsetTag, toUnicodeCMap, widthsArray } from './pdf-font';

const WOFF2 = new URL('../../node_modules/@fontsource/dancing-script/files/dancing-script-latin-400-normal.woff2', import.meta.url);
const load = () => fontkit.create(new Uint8Array(readFileSync(WOFF2))) as FontkitFont;
const args = (g: { path: { commands: { args: number[] }[] } }) => g.path.commands.flatMap((c) => c.args);

describe('PdfFontSubset', () => {
  test('a WOFF2 subset parses, and its glyphs are the source glyphs', () => {
    const font = load();
    expect(embeddable(font)).toBe(true);
    const sub = new PdfFontSubset(font);
    expect(sub.cff).toBe(false);
    const run = font.layout('Hello, world');
    const ids = run.glyphs.map((g) => sub.include(g));
    const bytes = sub.encode();
    // Smaller than the whole font, and a real TrueType file.
    expect(bytes.length).toBeLessThan(readFileSync(WOFF2).length);
    const back = fontkit.create(bytes) as FontkitFont;
    run.glyphs.forEach((g, i) => {
      const b = back.getGlyph(ids[i]);
      expect(args(b)).toEqual(args(g));
      expect(b.advanceWidth).toBe(g.advanceWidth);
    });
    // The same glyph twice is one subset glyph; .notdef is id 0.
    expect(sub.include(run.glyphs[0])).toBe(ids[0]);
    expect(ids.every((id) => id > 0)).toBe(true);
    expect(sub.glyphs.get(ids[0])?.codePoints).toEqual([72]);
  });
});

describe('PDF font objects', () => {
  test('subset tags are six capitals, distinct per font', () => {
    expect(subsetTag(0)).toMatch(/^[A-Z]{6}$/);
    expect(subsetTag(0)).not.toBe(subsetTag(1));
  });
  test('font names keep only name-safe characters', () => {
    expect(pdfFontName('Dancing Script/Bold (1)')).toBe('DancingScriptBold1');
    expect(pdfFontName('')).toBe('Font');
  });
  test('glyph strings are 2-byte hex', () => {
    expect(glyphHex([1, 300])).toBe('<0001012C>');
  });
  test('ToUnicode maps a ligature to all its characters, astral as surrogates', () => {
    const cmap = toUnicodeCMap(
      new Map([
        [3, { codePoints: [0x66, 0x69] }],
        [1, { codePoints: [0x1f600] }],
        [2, { codePoints: [] }],
      ]),
    );
    expect(cmap).toContain('2 beginbfchar\n<0001> <D83DDE00>\n<0003> <00660069>\nendbfchar');
    expect(cmap).toContain('<0000> <FFFF>');
  });
  test('widths are advances in 1/1000 em, by subset id', () => {
    expect(widthsArray(new Map([[2, { advanceWidth: 1024 }], [1, { advanceWidth: 512 }]]), 2048)).toBe('[1 [250] 2 [500]]');
  });
});
