import { describe, expect, test } from 'bun:test';
import {
  clampFloat,
  coerceFloat,
  coerceMode,
  DEFAULT_FLOAT,
  EDGE_MARGIN,
  edgeRoom,
  isEdgeMode,
  orientationOf,
  RULER_INSET,
  shouldTearOff,
  TEAR_OFF_PX,
} from './side-sliders-placement';

describe('coerceMode', () => {
  test('keeps every known mode', () => {
    for (const m of ['left', 'right', 'top', 'bottom', 'float', 'tools']) expect(coerceMode(m)).toBe(m as never);
  });
  test('anything else is the left edge', () => {
    expect(coerceMode(undefined)).toBe('left');
    expect(coerceMode('middle')).toBe('left');
    expect(coerceMode(3)).toBe('left');
  });
});

describe('coerceFloat', () => {
  test('defaults when missing or malformed', () => {
    expect(coerceFloat(undefined)).toEqual(DEFAULT_FLOAT);
    expect(coerceFloat({ x: 'a', y: Number.NaN })).toEqual(DEFAULT_FLOAT);
  });
  test('keeps saved values, rounded', () => {
    expect(coerceFloat({ x: 120.6, y: 40.2, horizontal: true })).toEqual({ x: 121, y: 40, horizontal: true });
  });
});

describe('orientationOf', () => {
  const v = { ...DEFAULT_FLOAT, horizontal: false };
  const h = { ...DEFAULT_FLOAT, horizontal: true };
  test('side edges are vertical, top/bottom horizontal', () => {
    expect(orientationOf('left', h, false)).toBe('vertical');
    expect(orientationOf('right', h, false)).toBe('vertical');
    expect(orientationOf('top', v, true)).toBe('horizontal');
    expect(orientationOf('bottom', v, true)).toBe('horizontal');
  });
  test('floating follows its own setting', () => {
    expect(orientationOf('float', v, false)).toBe('vertical');
    expect(orientationOf('float', h, true)).toBe('horizontal');
  });
  test('with the tools follows the tool panel', () => {
    expect(orientationOf('tools', h, true)).toBe('vertical');
    expect(orientationOf('tools', v, false)).toBe('horizontal');
  });
});

describe('shouldTearOff', () => {
  test('side edges tear off sideways, not along the edge', () => {
    expect(shouldTearOff('left', TEAR_OFF_PX + 1, 0)).toBe(true);
    expect(shouldTearOff('right', -(TEAR_OFF_PX + 1), 0)).toBe(true);
    expect(shouldTearOff('left', 10, 400)).toBe(false);
  });
  test('top/bottom tear off vertically', () => {
    expect(shouldTearOff('top', 0, TEAR_OFF_PX + 1)).toBe(true);
    expect(shouldTearOff('bottom', 0, -(TEAR_OFF_PX + 1))).toBe(true);
    expect(shouldTearOff('top', 500, 10)).toBe(false);
  });
  test('a wobble under the threshold stays docked', () => {
    expect(shouldTearOff('left', TEAR_OFF_PX, 0)).toBe(false);
  });
  test('floating and tools never tear', () => {
    expect(shouldTearOff('float', 999, 999)).toBe(false);
    expect(shouldTearOff('tools', 999, 999)).toBe(false);
  });
  test('isEdgeMode', () => {
    expect(['left', 'right', 'top', 'bottom', 'float', 'tools'].map((m) => isEdgeMode(m as never))).toEqual([
      true,
      true,
      true,
      true,
      false,
      false,
    ]);
  });
});

describe('clampFloat', () => {
  const stage = { w: 1000, h: 700 };
  const strip = { w: 40, h: 400 };
  test('inside stays put', () => {
    expect(clampFloat({ x: 300, y: 100 }, strip, stage, false)).toEqual({ x: 300, y: 100 });
  });
  test('pinned inside every edge', () => {
    expect(clampFloat({ x: -50, y: -50 }, strip, stage, false)).toEqual({ x: EDGE_MARGIN, y: EDGE_MARGIN });
    expect(clampFloat({ x: 5000, y: 5000 }, strip, stage, false)).toEqual({
      x: 1000 - 40 - EDGE_MARGIN,
      y: 700 - 400 - EDGE_MARGIN,
    });
  });
  test('stays clear of the rulers', () => {
    expect(clampFloat({ x: 0, y: 0 }, strip, stage, true)).toEqual({
      x: EDGE_MARGIN + RULER_INSET,
      y: EDGE_MARGIN + RULER_INSET,
    });
  });
  test('a strip bigger than the stage pins top-left', () => {
    expect(clampFloat({ x: 50, y: 50 }, { w: 40, h: 900 }, stage, false).y).toBe(EDGE_MARGIN);
  });
});

describe('edgeRoom', () => {
  test('half the spare length, less a margin', () => {
    expect(edgeRoom(700, 400)).toBe(142);
    expect(edgeRoom(300, 400)).toBe(0);
  });
});
