import { beforeEach, describe, expect, test } from 'bun:test';
import {
  sameSpec,
  DEFAULT_VECTOR_STYLE,
  fillForNewPath,
  loadVectorStyle,
  registerStyleEditor,
  parseVectorStyle,
  recolorSpec,
  restyleSpec,
  styleFromSpec,
  resetVectorStyleForTests,
  setVectorStyle,
  strokeForNewPath,
  vectorStyle,
} from './vector-style-store';

/**
 * The Pen's vector style (docs/pro-vector-roadmap.md, step 1). What these pin:
 * the default draws exactly what the Pen drew before (a brush stroke), a saved
 * style survives junk, and a plain stroke carries width, cap, join and a dash
 * in proportion to its width.
 */

beforeEach(() => resetVectorStyleForTests());

const brush = { brushId: 'manga-g-pen', size: 12, opacity: 0.8, seed: 7 };

describe('strokeForNewPath', () => {
  test('the default is the brush stroke the Pen always made', () => {
    expect(strokeForNewPath(DEFAULT_VECTOR_STYLE, brush, [0, 0, 0])).toEqual({
      brushId: 'manga-g-pen',
      size: 12,
      color: [0, 0, 0],
      opacity: 0.8,
      seed: 7,
    });
  });

  test('plain takes the vector width, cap, join and a proportional dash', () => {
    const s = strokeForNewPath({ ...DEFAULT_VECTOR_STYLE, stroke: 'plain', width: 3, cap: 'butt', join: 'miter', dash: 'dash' }, brush, [1, 0, 0]);
    expect(s).toEqual({
      kind: 'plain',
      brushId: 'manga-g-pen',
      size: 3,
      color: [1, 0, 0],
      opacity: 0.8,
      cap: 'butt',
      join: 'miter',
      dash: [9, 6],
    });
  });

  test('a solid plain stroke has no dash', () => {
    expect(strokeForNewPath({ ...DEFAULT_VECTOR_STYLE, stroke: 'plain' }, brush, [0, 0, 0]).dash).toBeUndefined();
  });
});

describe('persistence', () => {
  test('junk reads back as the default; the width is clamped', () => {
    expect(parseVectorStyle('not json')).toEqual(DEFAULT_VECTOR_STYLE);
    expect(parseVectorStyle('{"stroke":"laser","cap":"pointy","width":99999}')).toEqual({ ...DEFAULT_VECTOR_STYLE, width: 500 });
    expect(parseVectorStyle('{"width":-3}').width).toBe(0.5);
  });

  test('setVectorStyle validates what it stores', () => {
    setVectorStyle({ stroke: 'plain', width: 0 });
    expect(vectorStyle.stroke).toBe('plain');
    expect(vectorStyle.width).toBe(0.5);
  });
});

describe('fillForNewPath', () => {
  test('off is no fill; on takes the foreground or the background', () => {
    expect(fillForNewPath(DEFAULT_VECTOR_STYLE, false, [0, 0, 0], [1, 1, 1], 1)).toBeUndefined();
    expect(fillForNewPath(DEFAULT_VECTOR_STYLE, true, [0, 0, 0], [1, 1, 1], 0.5)).toEqual({ color: [0, 0, 0], opacity: 0.5 });
    expect(fillForNewPath({ ...DEFAULT_VECTOR_STYLE, fillFrom: 'bg' }, true, [0, 0, 0], [1, 1, 1], 1)).toEqual({ color: [1, 1, 1], opacity: 1 });
  });
});

describe('editing selected objects', () => {
  const plainSpec = {
    subpaths: [],
    stroke: { kind: 'plain' as const, brushId: 'b', size: 4, color: [1, 0, 0] as [number, number, number], opacity: 0.5, cap: 'butt' as const, join: 'miter' as const, dash: [12, 8] },
    fill: { color: [0, 0, 1] as [number, number, number], opacity: 0.7 },
  };

  test('the bar shows a selected object’s stroke, dash preset included', () => {
    expect(styleFromSpec(plainSpec)).toEqual({ stroke: 'plain', width: 4, cap: 'butt', join: 'miter', dash: 'dash', startHead: 'none', endHead: 'none', headScale: 100 });
    expect(styleFromSpec({ subpaths: [], stroke: { ...plainSpec.stroke, dash: [4, 6] } }).dash).toBe('dot');
    expect(styleFromSpec({ subpaths: [], stroke: { brushId: 'b', size: 9, color: [0, 0, 0], opacity: 1 } })).toEqual({ stroke: 'brush' });
    expect(styleFromSpec({ subpaths: [] })).toEqual({});
  });

  test('restyling keeps colour, opacity and brush; brush drops the plain fields', () => {
    const wide = restyleSpec(plainSpec, { ...DEFAULT_VECTOR_STYLE, stroke: 'plain', width: 10, cap: 'round', join: 'bevel', dash: 'solid' });
    expect(wide.stroke).toEqual({ kind: 'plain', brushId: 'b', size: 10, color: [1, 0, 0], opacity: 0.5, cap: 'round', join: 'bevel' });
    expect(wide.fill).toEqual(plainSpec.fill);
    const brushed = restyleSpec(plainSpec, { ...DEFAULT_VECTOR_STYLE, stroke: 'brush' });
    expect(brushed.stroke!.kind).toBeUndefined();
    expect(brushed.stroke!.dash).toBeUndefined();
    expect(brushed.stroke!.size).toBe(4);
    expect(typeof brushed.stroke!.seed).toBe('number');
    expect(restyleSpec({ subpaths: [] }, DEFAULT_VECTOR_STYLE)).toEqual({ subpaths: [] });
  });

  test('recolouring: stroke colour, fill set / removed / untouched', () => {
    const r = recolorSpec(plainSpec, [0, 1, 0], [1, 1, 0]);
    expect(r.stroke!.color).toEqual([0, 1, 0]);
    expect(r.fill).toEqual({ color: [1, 1, 0], opacity: 0.7 });
    expect(recolorSpec(plainSpec, undefined, null).fill).toBeUndefined();
    expect(recolorSpec(plainSpec, undefined, undefined).fill).toEqual(plainSpec.fill);
    expect(recolorSpec({ subpaths: [], stroke: plainSpec.stroke }, undefined, [1, 1, 1]).fill).toEqual({ color: [1, 1, 1], opacity: 0.5 });
  });
});

describe('the bar edits the selection', () => {
  test('setVectorStyle reaches the registered editor; loadVectorStyle does not', () => {
    const seen: number[] = [];
    registerStyleEditor((s: { width: number }) => seen.push(s.width));
    setVectorStyle({ width: 7 });
    loadVectorStyle({ width: 9 });
    registerStyleEditor(null);
    setVectorStyle({ width: 11 });
    expect(seen).toEqual([7]);
    expect(vectorStyle.width).toBe(11);
  });
});

describe('arrowheads in the bar (v0.254.0)', () => {
  const line = {
    subpaths: [],
    stroke: { kind: 'plain' as const, brushId: 'b', size: 4, color: [1, 0, 0] as [number, number, number], opacity: 1 },
  };

  test('none by default, and a saved style without them reads as none', () => {
    expect(DEFAULT_VECTOR_STYLE.startHead).toBe('none');
    expect(parseVectorStyle(JSON.stringify({ width: 3 })).endHead).toBe('none');
    expect(parseVectorStyle(JSON.stringify({ endHead: 'bogus', headScale: 5000 }))).toMatchObject({ endHead: 'none', headScale: 1000 });
  });

  test('a new plain line takes the heads; 100% writes no scale', () => {
    const s = strokeForNewPath({ ...DEFAULT_VECTOR_STYLE, stroke: 'plain', endHead: 'triangle' }, { brushId: 'b', size: 4, opacity: 1, seed: 1 }, [0, 0, 0]);
    expect(s.endHead).toEqual({ kind: 'triangle' });
    expect(s.startHead).toBeUndefined();
    const big = strokeForNewPath({ ...DEFAULT_VECTOR_STYLE, stroke: 'plain', startHead: 'dot', headScale: 250 }, { brushId: 'b', size: 4, opacity: 1, seed: 1 }, [0, 0, 0]);
    expect(big.startHead).toEqual({ kind: 'dot', scale: 2.5 });
    const brush = strokeForNewPath({ ...DEFAULT_VECTOR_STYLE, stroke: 'brush', endHead: 'triangle' }, { brushId: 'b', size: 4, opacity: 1, seed: 1 }, [0, 0, 0]);
    expect(brush.endHead).toBeUndefined();
  });

  test('restyle sets and clears heads; the bar reads them back', () => {
    const on = restyleSpec(line, { ...DEFAULT_VECTOR_STYLE, stroke: 'plain', width: 4, endHead: 'arrow', headScale: 50 });
    expect(on.stroke?.endHead).toEqual({ kind: 'arrow', scale: 0.5 });
    expect(styleFromSpec(on)).toMatchObject({ endHead: 'arrow', startHead: 'none', headScale: 50 });
    const off = restyleSpec(on, { ...DEFAULT_VECTOR_STYLE, stroke: 'plain', width: 4 });
    expect('endHead' in off.stroke!).toBe(false);
    const brushed = restyleSpec(on, { ...DEFAULT_VECTOR_STYLE, stroke: 'brush' });
    expect('endHead' in brushed.stroke!).toBe(false);
  });
});

describe('sameSpec', () => {
  test('ignores key order and undefined keys, sees real changes', () => {
    expect(sameSpec({ a: 1, b: { c: [1, 2] } }, { b: { c: [1, 2] }, a: 1 })).toBe(true);
    expect(sameSpec({ a: 1, x: undefined }, { a: 1 })).toBe(true);
    expect(sameSpec({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameSpec({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
    expect(sameSpec({ a: { k: 1 } }, { a: [1] })).toBe(false);
  });
});
