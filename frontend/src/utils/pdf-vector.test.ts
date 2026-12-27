import { describe, expect, test } from 'bun:test';
import { buildVectorPdf, pdfNum, type VectorPdfPage } from './pdf-vector';
import type { PathSpec, Subpath } from '../engine/stroke/bezier-path';

const rect = (x0: number, y0: number, x1: number, y1: number): Subpath => ({
  closed: true,
  anchors: [
    { x: x0, y: y0, kind: 'corner' },
    { x: x1, y: y0, kind: 'corner' },
    { x: x1, y: y1, kind: 'corner' },
    { x: x0, y: y1, kind: 'corner' },
  ],
});

/** Inflate every Flate stream so the operators can be read. */
async function text(pdf: Uint8Array): Promise<string> {
  const bin = new TextDecoder('latin1').decode(pdf);
  let out = bin;
  const re = /\/FlateDecode \/Length (\d+) >>\nstream\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(bin))) {
    const start = m.index + m[0].length;
    const bytes = pdf.slice(start, start + Number(m[1]));
    const ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
    out += '\n' + new TextDecoder('latin1').decode(await new Response(ds).arrayBuffer());
  }
  return out;
}

const page = (nodes: VectorPdfPage['nodes']): VectorPdfPage => ({ rect: { x: 100, y: 50, width: 200, height: 100 }, widthPt: 400, heightPt: 200, nodes });

describe('buildVectorPdf', () => {
  const red: PathSpec = { subpaths: [rect(110, 60, 210, 110)], fill: { color: [1, 0, 0], opacity: 1 } };

  test('the cross-reference table points at every object', async () => {
    const pdf = await buildVectorPdf([page([{ kind: 'vector', visible: true, opacity: 1, specs: [red] }])]);
    const s = new TextDecoder('latin1').decode(pdf);
    const xref = Number(/startxref\n(\d+)/.exec(s)![1]);
    expect(s.slice(xref, xref + 4)).toBe('xref');
    const entries = [...s.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((e) => Number(e[1]));
    entries.forEach((off, i) => expect(s.slice(off).startsWith(`${i + 1} 0 obj`)).toBe(true));
  });

  test('a filled rectangle: page points, y up, even-odd by default', async () => {
    const t = await text(await buildVectorPdf([page([{ kind: 'vector', visible: true, opacity: 1, specs: [red] }])]));
    // Doc (110, 60) → ((110−100)·2, 200 − (60−50)·2) = (20, 180).
    expect(t).toContain('20 180 m');
    expect(t).toContain('220 80 l');
    expect(t).toContain('1 0 0 rg');
    expect(t).toMatch(/\nh\nf\*\n/);
    const nz = await text(await buildVectorPdf([page([{ kind: 'vector', visible: true, opacity: 1, specs: [{ ...red, fillRule: 'nonzero' }] }])]));
    expect(nz).toMatch(/\nh\nf\nQ/);
  });

  test('a plain stroke carries width, cap, join and dashes in points', async () => {
    const stroked: PathSpec = {
      subpaths: [rect(110, 60, 210, 110)],
      stroke: { kind: 'plain', brushId: 'plain', size: 3, cap: 'butt', join: 'miter', miterLimit: 6, dash: [4, 2], color: [0, 0, 1], opacity: 0.5 },
    };
    const t = await text(await buildVectorPdf([page([{ kind: 'vector', visible: true, opacity: 1, specs: [stroked] }])]));
    expect(t).toContain('0 0 1 RG');
    expect(t).toContain('6 w');
    expect(t).toContain('0 J');
    expect(t).toContain('0 j');
    expect(t).toContain('[8 4] 0 d');
    expect(t).toContain('/CA 0.5');
  });

  test('a Multiply layer at half opacity is a transparency group', async () => {
    const t = await text(await buildVectorPdf([page([{ kind: 'vector', visible: true, opacity: 0.5, blendMode: 'multiply', specs: [red] }])]));
    expect(t).toContain('/BM /Multiply');
    expect(t).toContain('/ca 0.5 /CA 0.5');
    expect(t).toContain('/Subtype /Form');
    expect(t).toContain('/Group << /S /Transparency');
  });

  test('a shape with its own opacity and Screen blend is a transparency group (v0.260.0)', async () => {
    const t = await text(await buildVectorPdf([page([{ kind: 'vector', visible: true, opacity: 1, specs: [{ ...red, opacity: 0.25, blend: 'screen' }] }])]));
    expect(t).toContain('/BM /Screen');
    expect(t).toContain('/ca 0.25 /CA 0.25');
    expect(t).toContain('/Group << /S /Transparency');
    // Without them, the shape is drawn straight onto the page, as before.
    const plain = await text(await buildVectorPdf([page([{ kind: 'vector', visible: true, opacity: 1, specs: [red] }])]));
    expect(plain).not.toContain('/Subtype /Form');
  });

  test('a translucent line with a head is one transparency group, drawn opaque inside', async () => {
    const line: PathSpec = {
      subpaths: [{ closed: false, anchors: [{ x: 110, y: 80, kind: 'corner' }, { x: 210, y: 80, kind: 'corner' }] }],
      stroke: { kind: 'plain', brushId: 'plain', size: 4, color: [0, 0, 1], opacity: 0.5, endHead: { kind: 'triangle' } },
    };
    const t = await text(await buildVectorPdf([page([{ kind: 'vector', visible: true, opacity: 1, specs: [line] }])]));
    expect(t).toContain('/ca 0.5 /CA 0.5');
    expect(t).toContain('/Subtype /Form');
    // Neither the line nor the head carries its own alpha inside the group.
    expect(t.match(/\/Type \/ExtGState/g)?.length).toBe(1);
  });

  test('a gradient is a shading pattern; hidden layers are left out', async () => {
    const grad: PathSpec = {
      subpaths: [rect(110, 60, 210, 110)],
      fill: {
        color: [1, 0, 0],
        opacity: 1,
        gradient: { kind: 'linear', transform: { a: 100, b: 0, c: 0, d: 100, e: 110, f: 60 }, stops: [{ offset: 0, color: [1, 0, 0], opacity: 1 }, { offset: 1, color: [0, 0, 1], opacity: 1 }] },
      },
    };
    const t = await text(await buildVectorPdf([page([{ kind: 'vector', visible: true, opacity: 1, specs: [grad] }, { kind: 'vector', visible: false, opacity: 1, specs: [{ ...red, fill: { color: [0, 1, 0], opacity: 1 } }] }])]));
    expect(t).toContain('/ShadingType 2');
    expect(t).toContain('/Pattern cs');
    // Pattern matrix = page map ∘ gradient: a = 2·100, d = −2·100, e = 2·(110−100), f = 200 − 2·(60−50).
    expect(t).toContain('/Matrix [200 0 0 -200 20 180]');
    expect(t).not.toContain('0 1 0 rg');
  });

  test('stops of different opacity: a luminosity soft mask of the same gradient in grey', async () => {
    const fade: PathSpec = {
      subpaths: [rect(110, 60, 210, 110)],
      fill: { color: [1, 0, 0], opacity: 0.5, gradient: { kind: 'linear', transform: { a: 100, b: 0, c: 0, d: 100, e: 110, f: 60 }, stops: [{ offset: 0, color: [1, 0, 0], opacity: 1 }, { offset: 1, color: [1, 0, 0], opacity: 0 }] } },
    };
    const t = await text(await buildVectorPdf([page([{ kind: 'vector', visible: true, opacity: 1, specs: [fade] }])]));
    expect(t).toContain('/S /Luminosity');
    expect(t).toContain('/ColorSpace /DeviceGray');
    // The grey ramp is the stops' opacity × the fill's: 0.5 → 0.
    expect(t).toContain('/C0 [0.5] /C1 [0]');
  });

  test('an image with transparency gets a soft mask and lands on its rect', async () => {
    const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 128]);
    const t = await text(await buildVectorPdf([page([{ kind: 'image', visible: true, opacity: 1, raster: { x: 100, y: 50, width: 200, height: 100, pxWidth: 2, pxHeight: 1, rgba } }])]));
    expect(t).toContain('/SMask');
    expect(t).toContain('400 0 0 200 0 0 cm');
  });

  test('numbers stay plain', () => {
    expect(pdfNum(1e-9)).toBe('0');
    expect(pdfNum(-0.00001)).toBe('0');
    expect(pdfNum(12.345678)).toBe('12.3457');
  });
});

describe('buildVectorPdf: live text', () => {
  test('glyphs are shown from an embedded subset font, with ToUnicode, and the sRGB output intent is in the catalog', async () => {
    const { readFileSync } = await import('fs');
    const fontkit = await import('fontkit');
    const font = fontkit.create(
      new Uint8Array(readFileSync(new URL('../../node_modules/@fontsource/dancing-script/files/dancing-script-latin-400-normal.woff2', import.meta.url))),
    ) as import('fontkit').FontkitFont;
    const red: PathSpec = { subpaths: [rect(110, 60, 210, 110)], fill: { color: [1, 0, 0], opacity: 1 } };
    const run = font.layout('Hi');
    // 20 px em at doc (120, 80), (130, 80): page = (doc − rect) × 2, y up.
    const glyphs = run.glyphs.map((glyph, i) => ({ glyph, m: { a: 20, b: 0, c: 0, d: -20, e: 120 + i * 10, f: 80 } }));
    const pdf = await buildVectorPdf([
      page([
        {
          kind: 'text',
          visible: true,
          opacity: 1,
          parts: [{ below: [red], runs: [{ font, color: [0, 0, 1], opacity: 0.5, glyphs }], above: [] }],
        },
      ]),
    ]);
    const s = await text(pdf);
    expect(s).toContain('/Subtype /Type0');
    expect(s).toContain('/Encoding /Identity-H');
    expect(s).toMatch(/\/BaseFont \/[A-Z]{6}\+DancingScript/);
    expect(s).toContain('/Subtype /CIDFontType2');
    expect(s).toContain('/CIDToGIDMap /Identity');
    expect(s).toMatch(/\/FontFile2 \d+ 0 R/);
    expect(s).toMatch(/<0001> <0048>/); // H
    // Page: x (120 − 100) × 2 = 40, y 200 − (80 − 50) × 2 = 140; em 40 pt.
    expect(s).toContain('40 0 0 40 40 140 Tm <0001> Tj');
    expect(s).toContain('40 0 0 40 60 140 Tm <0002> Tj');
    expect(s).toContain('0 0 1 rg\nBT\n/T1 1 Tf');
    expect(s).toMatch(/\/ca 0\.5/);
    // The background shape is drawn before the text.
    expect(s.indexOf('1 0 0 rg')).toBeLessThan(s.indexOf('BT'));
    expect(s).toMatch(/\/OutputIntents \[<< \/Type \/OutputIntent \/S \/GTS_PDFA1 .*\/DestOutputProfile \d+ 0 R >>\]/);
    expect(s).toContain('/N 3 /Alternate /DeviceRGB');
  });
});
