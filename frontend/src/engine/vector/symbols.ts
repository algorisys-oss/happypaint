import { affinePathSpec, type Affine, type PathSpec } from '../stroke/bezier-path';
import { invertAffine } from './gradient';

/**
 * symbols — Illustrator's symbols on vector layers.
 *
 * A symbol instance is a set of ordinary path objects (its *parts*) that each
 * carry a `SymbolLink`: which symbol, which instance, and the instance's
 * transform (symbol space → document). Everything that already works on path
 * objects — drawing, hit testing, export, gradients, the transforms — works on
 * an instance unchanged, because the parts are plain paths.
 *
 * There is no separate library: the symbol's master artwork is any instance
 * mapped back through the inverse of its transform. `affinePathSpec` composes
 * the link's transform, so every move, scale and rotate keeps it right.
 *
 * Editing works the way Illustrator's Redefine Symbol does: change one
 * instance (points, colours, add or remove parts), then Redefine Symbol
 * rebuilds every other instance from it, each keeping its own placement.
 */

export interface SymbolLink {
  /** The symbol, shared by all its instances. */
  id: string;
  /** Display name ("Symbol 1"). */
  name: string;
  /** This instance; its parts share it. */
  instance: string;
  /** Symbol space → document, for this instance. */
  transform: Affine;
}

export const IDENTITY: Affine = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

/** A short random id. */
export function newSymbolId(): string {
  return Math.random().toString(36).slice(2, 10);
}

/** A copy of `spec` with no symbol link and no shape id (results of
 *  geometry operations are new shapes: nothing links to them yet). */
export function unlinked(spec: PathSpec): PathSpec {
  if (!spec.symbol && !spec.id) return spec;
  const { symbol: _drop, id: _id, ...rest } = spec;
  void _drop;
  void _id;
  return rest;
}

/** Turn `specs` into one instance of a new symbol (identity placement). */
export function makeSymbol(specs: PathSpec[], name: string, id = newSymbolId(), instance = newSymbolId()): PathSpec[] {
  // The shape keeps its own id: text linked to it stays linked.
  return specs.map((s) => ({
    ...JSON.parse(JSON.stringify(unlinked(s))),
    ...(s.id ? { id: s.id } : {}),
    symbol: { id, name, instance, transform: { ...IDENTITY } },
  }));
}

/** Indices of every part of the instance object `i` belongs to (just `i` if none). */
export function instanceParts(paths: readonly PathSpec[], i: number): number[] {
  const link = paths[i]?.symbol;
  if (!link) return i >= 0 && i < paths.length ? [i] : [];
  const out: number[] = [];
  paths.forEach((p, k) => {
    if (p.symbol?.instance === link.instance && p.symbol.id === link.id) out.push(k);
  });
  return out;
}

/** `indices` grown to whole instances, sorted. */
export function expandToInstances(paths: readonly PathSpec[], indices: readonly number[]): number[] {
  const out = new Set<number>();
  for (const i of indices) for (const k of instanceParts(paths, i)) out.add(k);
  return [...out].sort((a, b) => a - b);
}

/** Fresh instance ids for copies, one per original instance (paste,
 *  duplicate); copies also drop the shape id (`PathSpec.id`). */
export function reinstance(specs: PathSpec[], fresh: () => string = newSymbolId): PathSpec[] {
  const map = new Map<string, string>();
  return specs.map((orig) => {
    // A copy is a new shape: the original's id (a link target) stays with it.
    let s = orig;
    if (s.id) {
      const { id: _id, ...rest } = s;
      void _id;
      s = rest;
    }
    if (!s.symbol) return s;
    const key = `${s.symbol.id}/${s.symbol.instance}`;
    if (!map.has(key)) map.set(key, fresh());
    return { ...s, symbol: { ...s.symbol, instance: map.get(key)! } };
  });
}

/** The single instance `indices` is exactly, or null. */
export function soleInstance(paths: readonly PathSpec[], indices: readonly number[]): SymbolLink | null {
  if (!indices.length) return null;
  const link = paths[indices[0]]?.symbol;
  if (!link) return null;
  const parts = instanceParts(paths, indices[0]);
  if (parts.length !== indices.length || !parts.every((k, j) => k === [...indices].sort((a, b) => a - b)[j])) return null;
  return link;
}

/** Symbols used in the given layers, in first-seen order. */
export function symbolsIn(layers: { paths?: readonly PathSpec[] }[]): { id: string; name: string; instances: number }[] {
  const seen = new Map<string, { id: string; name: string; inst: Set<string> }>();
  for (const l of layers) {
    for (const p of l.paths ?? []) {
      const s = p.symbol;
      if (!s) continue;
      let e = seen.get(s.id);
      if (!e) seen.set(s.id, (e = { id: s.id, name: s.name, inst: new Set() }));
      e.inst.add(s.instance);
    }
  }
  return [...seen.values()].map((e) => ({ id: e.id, name: e.name, instances: e.inst.size }));
}

/** A symbol's master artwork (symbol space), from any one instance; null if none. */
export function symbolMaster(layers: readonly { paths?: readonly PathSpec[] }[], id: string): PathSpec[] | null {
  for (const l of layers) {
    const paths = l.paths ?? [];
    const first = paths.findIndex((p) => p.symbol?.id === id);
    if (first < 0) continue;
    const inv = invertAffine(paths[first].symbol!.transform);
    if (!inv) continue;
    return instanceParts(paths, first).map((k) => affinePathSpec(JSON.parse(JSON.stringify(paths[k])) as PathSpec, inv));
  }
  return null;
}

/** A new instance of a master placed by `m` (symbol space → document). */
export function placeInstance(master: PathSpec[], m: Affine, instance = newSymbolId()): PathSpec[] {
  return master.map((p) => {
    const placed = affinePathSpec(p, m);
    return { ...placed, symbol: { ...placed.symbol!, instance } };
  });
}

/**
 * Redefine Symbol: every other instance of the symbol `link` belongs to is
 * rebuilt from the parts at `source` on `sourcePaths`, keeping its own
 * placement and its place in the stacking order (where its lowest part was).
 *
 * Returns the new paths list of each layer that changed (by index into
 * `layers`), or null when the source cannot be inverted.
 */
export function redefineSymbol(
  layers: { paths?: readonly PathSpec[] }[],
  sourcePaths: readonly PathSpec[],
  source: readonly number[],
): Map<number, PathSpec[]> | null {
  const link = soleInstance(sourcePaths, source);
  if (!link) return null;
  const inv = invertAffine(link.transform);
  if (!inv) return null;
  const master = source.map((k) => affinePathSpec(JSON.parse(JSON.stringify(sourcePaths[k])) as PathSpec, inv));
  const out = new Map<number, PathSpec[]>();
  layers.forEach((l, li) => {
    const paths = l.paths ?? [];
    if (!paths.some((p) => p.symbol?.id === link.id && p.symbol.instance !== link.instance)) return;
    const next: PathSpec[] = [];
    const done = new Set<string>();
    for (const p of paths) {
      const s = p.symbol;
      if (!s || s.id !== link.id || s.instance === link.instance) {
        next.push(JSON.parse(JSON.stringify(p)) as PathSpec);
        continue;
      }
      if (done.has(s.instance)) continue; // its parts were rebuilt at its first one
      done.add(s.instance);
      for (const part of placeInstance(master, s.transform, s.instance)) next.push({ ...part, symbol: { ...part.symbol!, name: link.name } });
    }
    out.set(li, next);
  });
  return out;
}

/** The master artwork (symbol space) of the instance made of `indices` on
 *  `paths`, or null when that is not exactly one instance or its placement
 *  cannot be inverted. */
export function instanceMaster(paths: readonly PathSpec[], indices: readonly number[]): PathSpec[] | null {
  const link = soleInstance(paths, indices);
  if (!link) return null;
  const inv = invertAffine(link.transform);
  if (!inv) return null;
  return [...indices].sort((a, b) => a - b).map((k) => affinePathSpec(JSON.parse(JSON.stringify(paths[k])) as PathSpec, inv));
}
