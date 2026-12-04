import { describe, expect, test } from 'bun:test';
import { commandsToSubpaths, tracedToSubpaths, type PathCommand } from './outline-paths';
import { flattenSubpath } from '../stroke/bezier-path';

const id = (x: number, y: number) => ({ x, y });

describe('commandsToSubpaths', () => {
  test('a square contour closes onto its start, all corners', () => {
    const cmds: PathCommand[] = [
      { command: 'moveTo', args: [0, 0] },
      { command: 'lineTo', args: [10, 0] },
      { command: 'lineTo', args: [10, 10] },
      { command: 'lineTo', args: [0, 10] },
      { command: 'closePath', args: [] },
    ];
    const [s] = commandsToSubpaths(cmds, id);
    expect(s.closed).toBe(true);
    expect(s.anchors.map((a) => [a.x, a.y])).toEqual([[0, 0], [10, 0], [10, 10], [0, 10]]);
  });

  test('a quadratic is raised to the identical cubic', () => {
    // Quadratic (0,0) → q (5,10) → (10,0); its midpoint is (5, 5).
    const cmds: PathCommand[] = [
      { command: 'moveTo', args: [0, 0] },
      { command: 'quadraticCurveTo', args: [5, 10, 10, 0] },
      { command: 'closePath', args: [] },
    ];
    const [s] = commandsToSubpaths(cmds, id);
    const a = s.anchors[0];
    const b = s.anchors[1];
    expect(a.outX!).toBeCloseTo(10 / 3, 12);
    expect(a.outY!).toBeCloseTo(20 / 3, 12);
    expect(b.inX!).toBeCloseTo(-10 / 3, 12);
    expect(b.inY!).toBeCloseTo(20 / 3, 12);
    // Point at t = ½ of the cubic: (p0 + 3c1 + 3c2 + p3) / 8.
    const c1 = { x: a.x + a.outX!, y: a.y + a.outY! };
    const c2 = { x: b.x + b.inX!, y: b.y + b.inY! };
    expect((0 + 3 * c1.x + 3 * c2.x + 10) / 8).toBeCloseTo(5, 12);
    expect((0 + 3 * c1.y + 3 * c2.y + 0) / 8).toBeCloseTo(5, 12);
  });

  test('a curve ending on the start hands its in-handle to the first anchor', () => {
    const cmds: PathCommand[] = [
      { command: 'moveTo', args: [0, 0] },
      { command: 'lineTo', args: [10, 0] },
      { command: 'bezierCurveTo', args: [10, 5, 5, 10, 0, 0] },
      { command: 'closePath', args: [] },
    ];
    const [s] = commandsToSubpaths(cmds, id);
    expect(s.anchors.length).toBe(2);
    expect([s.anchors[0].inX, s.anchors[0].inY]).toEqual([5, 10]);
  });

  test('the map is applied (flip and scale) and several contours stay apart', () => {
    const cmds: PathCommand[] = [
      { command: 'moveTo', args: [0, 0] }, { command: 'lineTo', args: [100, 0] }, { command: 'lineTo', args: [0, 100] }, { command: 'closePath', args: [] },
      { command: 'moveTo', args: [10, 10] }, { command: 'lineTo', args: [20, 10] }, { command: 'lineTo', args: [10, 20] }, { command: 'closePath', args: [] },
    ];
    const subs = commandsToSubpaths(cmds, (x, y) => ({ x: 50 + x * 0.1, y: 200 - y * 0.1 }));
    expect(subs.length).toBe(2);
    expect(subs[0].anchors[2]).toMatchObject({ x: 50, y: 190 });
  });
});

describe('tracedToSubpaths', () => {
  test('pieces become anchors with both handles, closed', () => {
    const loop = {
      pieces: [
        [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 7, y: 0 }, { x: 10, y: 0 }],
        [{ x: 10, y: 0 }, { x: 10, y: 5 }, { x: 0, y: 5 }, { x: 0, y: 0 }],
      ] as [ReturnType<typeof id>, ReturnType<typeof id>, ReturnType<typeof id>, ReturnType<typeof id>][],
      corner: [true, true],
    };
    const [s] = tracedToSubpaths([loop], id);
    expect(s.anchors.length).toBe(2);
    expect(s.anchors[0]).toMatchObject({ x: 0, y: 0, outX: 3, outY: 0, inX: 0, inY: 5, kind: 'corner' });
    expect(flattenSubpath(s, 1).length).toBeGreaterThan(2);
  });
});
