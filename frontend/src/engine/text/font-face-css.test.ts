import { describe, expect, test } from 'bun:test';
import { exactStyle, parseFontFaceCss, pickFaces } from './font-face-css';

// The shape of a Google Fonts stylesheet (two subsets, two weights, italic).
const CSS = `
/* latin-ext */
@font-face {
  font-family: 'Lobster Two';
  font-style: normal;
  font-weight: 400;
  font-display: swap;
  src: url(https://fonts.gstatic.com/s/x/ext400.woff2) format('woff2');
  unicode-range: U+0100-02BA, U+1E00-1EFF;
}
/* latin */
@font-face {
  font-family: 'Lobster Two';
  font-style: normal;
  font-weight: 400;
  src: url(https://fonts.gstatic.com/s/x/latin400.woff2) format('woff2');
  unicode-range: U+0000-00FF, U+0131, U+2000-206F;
}
@font-face {
  font-family: 'Lobster Two';
  font-style: normal;
  font-weight: 700;
  src: url(https://fonts.gstatic.com/s/x/latin700.woff2) format('woff2');
  unicode-range: U+0000-00FF;
}
@font-face {
  font-family: 'Lobster Two';
  font-style: italic;
  font-weight: 400;
  src: url("/fonts/italic.ttf") format("truetype"), url(/fonts/italic.woff2) format("woff2");
}
@font-face {
  font-family: Inter;
  font-style: normal;
  font-weight: 100 900;
  src: url(inter-var.woff2) format('woff2');
}`;

describe('parseFontFaceCss', () => {
  const faces = parseFontFaceCss(CSS, 'https://example.com/css/');
  test('reads family, weight, style, url and ranges', () => {
    expect(faces.length).toBe(5);
    expect(faces[1]).toMatchObject({ family: 'Lobster Two', weight: [400, 400], style: 'normal', url: 'https://fonts.gstatic.com/s/x/latin400.woff2' });
    expect(faces[1].ranges).toContainEqual([0x2000, 0x206f]);
    expect(faces[1].ranges).toContainEqual([0x131, 0x131]);
  });
  test('prefers woff2 and resolves relative urls', () => {
    expect(faces[3].url).toBe('https://example.com/fonts/italic.woff2');
    expect(faces[4]).toMatchObject({ family: 'Inter', weight: [100, 900], url: 'https://example.com/css/inter-var.woff2' });
  });
});

describe('pickFaces', () => {
  const faces = parseFontFaceCss(CSS).filter((f) => f.family === 'Lobster Two');
  test('the latin subset for latin text, bold when asked', () => {
    expect(pickFaces(faces, false, false, 'Hello')[0].url).toContain('latin400');
    expect(pickFaces(faces, true, false, 'Hello')[0].url).toContain('latin700');
  });
  test('text across subsets lists both, most-covering first', () => {
    const p = pickFaces(faces, false, false, 'Hello Ŵ');
    expect(p.map((f) => f.url.split('/').pop())).toEqual(['latin400.woff2', 'ext400.woff2']);
  });
  test('italic, and whether the style is exact', () => {
    const it = pickFaces(faces, true, true, 'Hi');
    expect(it[0].style).toBe('italic');
    expect(exactStyle(it[0], true, true)).toBe(false); // only a 400 italic: bold would be synthesized
    expect(exactStyle(pickFaces(faces, false, true, 'Hi')[0], false, true)).toBe(true);
  });
  test('a variable font covers any weight', () => {
    const inter = parseFontFaceCss(CSS).filter((f) => f.family === 'Inter');
    expect(exactStyle(pickFaces(inter, true, false, 'x')[0], true, false)).toBe(true);
  });
});
