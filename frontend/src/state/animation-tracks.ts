import { pathToNode } from '../engine/anim/motion-tree';
import type { LayerMeta } from '../engine/paint-engine';

/**
 * animation-tracks — the exposure-sheet model (docs/animation-tracks-spec.md).
 *
 * Layers are TRACKS (rows), columns are frames of time. A track is a top-level
 * group carrying `animTrack`, and its children are its SHEETS; any other
 * top-level node is a static track that shows on every column. A column can be
 * empty for a track — gaps are the point, since that's how a colour track sits
 * still under a line track that changes every frame.
 *
 * Pure maths over layer metadata: no store, no engine, no pixels. The flipbook
 * timeline is the same maths one nesting level up (see `tracksOf(..., {
 * flipbook: true })`), which is what lets tracks land additively.
 */

export interface Sheet {
  id: string;
  /** First column this sheet appears on. */
  start: number;
  /** How many columns it covers. */
  hold: number;
}

export interface Track {
  id: string;
  /** 'sheets' = a track group with drawings over time; 'static' = always on. */
  kind: 'sheets' | 'static';
  sheets: Sheet[];
}

const holdOf = (n: LayerMeta): number => Math.max(1, Math.round(n.holdFrames ?? 1));

/**
 * True when the document uses tracks. Derived from the data rather than a
 * stored mode flag, so the two can never disagree: no track groups ⇒ flipbook.
 */
export function isTracksDoc(layers: LayerMeta[]): boolean {
  return layers.some((n) => n.kind === 'group' && n.animTrack);
}

/** Lay a track group's children out in columns, packing where no start is set. */
function sheetsOf(children: LayerMeta[]): Sheet[] {
  const out: Sheet[] = [];
  let next = 0;
  for (const child of children) {
    const hold = holdOf(child);
    // An explicit start pins the sheet; the ones after it carry on from there,
    // so dragging one sheet doesn't silently restack the rest.
    const start = child.animStart == null ? next : Math.max(0, Math.round(child.animStart));
    out.push({ id: child.id, start, hold });
    next = start + hold;
  }
  return out;
}

/**
 * Read the layer stack as tracks, bottom-first. With `flipbook`, every
 * top-level node is instead its own single-sheet track packed end to end —
 * the compatibility view of a document that has no track groups.
 */
export function tracksOf(layers: LayerMeta[], opts: { flipbook?: boolean } = {}): Track[] {
  if (opts.flipbook) {
    const sheets = sheetsOf(layers);
    return layers.map((n, i) => ({ id: n.id, kind: 'sheets' as const, sheets: [sheets[i]] }));
  }
  return layers.map((n) =>
    n.kind === 'group' && n.animTrack
      ? { id: n.id, kind: 'sheets' as const, sheets: sheetsOf(n.children ?? []) }
      : { id: n.id, kind: 'static' as const, sheets: [] },
  );
}

/** Columns in the timeline: as long as the longest track. Static tracks add none. */
export function columnCount(tracks: Track[]): number {
  let end = 0;
  for (const t of tracks) for (const s of t.sheets) end = Math.max(end, s.start + s.hold);
  return end;
}

/** The sheet a track shows at `column`, or null where it has a gap. */
export function sheetAtColumn(track: Track, column: number): Sheet | null {
  for (const s of track.sheets) if (column >= s.start && column < s.start + s.hold) return s;
  return null;
}

/**
 * What draws at `column`: one entry per track that has something there, in
 * document order (bottom-first), plus every static track. This is exactly the
 * set the compositor needs — which nodes may draw, and for a track group,
 * which child.
 */
export function sheetsAtColumn(
  tracks: Track[],
  column: number,
): { trackId: string; sheetId: string }[] {
  const out: { trackId: string; sheetId: string }[] = [];
  for (const t of tracks) {
    if (t.kind === 'static') {
      out.push({ trackId: t.id, sheetId: t.id });
      continue;
    }
    const s = sheetAtColumn(t, column);
    if (s) out.push({ trackId: t.id, sheetId: s.id });
  }
  return out;
}

/** The track a layer belongs to — itself, or the track group holding it. */
export function trackOfLayer(layers: LayerMeta[], layerId: string): Track | null {
  const tracks = tracksOf(layers);
  for (let i = 0; i < layers.length; i++) {
    const n = layers[i];
    if (n.id === layerId) return tracks[i];
    if (n.children && pathToNode(n.children, layerId).length) return tracks[i];
  }
  return null;
}
