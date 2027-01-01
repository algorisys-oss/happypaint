/**
 * shape-pose-view — the Select Shape tool on shapes that are moving (animation
 * A1, slice 7). A shape is edited where it was drawn, but seen, picked and
 * dragged where its motion puts it at the playhead. With nothing moving, every
 * function here hands back what it was given.
 */

import { unwrap } from 'solid-js/store';
import type { MotionAt } from '../../engine/anim/motion';
import { beforeMotion, chainScale, throughMotion, type Pt } from '../../engine/anim/motion-tree';
import { poseShapes, shapeMotionId } from '../../engine/anim/shape-pose';
import { affinePathSpec, composeAffine, type Affine, type PathSpec } from '../../engine/stroke/bezier-path';
import type { VectorNode } from '../../engine/vector/vector-tree';
import { movesOn } from '../../state/animation-motion';
import { animationState, previewForColumn } from '../../state/animation-store';
import { documentState, findLayerMeta } from '../../state/document-store';
import { shapeLevels } from '../../state/shape-motion';
import { liveVectorSelection } from '../../state/vector-selection-store';

/** The space an edit works in: canvas points in, drawn points out. */
export interface EditSpace {
  /** Nothing moves: canvas and drawing are the same. */
  rest: boolean;
  /** How much larger than drawn it shows. */
  scale: number;
  to(p: Pt): Pt;
  from(p: Pt): Pt;
  /**
   * What an edit `map` must really do to the shapes for the picture to follow
   * it. Their pivot goes with them, and turning about a new point shifts what
   * is shown: this takes that shift back out.
   */
  held(map: Affine): Affine;
}

/** Nothing moves. */
export const REST_SPACE: EditSpace = { rest: true, scale: 1, to: (p) => p, from: (p) => p, held: (m) => m };

/** The space of the shapes selected on `layerId`; of the `'layer'` they are on
 *  (a marquee, a cut, a brush's track); or of one shape, by index. */
export function editSpace(layerId: string, of: 'selection' | 'layer' | number = 'selection'): EditSpace {
  if (!animationState.enabled) return REST_SPACE;
  const layer = findLayerMeta(layerId);
  if (!layer) return REST_SPACE;
  const picked = of === 'layer' ? [] : of === 'selection' ? liveVectorSelection(layerId, layer.paths?.length ?? 0) : [of];
  const unit = picked.length ? shapeLevels(layer, picked).at(-1) : undefined;
  // Only what is selected whole takes its pivot along.
  const whole = !!unit && unit.shape!.ids.length === picked.length;
  return spaceOf(movesOn(unit ?? layer), whole && !unit.animMotion?.route ? previewForColumn().shapes[unit.id] : undefined);
}

/** From the layer (where a cut or a brush's track is kept) to one of its shapes
 *  as it was drawn. */
export function shapeInLayer(layerId: string, index: number): EditSpace {
  const layer = animationState.enabled ? findLayerMeta(layerId) : null;
  const unit = layer?.shapeMotion ? shapeLevels(layer, [index]).at(-1) : undefined;
  return unit ? spaceOf(movesOn(unit).slice(movesOn(layer!).length)) : REST_SPACE;
}

function spaceOf(chain: MotionAt[], own?: MotionAt): EditSpace {
  if (!chain.length) return REST_SPACE;
  return { rest: false, scale: chainScale(chain), to: (p) => beforeMotion(chain, p), from: (p) => throughMotion(chain, p), held: (m) => (own ? heldMap(m, own) : m) };
}

/** `spec`, drawn in one space, as it would be drawn in another to show in the
 *  same place. */
export function respace(spec: PathSpec, from: EditSpace, to: EditSpace): PathSpec {
  if (from.rest && to.rest) return spec;
  const at = (x: number, y: number) => to.to(from.from({ x, y }));
  const o = at(0, 0);
  const i = at(1, 0);
  const j = at(0, 1);
  return affinePathSpec(spec, { a: i.x - o.x, b: i.y - o.y, c: j.x - o.x, d: j.y - o.y, e: o.x, f: o.y });
}

/** `map` with the shift that its own motion `m` would add taken out. */
export function heldMap(map: Affine, m: MotionAt): Affine {
  const gx = map.a * m.px + map.c * m.py + map.e - m.px;
  const gy = map.b * m.px + map.d * m.py + map.f - m.py;
  const c = Math.cos(m.rot) * m.scale;
  const s = Math.sin(m.rot) * m.scale;
  return composeAffine({ a: 1, b: 0, c: 0, d: 1, e: c * gx - s * gy - gx, f: s * gx + c * gy - gy }, map);
}

/** The layer's shapes as they show now, inside the layer. */
export function shownPaths(v: { id: string; paths: PathSpec[]; tree?: VectorNode[] }): PathSpec[] {
  if (!animationState.enabled || !findLayerMeta(v.id)?.shapeMotion) return v.paths;
  const { shapes } = previewForColumn();
  void documentState.contentVersion; // what shows changes with any edit
  // Worked out afresh: the store rewrites its objects in place, so nothing can
  // be remembered by object.
  const posed = poseShapes(unwrap(v.paths), unwrap(v.tree), (id) => shapes[shapeMotionId(v.id, id)]).paths;
  // A solid remade with more faces has no place-for-place match: pick as drawn.
  return posed.length === v.paths.length ? posed : v.paths;
}

/** Draw overlay marks made for the drawn shapes where the shapes show. */
export function drawInSpace(ctx: CanvasRenderingContext2D, space: EditSpace, toDoc: (p: Pt) => Pt, toScreen: (p: Pt) => Pt, draw: () => void): void {
  if (space.rest) return draw();
  const at = (x: number, y: number) => toScreen(space.from(toDoc({ x, y })));
  const o = at(0, 0);
  const i = at(1000, 0);
  const j = at(0, 1000);
  ctx.save();
  ctx.transform((i.x - o.x) / 1000, (i.y - o.y) / 1000, (j.x - o.x) / 1000, (j.y - o.y) / 1000, o.x, o.y);
  draw();
  ctx.restore();
}
