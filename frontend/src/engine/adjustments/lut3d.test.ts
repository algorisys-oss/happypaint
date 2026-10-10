import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { lutFormatOf, parse3dl, parseCube, parseLut, sampleLut } from './lut3d';

/**
 * Photoshop's Color Lookup (PSD parity phase 3d): the two table formats it
 * embeds, parsed into one red-fastest layout. Run with `bun run test`.
 */

/** A size-n table as .cube text, from a colour function. */
const cube = (n: number, f: (r: number, g: number, b: number) => number[], header = '') => {
  const rows: string[] = [];
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++) rows.push(f(r / (n - 1), g / (n - 1), b / (n - 1)).map((x) => x.toFixed(6)).join(' '));
  return `# made in a test\nTITLE "t"\n${header}LUT_3D_SIZE ${n}\n\n${rows.join('\r\n')}\n`;
};
const swapRB = (r: number, g: number, b: number) => [b, g, r];

describe('.cube', () => {
  test('identity and a red/blue swap come back exact (trilinear on a linear map)', () => {
    const id = parseCube(cube(2, (r, g, b) => [r, g, b]))!;
    expect(id.size).toBe(2);
    expect(sampleLut(id, [0.2, 0.5, 0.9]).map((x) => +x.toFixed(5))).toEqual([0.2, 0.5, 0.9]);
    const sw = parseCube(cube(17, swapRB))!;
    expect(sampleLut(sw, [0.8, 0.4, 0.2]).map((x) => +x.toFixed(5))).toEqual([0.2, 0.4, 0.8]);
  });

  test('DOMAIN_MIN / DOMAIN_MAX rescale the input', () => {
    const l = parseCube(cube(2, (r, g, b) => [r, g, b], 'DOMAIN_MIN 0 0 0\nDOMAIN_MAX 2 2 2\n'))!;
    expect(sampleLut(l, [1, 1, 1]).map((x) => +x.toFixed(5))).toEqual([0.5, 0.5, 0.5]);
  });

  test('1D tables, short tables and junk are refused, not guessed', () => {
    expect(parseCube('LUT_1D_SIZE 2\n0 0 0\n1 1 1\n')).toBeNull();
    expect(parseCube(cube(3, swapRB).split('\n').slice(0, -3).join('\n'))).toBeNull();
    expect(parseCube('LUT_3D_SIZE 2\n0 0 zero\n')).toBeNull();
    expect(parseCube('')).toBeNull();
  });

  test('a real-world .cube parses (OBS ships two, when installed)', () => {
    const f = '/usr/share/obs/obs-plugins/obs-filters/LUTs/grayscale.cube';
    if (!existsSync(f)) return;
    const l = parseCube(readFileSync(f, 'utf8'))!;
    expect(l).not.toBeNull();
    const [r, g, b] = sampleLut(l, [1, 0, 0]);
    expect(Math.abs(r - g) + Math.abs(g - b)).toBeLessThan(0.02); // grey out
  });
});

describe('.3dl', () => {
  /** A Lustre-style table: input mesh line, then rows blue fastest, 12-bit. */
  const lustre = (n: number, f: (r: number, g: number, b: number) => number[], mesh = '') => {
    const meshLine = Array.from({ length: n }, (_, i) => Math.round((i * 1023) / (n - 1))).join(' ');
    const rows: string[] = [];
    for (let r = 0; r < n; r++)
      for (let g = 0; g < n; g++)
        for (let b = 0; b < n; b++) rows.push(f(r / (n - 1), g / (n - 1), b / (n - 1)).map((x) => Math.round(x * 4095)).join(' '));
    return `${mesh}${meshLine}\n${rows.join('\n')}\n`;
  };

  test('rows run blue fastest; they are re-laid red fastest', () => {
    const l = parse3dl(lustre(5, swapRB))!;
    expect(l.size).toBe(5);
    const out = sampleLut(l, [1, 0.5, 0]);
    expect(out.map((x) => +x.toFixed(3))).toEqual([0, 0.5, 1]);
  });

  test('output depth: 12-bit inferred from the values, or taken from a Mesh line', () => {
    const l = parse3dl(lustre(3, (r, g, b) => [r, g, b]))!;
    expect(sampleLut(l, [1, 1, 1]).map((x) => +x.toFixed(4))).toEqual([1, 1, 1]);
    // A Mesh line saying 16-bit output reads the same 12-bit numbers as darker.
    const m = parse3dl(lustre(3, (r, g, b) => [r, g, b], 'Mesh 4 16\n'))!;
    expect(sampleLut(m, [1, 1, 1])[0]).toBeCloseTo(4095 / 65535, 5);
  });

  test('a wrong row count is refused', () => {
    expect(parse3dl('0 512 1023\n0 0 0\n')).toBeNull();
  });
});

test('format from a file name; parseLut never throws', () => {
  expect([lutFormatOf('Film.CUBE'), lutFormatOf('a.3dl'), lutFormatOf('x.look')]).toEqual(['cube', '3dl', null]);
  expect(parseLut('cube', '\u0000\u0001garbage')).toBeNull();
});
