import type { PathSpec } from '../stroke/bezier-path';
import { instanceParts, symbolMaster } from './symbols';

/**
 * symbol-library — the drawing's symbols as a list of their own (v0.228.7),
 * beside the instances that carry `SymbolLink`s (symbols.ts).
 *
 * Without it a symbol lived only through its copies: delete the last one and
 * the symbol was gone. The library keeps each symbol's master artwork (in
 * symbol space), its name, and outlives its copies. Instances stay as they
 * are; the library is merged with whatever instances say on load, so
 * drawings made before it (and shapes pasted in from another drawing) get
 * entries without any migration.
 */

export interface SymbolDef {
  id: string;
  name: string;
  /** The master artwork, symbol space. */
  master: PathSpec[];
}

/** A symbol as the Symbols panel lists it. */
export interface SymbolEntry extends SymbolDef {
  /** Instances in the drawing. */
  instances: number;
}

type Layers = readonly { paths?: readonly PathSpec[] }[];

/** Stored library data, cleaned: well-formed entries only, ids unique. */
export function sanitizeSymbolLibrary(raw: unknown): SymbolDef[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: SymbolDef[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const { id, name, master } = r as Partial<SymbolDef>;
    if (typeof id !== 'string' || !id || seen.has(id) || !Array.isArray(master)) continue;
    const parts = master.filter((p) => p && typeof p === 'object' && Array.isArray((p as PathSpec).subpaths));
    if (!parts.length) continue;
    seen.add(id);
    out.push({ id, name: typeof name === 'string' && name.trim() ? name.trim().slice(0, 60) : 'Symbol', master: JSON.parse(JSON.stringify(parts)) as PathSpec[] });
  }
  return out;
}

/** How many instances each symbol has in `layers`. */
export function instanceCounts(layers: Layers): Map<string, number> {
  const inst = new Map<string, Set<string>>();
  for (const l of layers) {
    for (const p of l.paths ?? []) {
      if (!p.symbol) continue;
      let s = inst.get(p.symbol.id);
      if (!s) inst.set(p.symbol.id, (s = new Set()));
      s.add(p.symbol.instance);
    }
  }
  return new Map([...inst].map(([k, v]) => [k, v.size]));
}

/**
 * The library plus every symbol the instances use that it lacks (master taken
 * from an instance), in library order then first-seen order.
 */
export function mergeLibrary(lib: readonly SymbolDef[], layers: Layers): SymbolDef[] {
  const out = lib.map((d) => ({ ...d, master: JSON.parse(JSON.stringify(d.master)) as PathSpec[] }));
  const have = new Set(out.map((d) => d.id));
  for (const l of layers) {
    for (const p of l.paths ?? []) {
      const s = p.symbol;
      if (!s || have.has(s.id)) continue;
      const master = symbolMaster(layers, s.id);
      if (!master?.length) continue;
      have.add(s.id);
      out.push({ id: s.id, name: s.name, master: master.map(stripInstance) });
    }
  }
  return out;
}

/** The panel's list: the merged library with instance counts. */
export function symbolEntries(lib: readonly SymbolDef[], layers: Layers): SymbolEntry[] {
  const counts = instanceCounts(layers);
  return mergeLibrary(lib, layers).map((d) => ({ ...d, instances: counts.get(d.id) ?? 0 }));
}

/** A master part keeps its symbol id and name but no instance placement. */
function stripInstance(p: PathSpec): PathSpec {
  if (!p.symbol) return p;
  return { ...p, symbol: { ...p.symbol, instance: '', transform: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 } } };
}

/** The master to place / list for `id`: the library's, else an instance's. */
export function libraryMaster(lib: readonly SymbolDef[], layers: Layers, id: string): PathSpec[] | null {
  const d = lib.find((x) => x.id === id);
  if (d) return JSON.parse(JSON.stringify(d.master)) as PathSpec[];
  return symbolMaster(layers, id);
}

/** Add or replace a library entry. */
export function upsertSymbol(lib: readonly SymbolDef[], def: SymbolDef): SymbolDef[] {
  const copy = { ...def, master: JSON.parse(JSON.stringify(def.master)) as PathSpec[] };
  const i = lib.findIndex((d) => d.id === def.id);
  if (i < 0) return [...lib, copy];
  return lib.map((d, k) => (k === i ? copy : d));
}

/**
 * Rename symbol `id`: the new library, and the new paths of every layer that
 * has instances of it (by index into `layers`).
 */
export function renameSymbol(lib: readonly SymbolDef[], layers: Layers, id: string, name: string): { lib: SymbolDef[]; layers: Map<number, PathSpec[]> } {
  const clean = name.trim().slice(0, 60) || 'Symbol';
  const merged = mergeLibrary(lib, layers);
  const nextLib = merged.map((d) => (d.id === id ? { ...d, name: clean } : d));
  const changed = new Map<number, PathSpec[]>();
  layers.forEach((l, li) => {
    const paths = l.paths ?? [];
    if (!paths.some((p) => p.symbol?.id === id)) return;
    changed.set(li, paths.map((p) => {
      const c = JSON.parse(JSON.stringify(p)) as PathSpec;
      if (c.symbol?.id === id) c.symbol.name = clean;
      return c;
    }));
  });
  return { lib: nextLib, layers: changed };
}

/** Remove `id` from the library; refused (null) while instances remain. */
export function deleteSymbol(lib: readonly SymbolDef[], layers: Layers, id: string): SymbolDef[] | null {
  if ((instanceCounts(layers).get(id) ?? 0) > 0) return null;
  return lib.filter((d) => d.id !== id);
}

/** A unique "Symbol n" name among `lib`. */
export function nextSymbolName(lib: readonly { name: string }[]): string {
  const used = new Set(lib.map((d) => d.name));
  let n = 1;
  while (used.has(`Symbol ${n}`)) n++;
  return `Symbol ${n}`;
}

/** Indices of the parts of one instance of `id` on `paths`, or [] (for selecting a placed copy). */
export function firstInstance(paths: readonly PathSpec[], id: string): number[] {
  const i = paths.findIndex((p) => p.symbol?.id === id);
  return i < 0 ? [] : instanceParts(paths, i);
}
