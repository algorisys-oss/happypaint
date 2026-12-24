import { describe, expect, test } from 'bun:test';
import {
  attachPoints,
  closestPair,
  elbowRoute,
  endPoint,
  previewConnectors,
  routeConnector,
  routeSubpath,
  settleConnectors,
  placeLabel,
  shapeBox,
  toggleGlue,
  type ConnectorSpec,
} from './connectors';
import { jumpedShapes, jumpRadius } from './connector-jumps';
import { affinePathSpec, type PathSpec, type Pt } from '../stroke/bezier-path';

const rect = (id: string, x: number, y: number, w: number, h: number): PathSpec => ({
  id,
  subpaths: [
    {
      closed: true,
      anchors: [
        { x, y, kind: 'corner' },
        { x: x + w, y, kind: 'corner' },
        { x: x + w, y: y + h, kind: 'corner' },
        { x, y: y + h, kind: 'corner' },
      ],
    },
  ],
  fill: { color: [1, 1, 1], opacity: 1 },
});
// Segment 1 of a rect is its right side, segment 3 its left; t 0.5 is the middle.
const RIGHT = (id: string) => ({ id, sub: 0, seg: 1, t: 0.5 });
const LEFT = (id: string) => ({ id, sub: 0, seg: 3, t: 0.5 });
const conn = (id: string, c: ConnectorSpec, pts: Pt[] = [{ x: 0, y: 0 }, { x: 1, y: 1 }]): PathSpec => ({
  id,
  subpaths: [{ closed: false, anchors: pts.map((p) => ({ ...p, kind: 'corner' as const })) }],
  stroke: { kind: 'plain', brushId: 'plain', size: 2, color: [0, 0, 0], opacity: 1 },
  connector: c,
});
const ends = (s: PathSpec) => {
  const A = s.subpaths[0].anchors;
  return [A[0], A[A.length - 1]].map((a) => [Math.round(a.x * 100) / 100, Math.round(a.y * 100) / 100]);
};
const byId = (list: PathSpec[]) => new Map(list.map((s) => [s.id!, s]));
const move = (s: PathSpec, dx: number, dy: number) => affinePathSpec(s, { a: 1, b: 0, c: 0, d: 1, e: dx, f: dy });

describe('attach points', () => {
  test('a rectangle: 4 corners and 4 side middles; normals point out', () => {
    const r = rect('a', 0, 0, 100, 60);
    expect(attachPoints(r, 'a').length).toBe(8);
    const right = endPoint(r, RIGHT('a'))!;
    expect([right.p.x, right.p.y]).toEqual([100, 30]);
    expect(right.n.x).toBeCloseTo(1, 6);
    const left = endPoint(r, LEFT('a'))!;
    expect(left.n.x).toBeCloseTo(-1, 6);
    expect(endPoint(r, { id: 'a', sub: 0, seg: 9, t: 0 })).toBeNull();
  });

  test('closest pair between two shapes side by side: the facing middles', () => {
    const pair = closestPair(rect('a', 0, 0, 100, 60), 'a', rect('b', 300, 0, 100, 60), 'b')!;
    expect(pair[0]).toEqual(RIGHT('a'));
    expect(pair[1]).toEqual(LEFT('b'));
  });
});

describe('routes', () => {
  test('straight: one segment; curved: handles along the outward normals', () => {
    const s = routeSubpath('straight', { x: 0, y: 0 }, { x: 100, y: 0 }, null, null);
    expect(s.anchors.length).toBe(2);
    const c = routeSubpath('curved', { x: 0, y: 0 }, { x: 100, y: 100 }, { x: 1, y: 0 }, { x: 0, y: -1 });
    expect(c.anchors[0].outY).toBe(0);
    expect(c.anchors[0].outX!).toBeGreaterThan(0);
    expect(c.anchors[1].inX).toBe(0);
    expect(c.anchors[1].inY!).toBeLessThan(0);
  });

  test('elbow without obstacles: horizontal and vertical runs only, square out of each side', () => {
    const pts = elbowRoute({ x: 100, y: 30 }, { x: 300, y: 200 }, [], new Set(), 'right', 'left');
    for (let i = 1; i < pts.length; i++) expect(pts[i].x === pts[i - 1].x || pts[i].y === pts[i - 1].y).toBe(true);
    expect(pts[1].y).toBe(30); // leaves to the right
    expect(pts[1].x).toBeGreaterThan(100);
    expect(pts[pts.length - 2].y).toBe(200); // arrives from the left
    expect(pts[pts.length - 2].x).toBeLessThan(300);
  });

  test('elbow steers around a shape in the way', () => {
    const a = rect('a', 0, 0, 100, 60);
    const b = rect('b', 400, 0, 100, 60);
    const wall = rect('w', 200, -100, 60, 260);
    const c = conn('c', { route: 'elbow', from: RIGHT('a'), to: LEFT('b') });
    const all = [a, b, wall, c];
    const r = routeConnector(c, byId(all), all);
    const pts = r.subpaths[0].anchors;
    expect(ends(r)).toEqual([
      [100, 30],
      [400, 30],
    ]);
    // No run passes through the wall.
    for (let i = 1; i < pts.length; i++) {
      const mx = (pts[i].x + pts[i - 1].x) / 2;
      const my = (pts[i].y + pts[i - 1].y) / 2;
      const x0 = Math.min(pts[i].x, pts[i - 1].x);
      const x1 = Math.max(pts[i].x, pts[i - 1].x);
      const y0 = Math.min(pts[i].y, pts[i - 1].y);
      const y1 = Math.max(pts[i].y, pts[i - 1].y);
      const crosses = x0 < 260 && x1 > 200 && y0 < 160 && y1 > -100;
      expect(crosses, `run ${i} (${mx}, ${my})`).toBe(false);
    }
    expect(pts.length).toBeGreaterThan(2);
  });

  test('rounded elbow corners carry the radius as live corners', () => {
    const s = routeSubpath('elbow', { x: 0, y: 0 }, { x: 100, y: 100 }, { x: 1, y: 0 }, { x: -1, y: 0 }, { radius: 8 });
    const inner = s.anchors.slice(1, -1);
    expect(inner.length).toBeGreaterThan(0);
    expect(inner.every((a) => a.radius === 8)).toBe(true);
    expect(s.anchors[0].radius).toBeUndefined();
  });
});

describe('staying attached', () => {
  const a = rect('a', 0, 0, 100, 60);
  const b = rect('b', 300, 0, 100, 60);
  const routed = () => {
    const c0 = conn('c', { route: 'straight', from: RIGHT('a'), to: LEFT('b') });
    return routeConnector(c0, byId([a, b]), [a, b, c0]);
  };

  test('a new connector is laid on its route', () => {
    expect(ends(routed())).toEqual([
      [100, 30],
      [300, 30],
    ]);
  });

  test('its shape moves: it follows, in the same change', () => {
    const c = routed();
    const before = [a, b, c];
    const after = [a, move(b, 0, 100), c];
    const out = settleConnectors(before, after);
    expect(ends(out[2])).toEqual([
      [100, 30],
      [300, 130],
    ]);
    expect(out[2].connector?.to?.id).toBe('b');
  });

  test('its shape turns: the end stays on the same point of the outline', () => {
    const c = routed();
    const th = Math.PI / 2;
    // Turn b a quarter about its centre (350, 30): its left middle goes to the top middle.
    const cos = Math.cos(th);
    const sin = Math.sin(th);
    const turned = affinePathSpec(b, { a: cos, b: sin, c: -sin, d: cos, e: 350 - cos * 350 + sin * 30, f: 30 - sin * 350 - cos * 30 });
    const out = settleConnectors([a, b, c], [a, turned, c]);
    const [, e] = ends(out[2]);
    expect(e[0]).toBeCloseTo(350, 1);
    expect(e[1]).toBeCloseTo(-20, 1);
  });

  test('moved together with its shapes: it stays attached', () => {
    const c = routed();
    const out = settleConnectors([a, b, c], [move(a, 50, 50), move(b, 50, 50), move(c, 50, 50)]);
    expect(out[2].connector?.from?.id).toBe('a');
    expect(out[2].connector?.to?.id).toBe('b');
    expect(ends(out[2])).toEqual([
      [150, 80],
      [350, 80],
    ]);
  });

  test('moved on its own: it lets go and stays where it was put', () => {
    const c = routed();
    const moved = move(c, 0, 200);
    const out = settleConnectors([a, b, c], [a, b, moved]);
    expect(out[2].connector?.from).toBeUndefined();
    expect(out[2].connector?.to).toBeUndefined();
    expect(ends(out[2])).toEqual([
      [100, 230],
      [300, 230],
    ]);
  });

  test('a shape it joins is deleted: it stays put and keeps the link', () => {
    const c = routed();
    const out = settleConnectors([a, b, c], [a, c]);
    expect(out[1].connector?.to?.id).toBe('b');
    expect(ends(out[1])).toEqual([
      [100, 30],
      [300, 30],
    ]);
    // Undo brings b back (somewhere else): the end follows it again.
    const back = settleConnectors([a, c], [a, move(b, 0, 40), c]);
    expect(ends(back[2])).toEqual([
      [100, 30],
      [300, 70],
    ]);
  });

  test('a pasted copy beside the original lets go instead of jumping onto it', () => {
    const c = routed();
    const copy = { ...move(c, 20, 20), id: 'c2' };
    const out = settleConnectors([a, b, c], [a, b, c, copy]);
    expect(out[3].connector).toBeUndefined();
    expect(ends(out[3])).toEqual([
      [120, 50],
      [320, 50],
    ]);
    expect(out[2]).toBe(c);
  });

  test('a drag preview already routed it: on commit both ends stay attached', () => {
    const c = routed();
    const before = [a, b, c];
    const movedB = move(b, 0, 100);
    // What the live drag left on the layer: B moved, the connector routed to it.
    const live = previewConnectors(before, new Map([[1, movedB]]));
    const after = [a, movedB, live.get(2)!];
    const out = settleConnectors(before, after);
    expect(out[2].connector?.from?.id).toBe('a');
    expect(out[2].connector?.to?.id).toBe('b');
  });

  test('nothing to do: the same array back', () => {
    const c = routed();
    const list = [a, b, c];
    expect(settleConnectors(list, list)).toBe(list);
    const plain = [a, b];
    expect(settleConnectors(plain, plain)).toBe(plain);
  });

  test('drag preview: only connectors on the moving shapes', () => {
    const c = routed();
    const other = conn('d', { route: 'straight' }, [
      { x: 0, y: 300 },
      { x: 50, y: 300 },
    ]);
    const paths = [a, b, c, other];
    const prev = previewConnectors(paths, new Map([[1, move(b, 0, 50)]]));
    expect([...prev.keys()]).toEqual([2]);
    expect(ends(prev.get(2)!)).toEqual([
      [100, 30],
      [300, 80],
    ]);
    expect(previewConnectors(paths, new Map([[2, move(c, 5, 5)]])).size).toBe(0);
  });
});

describe('cost', () => {
  test('200 shapes and 50 elbow connectors settle quickly', () => {
    const shapes: PathSpec[] = [];
    for (let i = 0; i < 200; i++) shapes.push(rect(`s${i}`, (i % 20) * 120, Math.floor(i / 20) * 120, 80, 60));
    const conns: PathSpec[] = [];
    for (let i = 0; i < 50; i++) {
      const from = `s${i * 3}`;
      const to = `s${(i * 3 + 23) % 200}`;
      conns.push(conn(`c${i}`, { route: 'elbow', from: RIGHT(from), to: LEFT(to) }));
    }
    const list = [...shapes, ...conns];
    const t0 = performance.now();
    const out = settleConnectors(undefined, list);
    const ms = performance.now() - t0;
    console.log(`connectors: 50 elbow routes among 200 shapes in ${ms.toFixed(1)} ms`);
    expect(out.length).toBe(250);
    expect(ms).toBeLessThan(1500);
  });
});

describe('follow-ups (v0.255.0)', () => {
  // Routed in layer order, as the tool adds them (each on top of those before).
  const routed = (list: PathSpec[]) => {
    const cur = [...list];
    cur.forEach((s, i) => s.connector && (cur[i] = routeConnector(s, byId(cur), cur)));
    return settleConnectors(undefined, cur);
  };

  test('glue points: Alt-click adds one on the outline, again removes it; ends prefer it', () => {
    const r = rect('a', 0, 0, 100, 60);
    const g = toggleGlue(r, { x: 80, y: 61 }, 4)!;
    expect(g.glue!.length).toBe(1);
    expect(g.glue![0].seg).toBe(2);
    const gp = attachPoints(g, 'a').filter((p) => p.glue);
    expect(gp.length).toBe(1);
    expect(gp[0].p.x).toBeCloseTo(80, 3);
    expect(gp[0].p.y).toBeCloseTo(60, 6);
    // Off the outline: nothing.
    expect(toggleGlue(r, { x: 50, y: 30 }, 4)).toBeNull();
    // On it: removed, and the field goes.
    const off = toggleGlue(g, { x: 80.5, y: 60 }, 4)!;
    expect('glue' in off).toBe(false);
    // A glue point beats the middles for the closest pair (b sits below-right).
    const pair = closestPair(g, 'a', rect('b', 60, 200, 100, 60), 'b')!;
    expect(pair[0]).toEqual({ id: 'a', ...g.glue![0] });
    // It follows the shape.
    const moved = move(g, 10, 5);
    const mp = endPoint(moved, { id: 'a', ...moved.glue![0] })!.p;
    expect(mp.x).toBeCloseTo(90, 3);
    expect(mp.y).toBeCloseTo(65, 6);
  });

  test('lanes: a second elbow over the same run moves beside the first', () => {
    const a = rect('a', 0, 0, 100, 60);
    const b = rect('b', 400, 0, 100, 60);
    const c1 = conn('c1', { route: 'elbow', from: RIGHT('a'), to: LEFT('b') });
    const c2 = conn('c2', { route: 'elbow', from: RIGHT('a'), to: LEFT('b') });
    const out = routed([a, b, c1, c2]);
    const ys = (s: PathSpec) => s.subpaths[0].anchors.map((p) => p.y);
    expect(ys(out[2]).every((y) => y === 30)).toBe(true);
    // The second leaves and arrives at the same points, but its long run is
    // a lane away from the first's.
    const run2 = out[3].subpaths[0].anchors;
    expect(run2.length).toBeGreaterThan(2);
    expect(run2.some((p) => Math.abs(p.y - 30) === 12)).toBe(true);
  });

  test('line jumps: the upper connector jumps where it crosses the lower; off by default', () => {
    const h = conn('h', { route: 'straight' }, [{ x: 0, y: 50 }, { x: 200, y: 50 }]);
    const v = conn('v', { route: 'straight', jumps: true }, [{ x: 100, y: 0 }, { x: 100, y: 120 }]);
    const map = jumpedShapes([h, v]);
    expect(map.has(h)).toBe(false);
    const j = map.get(v)!;
    const A = j.subpaths[0].anchors;
    expect(A.length).toBe(4);
    const r = jumpRadius(2);
    expect([A[1].y, A[2].y]).toEqual([50 - r, 50 + r]);
    // The bulge goes left of a vertical run.
    expect(A[1].outX).toBeLessThan(0);
    expect(A[2].inX).toBeLessThan(0);
    // The stored route is untouched; no flag, no jump; the lower never jumps.
    expect(v.subpaths[0].anchors.length).toBe(2);
    expect(jumpedShapes([h, { ...v, connector: { route: 'straight' } }]).size).toBe(0);
    expect(jumpedShapes([v, { ...h, connector: { route: 'straight', jumps: true } }]).get(v)).toBeUndefined();
    // Two lines in lanes 12 apart: one jump over both.
    const h2 = conn('h2', { route: 'straight' }, [{ x: 0, y: 62 }, { x: 200, y: 62 }]);
    const two = jumpedShapes([h, h2, v]).get(v)!.subpaths[0].anchors;
    expect(two.length).toBe(4);
    expect([two[1].y, two[2].y]).toEqual([50 - r, 62 + r]);
  });

  test('dragging one end onto another shape attaches it there; the other end stays', () => {
    const a = rect('a', 0, 0, 100, 60);
    const b = rect('b', 400, 0, 100, 60);
    const c = rect('c', 400, 300, 100, 60);
    const before = routed([a, b, c, conn('k', { route: 'straight', from: RIGHT('a'), to: LEFT('b') })]);
    const k = before[3];
    // Drag the end (Direct Selection) into shape c.
    const dragged = { ...k, subpaths: [{ closed: false, anchors: [k.subpaths[0].anchors[0], { x: 450, y: 320, kind: 'corner' as const }] }] };
    const after = settleConnectors(before, [a, b, c, dragged]);
    expect(after[3].connector!.from).toEqual(RIGHT('a'));
    expect(after[3].connector!.to!.id).toBe('c');
    expect(ends(after[3])[0]).toEqual([100, 30]);
    // Dropped on nothing: that end is free where it was dropped.
    const free = { ...k, subpaths: [{ closed: false, anchors: [k.subpaths[0].anchors[0], { x: 250, y: 200, kind: 'corner' as const }] }] };
    const out = settleConnectors(before, [a, b, c, free]);
    expect(out[3].connector!.from).toEqual(RIGHT('a'));
    expect(out[3].connector!.to).toBeUndefined();
    expect(ends(out[3])).toEqual([[100, 30], [250, 200]]);
  });

  test('a label sits above the line at its place and follows the connector', () => {
    const a = rect('a', 0, 0, 100, 60);
    const b = rect('b', 400, 0, 100, 60);
    const k = conn('k', { route: 'straight', from: RIGHT('a'), to: LEFT('b'), label: { text: 'Hi', at: 0.5, size: 12 } });
    const glyph = { ...rect('L', 0, 0, 20, 10), labelFor: 'k' };
    const first = routed([a, b, k]);
    const lb = placeLabel(glyph, first[2]);
    const box = shapeBox(lb)!;
    // Middle of 100..400 at y 30; above by half its height + 1 (half the
    // line) + 3 (a quarter of 12).
    expect(box.x + box.width / 2).toBeCloseTo(250, 6);
    expect(box.y + box.height / 2).toBeCloseTo(30 - (5 + 1 + 3), 6);
    const before = [...first, lb];
    // Shape b moves down: the label rides along.
    const after = settleConnectors(before, [a, move(b, 0, 100), first[2], lb]);
    const nb = shapeBox(after[3])!;
    expect(nb.y + nb.height / 2).not.toBeCloseTo(box.y + box.height / 2, 3);
    // Dragged on its own toward the start: it slides along the line.
    const slid = settleConnectors(before, [a, b, first[2], move(lb, -100, 40)]);
    expect(slid[2].connector!.label!.at).toBeCloseTo(1 / 6, 3);
    expect(shapeBox(slid[3])!.y + shapeBox(slid[3])!.height / 2).toBeCloseTo(21, 6);
    // A pasted copy (new, not in its place) is a plain shape.
    const pasted = settleConnectors(before, [...before, { ...move(lb, 30, 30), id: 'L2' }]);
    expect(pasted[4].labelFor).toBeUndefined();
    // The label shape deleted: the connector's label goes with it.
    const gone = settleConnectors(before, [a, b, first[2]]);
    expect(gone[2].connector!.label).toBeUndefined();
    expect(gone[2].connector!.from).toEqual(RIGHT('a'));
  });

  test('labels are not obstacles, and a label keeps its link through a move', () => {
    const lb = { ...rect('L', 230, 25, 40, 10), labelFor: 'k' };
    const sub = routeSubpath('elbow', { x: 100, y: 30 }, { x: 400, y: 30 }, { x: 1, y: 0 }, { x: -1, y: 0 }, { all: [lb], own: new Set() });
    expect(sub.anchors.every((p) => p.y === 30)).toBe(true);
    expect(move(lb, 5, 5).labelFor).toBe('k');
  });
});
