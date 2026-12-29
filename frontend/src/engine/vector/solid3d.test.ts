import { describe, expect, test } from 'bun:test';
import type { PathSpec } from '../stroke/bezier-path';
import { clipInfo, type VectorNode } from './vector-tree';
import { DEFAULT_SOLID, expandSolid, lightDir, makeSolid, releaseSolid, settleSolids, shade, solidFaces, solidOf, type SolidOptions } from './solid3d';

const square = (id: string, x: number, y: number, w: number, h: number, color: [number, number, number] = [1, 0, 0]): PathSpec => ({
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
  fill: { color, opacity: 1 },
});

const opts = (o: Partial<SolidOptions> = {}): SolidOptions => ({ ...DEFAULT_SOLID, ...o });

describe('3D solids', () => {
  test('head on, an extrusion is just its front: one face, exactly the shape', () => {
    const f = solidFaces([square('a', 100, 100, 80, 60)], opts({ rx: 0, ry: 0, rz: 0 }));
    expect(f).toHaveLength(1);
    const A = f[0].subpaths[0].anchors;
    expect(A.map((p) => [Math.round(p.x * 1000) / 1000, Math.round(p.y * 1000) / 1000])).toEqual([
      [100, 100],
      [180, 100],
      [180, 160],
      [100, 160],
    ]);
  });

  test('the default three-quarter view shows the front and two sides, back to front', () => {
    const f = solidFaces([square('a', 100, 100, 80, 60)], opts());
    expect(f).toHaveLength(3);
    // The cap (4 corners, the shape's own anchors) comes last: it is nearest.
    expect(f[f.length - 1].subpaths[0].anchors).toHaveLength(4);
    // Faces are shaded differently.
    const colours = new Set(f.map((q) => JSON.stringify(q.fill!.color)));
    expect(colours.size).toBe(3);
    // Every face carries a hairline of its own colour (no seams).
    for (const q of f) expect(q.stroke!.color).toEqual(q.fill!.color);
  });

  test('turned round, the back shows instead of the front', () => {
    const f = solidFaces([square('a', 100, 100, 80, 60)], opts({ rx: 0, ry: 180, rz: 0 }));
    expect(f).toHaveLength(1);
  });

  test('an open line extrudes to a ribbon seen from both sides', () => {
    const line: PathSpec = { id: 'l', subpaths: [{ closed: false, anchors: [{ x: 0, y: 0, kind: 'corner' }, { x: 100, y: 0, kind: 'corner' }] }], stroke: { kind: 'plain', brushId: '', size: 2, color: [0, 0, 1], opacity: 1 } };
    expect(solidFaces([line], opts({ rx: 40, ry: 0, rz: 0 }))).toHaveLength(1);
    expect(solidFaces([line], opts({ rx: -40, ry: 0, rz: 0 }))).toHaveLength(1);
  });

  test('a hole extrudes inward walls: a ring turned shows an inner wall', () => {
    const ring: PathSpec = {
      id: 'r',
      fillRule: 'evenodd',
      subpaths: [square('o', 0, 0, 100, 100).subpaths[0], square('i', 30, 30, 40, 40).subpaths[0]],
      fill: { color: [0, 1, 0], opacity: 1 },
    };
    // Turned about y: the outer box shows one side wall, the hole the opposite inner wall.
    const f = solidFaces([ring], opts({ rx: 0, ry: 30, rz: 0 }));
    expect(f).toHaveLength(3);
  });

  test('revolve: a full turn has no caps; a half turn shows a cap', () => {
    const prof = square('p', 50, 0, 40, 100);
    const full = solidFaces([prof], opts({ kind: 'revolve', segments: 16, sweep: 360 }));
    expect(full.length).toBeGreaterThan(10);
    expect(full.every((q) => q.subpaths[0].anchors.length === 4)).toBe(true);
    const half = solidFaces([prof], opts({ kind: 'revolve', segments: 16, sweep: 180, rx: 0, ry: 0, rz: 0 }));
    expect(half.length).toBeGreaterThan(0);
  });

  test('lit from the top left: a face toward the light is brighter than one away', () => {
    const o = opts({ shading: 'diffuse' });
    const L = lightDir(o);
    const toward = shade([1, 0, 0], L, o)[0];
    const away = shade([1, 0, 0], [-L[0], -L[1], Math.max(0, -L[2])], o)[0];
    expect(toward).toBeGreaterThan(away);
    expect(away).toBeGreaterThanOrEqual(o.ambient - 1e-9);
  });

  test('stored options are coerced', () => {
    expect(solidOf({ id: 'g', name: 'g', solid3d: { ...DEFAULT_SOLID, depth: 1e9, kind: 'nope' as never } })).toMatchObject({ depth: 2000, kind: 'extrude' });
    expect(solidOf({ id: 'g', name: 'g' })).toBeNull();
  });

  test('settle makes the faces, keeps the profile, is stable, and follows an edit', () => {
    const paths = [square('a', 100, 100, 80, 60)];
    const tree0: VectorNode[] = [{ kind: 'shape', id: 'a' }];
    const made = makeSolid(tree0, new Set(['a']), '3D 1')!;
    const s1 = settleSolids(made.tree, paths);
    const faces = s1.paths.filter((p) => p.solidFace);
    expect(faces).toHaveLength(3);
    expect(s1.paths.find((p) => p.id === 'a')).toBe(paths[0]);
    // The profile is not drawn; the faces are.
    const ci = clipInfo(s1.tree)!;
    expect(ci.profileIds?.has('a')).toBe(true);
    for (const f of faces) expect(ci.profileIds?.has(f.id!)).toBe(false);
    // Settling again changes nothing.
    const s2 = settleSolids(s1.tree as VectorNode[], s1.paths);
    expect(s2.paths).toBe(s1.paths);
    // A moved profile: the faces move.
    const moved = s1.paths.map((p) => (p.id === 'a' ? square('a', 200, 100, 80, 60) : p));
    const s3 = settleSolids(s1.tree as VectorNode[], moved);
    const f3 = s3.paths.filter((p) => p.solidFace);
    expect(f3[f3.length - 1].subpaths[0].anchors[0].x).toBeGreaterThan(faces[faces.length - 1].subpaths[0].anchors[0].x + 50);
  });

  test('release brings the flat shape back; expand keeps the faces and drops the profile', () => {
    const paths = [square('a', 100, 100, 80, 60)];
    const made = makeSolid([{ kind: 'shape', id: 'a' }], new Set(['a']), '3D 1')!;
    const s1 = settleSolids(made.tree, paths);
    const rel = releaseSolid(s1.tree!, s1.paths, made.groupId);
    expect(rel.paths.map((p) => p.id)).toEqual(['a']);
    expect(clipInfo(rel.tree)?.profileIds).toBeUndefined();
    const exp = expandSolid(s1.tree!, s1.paths, made.groupId);
    expect(exp.paths.some((p) => p.id === 'a')).toBe(false);
    expect(exp.paths).toHaveLength(3);
    expect(exp.paths.every((p) => !p.solidFace)).toBe(true);
    // Settling the expanded group makes nothing more.
    expect(settleSolids(exp.tree, exp.paths).paths).toHaveLength(3);
  });
});
