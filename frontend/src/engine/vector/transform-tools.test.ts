import { describe, expect, test } from 'bun:test';
import { reflectToolMap, rotateToolMap, scaleToolMap } from './transform-tools';
import { applyMap } from './selection-transform';

const near = (p: { x: number; y: number }, x: number, y: number) => {
  expect(p.x).toBeCloseTo(x, 6);
  expect(p.y).toBeCloseTo(y, 6);
};

describe('Rotate tool (v0.259.1)', () => {
  test('turns about the origin by the drag angle', () => {
    const o = { x: 100, y: 100 };
    const { map, angle } = rotateToolMap(o, { x: 200, y: 100 }, { x: 100, y: 200 });
    expect(angle).toBeCloseTo(Math.PI / 2);
    near(applyMap(map, { x: 150, y: 100 }), 100, 150);
    near(applyMap(map, o), 100, 100);
  });
  test('Shift snaps to 15°', () => {
    const { angle } = rotateToolMap({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 1 }, true); // 5.7° → 0
    expect(angle).toBeCloseTo(0);
    const r = rotateToolMap({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 3 }, true);
    expect(r.angle).toBeCloseTo(Math.PI / 12);
  });
  test('a press on the origin does nothing', () => {
    const { map } = rotateToolMap({ x: 5, y: 5 }, { x: 5, y: 5 }, { x: 50, y: 9 });
    near(applyMap(map, { x: 7, y: 3 }), 7, 3);
  });
});

describe('Scale tool (v0.259.1)', () => {
  test('Shift: even, by the distance ratio', () => {
    const o = { x: 0, y: 0 };
    const { map } = scaleToolMap(o, { x: 10, y: 0 }, { x: 0, y: 20 }, true);
    near(applyMap(map, { x: 3, y: 4 }), 6, 8);
  });
  test('each axis by its own ratio', () => {
    const { sx, sy } = scaleToolMap({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 5 });
    expect(sx).toBeCloseTo(2);
    expect(sy).toBeCloseTo(0.5);
  });
  test('a press on an axis follows the other one', () => {
    const { sx, sy } = scaleToolMap({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 30, y: 7 });
    expect(sx).toBeCloseTo(3);
    expect(sy).toBeCloseTo(3);
  });
  test('dragging past the origin mirrors', () => {
    const { sx } = scaleToolMap({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: -10, y: 10 });
    expect(sx).toBeCloseTo(-1);
  });
});

describe('Reflect tool (v0.259.1)', () => {
  test('a vertical axis flips left and right', () => {
    const o = { x: 100, y: 0 };
    const { map } = reflectToolMap(o, { x: 100, y: 50 });
    near(applyMap(map, { x: 130, y: 20 }), 70, 20);
  });
  test('a horizontal axis flips up and down', () => {
    const { map } = reflectToolMap({ x: 0, y: 50 }, { x: 80, y: 50 });
    near(applyMap(map, { x: 10, y: 60 }), 10, 40);
  });
  test('Shift snaps the axis to 45°', () => {
    const { axis } = reflectToolMap({ x: 0, y: 0 }, { x: 10, y: 9 }, true);
    expect(axis).toBeCloseTo(Math.PI / 4);
  });
});
