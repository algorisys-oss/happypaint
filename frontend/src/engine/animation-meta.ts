/**
 * animation-meta — the animation fields that ride on a layer node, in ONE
 * place (docs/animation-spec.md, docs/animation-tracks-spec.md).
 *
 * These are optional metadata bolted onto the layer tree, which is what let
 * Animation Assist and then tracks land additively. The cost of that is a
 * standing trap: every serializer walks the tree in two branches — one for a
 * group, one for a layer — and a field added to only one of them is lost with
 * no error anywhere. That really happened: `.happypaint` files dropped holds,
 * roles and `animTrack` outright, so a saved exposure sheet reopened as a
 * flipbook and a saved flipbook reopened with every frame back on 1s.
 *
 * So the field list lives here and the serializers spread it. Adding a field
 * means adding it once, and the test below it pins that both node kinds carry
 * the same set. Its only import is the pure motion maths, so it stays testable
 * without a GL context.
 */

import { cloneMotion, type AnimMotion } from './anim/motion';

export interface AnimNodeMeta {
  /** How many timeline columns this drawing covers (absent ⇒ 1). */
  holdFrames?: number;
  /** Groups only: this group is a TRACK and its children are its sheets. */
  animTrack?: boolean;
  /** The column this sheet is pinned to (absent ⇒ packed after the previous). */
  animStart?: number;
  /** Shows under/over every frame instead of being one (flipbook documents). */
  animRole?: 'background' | 'foreground';
  /** Keyframed movement of the whole node (A1, engine/anim/motion.ts). */
  animMotion?: AnimMotion;
}

/** The longest a drawing can be held, in frames (2½ minutes at 24 fps). */
export const MAX_HOLD = 3600;

/** Every animation field, in serialization order — the list to extend. */
export const ANIM_META_FIELDS = ['holdFrames', 'animTrack', 'animStart', 'animRole', 'animMotion'] as const;

/**
 * Pick the animation metadata off a node, for a serializer to spread into its
 * output. Absent fields stay absent (they are all optional and default-y), so
 * this adds nothing to a document that never enabled animation.
 *
 * `animTrack` is meaningful only on a group, but it is copied uncritically:
 * the writer's job is to preserve what the node says, and the model already
 * decides what counts as a track (`isTracksDoc` requires `kind === 'group'`).
 */
export function animMetaOf(node: Partial<AnimNodeMeta>): AnimNodeMeta {
  const out: AnimNodeMeta = {};
  if (node.holdFrames !== undefined) out.holdFrames = node.holdFrames;
  if (node.animTrack !== undefined) out.animTrack = node.animTrack;
  if (node.animStart !== undefined) out.animStart = node.animStart;
  if (node.animRole !== undefined) out.animRole = node.animRole;
  // A deep copy, unlike the scalars above: the key arrays would otherwise be
  // shared between the engine, the store's reconcile and history entries.
  const motion = cloneMotion(node.animMotion);
  if (motion) out.animMotion = motion;
  return out;
}
