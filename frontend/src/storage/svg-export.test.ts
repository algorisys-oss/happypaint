import { describe, expect, test } from 'bun:test';
import { makeSymbol, placeInstance } from '../engine/vector/symbols';
import type { PathSpec } from '../engine/stroke/bezier-path';
import { buildSvg, escapeXml, exportsAsPaths, gradientElement, hexColor, pathElement } from './svg-export';

/**
 * SVG export (docs/pro-vector-roadmap.md, I/O). What these pin: a plain
 * vector shape is a real <path> with every stroke attribute; a brush stroke is
 * not (its layer goes as pixels); layers keep their names, order, opacity,
 * blend mode, visibility and mask; names are escaped; the file parses as XML.
 */

const square = { closed: true, anchors: [{ x: 0, y: 0, kind: 'corner' as const }, { x: 10, y: 0, kind: 'corner' as const }, { x: 10, y: 10, kind: 'corner' as const }] };
const plain: PathSpec = {
  subpaths: [square],
  fill: { color: [1, 0, 0], opacity: 0.5 },
  stroke: { kind: 'plain', brushId: 'b', size: 4, color: [0, 0, 0], opacity: 1, cap: 'butt', join: 'miter', miterLimit: 6, dash: [12, 8] },
};

describe('pathElement', () => {
  test('a plain shape: d, fill, even-odd, every stroke attribute', () => {
    expect(pathElement(plain)).toBe(
      '<path d="M0 0 L10 0 L10 10 L0 0 Z" fill="#ff0000" fill-rule="evenodd" fill-opacity="0.5" stroke="#000000" stroke-width="4" stroke-linecap="butt" stroke-linejoin="miter" stroke-miterlimit="6" stroke-dasharray="12 8"/>',
    );
  });

  test('a non-zero shape writes its rule', () => {
    expect(pathElement({ ...plain, fillRule: 'nonzero' })).toContain('fill-rule="nonzero"');
  });

  test('no fill is fill="none"; defaults are written, SVG defaults left out', () => {
    const p = pathElement({ subpaths: [square], stroke: { kind: 'plain', brushId: 'b', size: 2, color: [0, 0, 1], opacity: 1 } });
    expect(p).toContain('fill="none"');
    expect(p).toContain('stroke-linecap="round" stroke-linejoin="round"');
    expect(p).not.toContain('miterlimit');
    expect(p).not.toContain('dasharray');
  });

  test('a brush stroke is not a path stroke; such a layer exports as pixels', () => {
    const brush: PathSpec = { subpaths: [square], stroke: { brushId: 'b', size: 4, color: [0, 0, 0], opacity: 1 } };
    expect(pathElement(brush)).not.toContain('stroke=');
    expect(exportsAsPaths([plain])).toBe(true);
    expect(exportsAsPaths([plain, brush])).toBe(false);
    expect(exportsAsPaths([{ subpaths: [square], fill: { color: [0, 0, 0], opacity: 1 } }])).toBe(true);
  });
});

describe('buildSvg', () => {
  const svg = buildSvg({
    width: 100,
    height: 80,
    nodes: [
      { kind: 'image', name: 'Background', visible: true, opacity: 1, x: 0, y: 0, width: 100, height: 80, href: 'data:image/png;base64,AAA' },
      {
        kind: 'group',
        name: 'Ink & "colour" <1>',
        visible: true,
        opacity: 0.8,
        blendMode: 'multiply',
        children: [{ kind: 'vector', name: 'Shapes', visible: false, opacity: 1, specs: [plain], maskHref: 'data:image/png;base64,MMM' }],
      },
      { kind: 'empty', name: 'Curves', visible: true, opacity: 1, blendMode: 'normal' },
    ],
  });

  test('a document of the drawing’s size, layers in paint order', () => {
    expect(svg).toContain('width="100" height="80" viewBox="0 0 100 80"');
    expect(svg.indexOf('Background')).toBeLessThan(svg.indexOf('Shapes'));
    expect(svg).toContain('<image x="0" y="0" width="100" height="80" href="data:image/png;base64,AAA"/>');
  });

  test('names escaped; opacity, blend, hidden and mask carried', () => {
    expect(svg).toContain('inkscape:label="Ink &amp; &quot;colour&quot; &lt;1&gt;"');
    expect(svg).toContain('opacity="0.8" style="mix-blend-mode:multiply"');
    expect(svg).toContain('style="display:none" mask="url(#mask1)"');
    expect(svg).toContain('<mask id="mask1" maskUnits="userSpaceOnUse"');
    expect(svg).not.toContain('mix-blend-mode:normal');
  });

  test('every layer is an Inkscape layer with a unique id', () => {
    const ids = [...svg.matchAll(/id="(layer\d+)"/g)].map((m) => m[1]);
    expect(ids).toEqual(['layer1', 'layer2', 'layer3', 'layer4']);
    expect((svg.match(/inkscape:groupmode="layer"/g) ?? []).length).toBe(4);
  });

  test('helpers', () => {
    expect(hexColor([1, 0.5, 0])).toBe('#ff8000');
    expect(escapeXml(`a<b>&"'`)).toBe('a&lt;b&gt;&amp;&quot;&apos;');
  });
});

describe('gradient fills', () => {
  const spec: PathSpec = {
    subpaths: [{ closed: true, anchors: [{ x: 0, y: 0, kind: 'corner' }, { x: 10, y: 0, kind: 'corner' }, { x: 10, y: 10, kind: 'corner' }] }],
    fill: {
      color: [1, 0, 0],
      opacity: 1,
      gradient: {
        kind: 'radial',
        transform: { a: 5, b: 0, c: 0, d: 5, e: 5, f: 5 },
        stops: [
          { offset: 0, color: [1, 0, 0], opacity: 1 },
          { offset: 1, color: [0, 0, 1], opacity: 0.5 },
        ],
      },
    },
  };

  test('a gradient goes into <defs> and the path points at it', () => {
    const svg = buildSvg({ width: 10, height: 10, nodes: [{ kind: 'vector', name: 'v', visible: true, opacity: 1, specs: [spec] }] });
    expect(svg).toContain('<radialGradient id="gradient1" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="matrix(5 0 0 5 5 5)">');
    expect(svg).toContain('<stop offset="1" stop-color="#0000ff" stop-opacity="0.5"/>');
    expect(svg).toContain('fill="url(#gradient1)"');
  });

  test('without a defs sink, the first colour', () => {
    expect(pathElement(spec)).toContain('fill="#ff0000"');
  });
});

describe('gradient focal point and spread out', () => {
  test('fx / fy and spreadMethod are written', () => {
    const xml = gradientElement('g1', {
      kind: 'radial',
      transform: { a: 10, b: 0, c: 0, d: 10, e: 5, f: 5 },
      stops: [{ offset: 0, color: [0, 0, 0], opacity: 1 }],
      focal: { x: 0.25, y: -0.5 },
      spread: 'repeat',
    });
    expect(xml).toContain('fx="0.25" fy="-0.5"');
    expect(xml).toContain('spreadMethod="repeat"');
  });
});

describe('symbols as <symbol> and <use> (v0.228.7)', () => {
  const sq: PathSpec = {
    subpaths: [{ closed: true, anchors: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }] }],
    fill: { color: [1, 0, 0], opacity: 1 },
  };
  const a = makeSymbol([sq], 'Badge', 'S1', 'i1');
  const rot = { a: Math.cos(0.5) * 2, b: Math.sin(0.5) * 2, c: -Math.sin(0.5) * 2, d: Math.cos(0.5) * 2, e: 100, f: 40 };
  const b = placeInstance(a, rot, 'i2');
  const svgOf = (specs: PathSpec[]) => buildSvg({ width: 200, height: 200, nodes: [{ kind: 'vector', name: 'V', visible: true, opacity: 1, specs }] });

  test('one <symbol>, a <use> per instance, placed by its matrix', () => {
    const svg = svgOf([...a, ...b]);
    expect(svg.match(/<symbol /g)?.length).toBe(1);
    expect(svg).toContain('inkscape:label="Badge"');
    expect(svg.match(/<use /g)?.length).toBe(2);
    expect(svg).toContain('<use href="#symbol1" transform="matrix(1 0 0 1 0 0)"/>');
    expect(svg).toMatch(/<use href="#symbol1" transform="matrix\(1\.755165 0\.958851 -0\.958851 1\.755165 100 40\)"\/>/);
    // The symbol's content is drawn once, in the defs.
    expect(svg.match(/<path /g)?.length).toBe(1);
  });

  test('an instance edited away from the symbol goes out as plain paths', () => {
    const edited = [{ ...b[0], fill: { color: [0, 0, 1] as [number, number, number], opacity: 1 } }];
    const svg = svgOf([...a, ...edited]);
    expect(svg.match(/<use /g)?.length).toBe(1);
    expect(svg.match(/<path /g)?.length).toBe(2);
  });

  test('an unevenly stretched instance goes out as plain paths', () => {
    const c = placeInstance(a, { a: 3, b: 0, c: 0, d: 1, e: 0, f: 0 }, 'i3');
    const svg = svgOf([...c]);
    expect(svg).not.toContain('<use ');
    expect(svg).not.toContain('<symbol ');
  });
});

describe('groups and clipping masks as <g> (v0.240.0)', () => {
  const sq = (id: string, x: number): PathSpec => ({ id, subpaths: [{ closed: true, anchors: [{ x, y: 0, kind: 'corner' }, { x: x + 10, y: 0, kind: 'corner' }, { x: x + 10, y: 10, kind: 'corner' }] }], fill: { color: [1, 0, 0], opacity: 1 } });
  const base = { name: 'V', visible: true, opacity: 1, kind: 'vector' as const };
  test('a group is a named <g> around its shapes', () => {
    const svg = buildSvg({ width: 100, height: 100, nodes: [{ ...base, specs: [sq('a', 0), sq('b', 20), sq('c', 40)], tree: [{ kind: 'group', group: { id: 'g', name: 'Logo' }, children: [{ kind: 'shape', id: 'a' }, { kind: 'shape', id: 'b' }] }, { kind: 'shape', id: 'c' }] }] });
    expect(svg).toMatch(/<g inkscape:label="Logo"><path[^>]*\/><path[^>]*\/><\/g><path/);
  });
  test('a clipping mask is one <g clip-path> around its members; the clip path is not drawn', () => {
    const svg = buildSvg({ width: 100, height: 100, nodes: [{ ...base, specs: [sq('a', 0), sq('b', 20), sq('k', 5)], tree: [{ kind: 'group', group: { id: 'g', name: 'Clip Group 1', clip: true }, children: [{ kind: 'shape', id: 'a' }, { kind: 'shape', id: 'b' }, { kind: 'shape', id: 'k' }] }] }] });
    expect(svg.match(/clip-path="url\(#clip1\)"/g)?.length).toBe(1);
    expect(svg).toMatch(/<g inkscape:label="Clip Group 1" clip-path="url\(#clip1\)"><path[^>]*\/><path[^>]*\/><\/g>/);
  });
});
