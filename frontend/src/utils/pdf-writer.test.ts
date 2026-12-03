import { describe, expect, test } from 'bun:test';
import { buildPdf, rgbaToRgb } from './pdf-writer';

const latin1 = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');

async function inflate(b: Uint8Array): Promise<Uint8Array> {
  const s = new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

describe('pdf writer', () => {
  test('packs RGBA to RGB', () => {
    expect(Array.from(rgbaToRgb(new Uint8ClampedArray([1, 2, 3, 4, 5, 6, 7, 8]), 2, 1))).toEqual([1, 2, 3, 5, 6, 7]);
  });

  test('one page per image, with a valid cross-reference table', async () => {
    const red = new Uint8ClampedArray(4 * 3 * 2).fill(255);
    for (let i = 0; i < red.length; i += 4) { red[i + 1] = 0; red[i + 2] = 0; }
    const pdf = await buildPdf([
      { rgba: red, width: 3, height: 2, widthPt: 72, heightPt: 48 },
      { rgba: new Uint8ClampedArray(4 * 4).fill(0), width: 2, height: 2, widthPt: 144.5, heightPt: 144.5 },
    ], 'Cover (v2)');
    const text = latin1(pdf);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('/Count 2');
    expect(text).toContain('/MediaBox [0 0 72 48]');
    expect(text).toContain('/MediaBox [0 0 144.5 144.5]');
    expect(text).toContain('/Title (Cover \\(v2\\))');

    // startxref points at the xref table, and every entry at its object.
    const startxref = Number(text.match(/startxref\n(\d+)/)![1]);
    expect(text.slice(startxref, startxref + 4)).toBe('xref');
    const rows = text.slice(startxref).split('\n').slice(3, 3 + 9);
    rows.forEach((row, k) => {
      const off = Number(row.slice(0, 10));
      expect(text.slice(off, off + `${k + 1} 0 obj`.length)).toBe(`${k + 1} 0 obj`);
    });

    // The first image inflates back to the red pixels, and /Length is exact.
    const m = /\/Width 3 \/Height 2 [^>]*\/Length (\d+) >>\nstream\n/.exec(text)!;
    const start = m.index + m[0].length;
    const data = pdf.slice(start, start + Number(m[1]));
    expect(text.slice(start + Number(m[1]), start + Number(m[1]) + 10)).toBe('\nendstream');
    expect(Array.from(await inflate(data))).toEqual([255, 0, 0, 255, 0, 0, 255, 0, 0, 255, 0, 0, 255, 0, 0, 255, 0, 0]);
  });

  test('refuses an empty document', async () => {
    await expect(buildPdf([])).rejects.toThrow();
  });
});
