import { describe, expect, test } from 'bun:test';
import { FLOAT_Z_BASE, MAX_STACK, parseStack, raised, zOf } from './float-stack';

describe('float-stack', () => {
  test('raising moves a key to the top and keeps the others in order', () => {
    expect(raised([], 'layers')).toEqual(['layers']);
    expect(raised(['layers', 'brush', 'color'], 'layers')).toEqual(['brush', 'color', 'layers']);
    const top = ['a', 'b'];
    expect(raised(top, 'b')).toBe(top); // already on top: no change
  });

  test('the last raised window has the highest z, and never-raised sit at the base', () => {
    const o = raised(raised(raised([], 'properties'), 'layers'), 'brush');
    expect(zOf(o, 'brush')).toBeGreaterThan(zOf(o, 'layers'));
    expect(zOf(o, 'layers')).toBeGreaterThan(zOf(o, 'properties'));
    expect(zOf(o, 'properties')).toBeGreaterThan(FLOAT_Z_BASE);
    expect(zOf(o, 'navigator')).toBe(FLOAT_Z_BASE);
  });

  test('the band stays below menus and dialogs (80) however many windows are raised', () => {
    let o: string[] = [];
    for (let i = 0; i < 50; i++) o = raised(o, `k${i}`);
    expect(o.length).toBe(MAX_STACK);
    expect(Math.max(...o.map((k) => zOf(o, k)))).toBeLessThan(80);
    expect(o[o.length - 1]).toBe('k49');
  });

  test('a stored order is cleaned: bad JSON, non-strings, duplicates', () => {
    expect(parseStack(null)).toEqual([]);
    expect(parseStack('{oops')).toEqual([]);
    expect(parseStack('{"a":1}')).toEqual([]);
    expect(parseStack('["layers", 3, "", "brush", "layers", null]')).toEqual(['layers', 'brush']);
  });
});
