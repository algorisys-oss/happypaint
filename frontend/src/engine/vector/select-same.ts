import type { PathSpec } from '../stroke/bezier-path';

/**
 * select-same — Illustrator's Select ▸ Same (v0.252.11): from the selected
 * shapes, select every shape on the layer that shares an attribute with one
 * of them — its fill colour, stroke colour, stroke weight, fill and stroke
 * together, its whole appearance, or the symbol it is a copy of.
 *
 * Colours compare at 8 bits a channel, so a colour that went through a
 * colour picker or a file still matches. Opacity is not part of a colour
 * (Illustrator's rule too); "None" matches None. A gradient matches the same
 * gradient.
 */

export type SameKind = 'fill' | 'stroke' | 'stroke-weight' | 'fill-stroke' | 'appearance' | 'symbol';

/** `short` is the Path ▾ menu's chip; `label` names it everywhere else. */
export const SAME_KINDS: readonly { kind: SameKind; label: string; short: string }[] = [
  { kind: 'fill', label: 'Fill colour', short: 'Fill' },
  { kind: 'stroke', label: 'Stroke colour', short: 'Stroke' },
  { kind: 'stroke-weight', label: 'Stroke weight', short: 'Weight' },
  { kind: 'fill-stroke', label: 'Fill & stroke', short: 'Fill & stroke' },
  { kind: 'appearance', label: 'Appearance', short: 'Appearance' },
  { kind: 'symbol', label: 'Symbol', short: 'Symbol' },
];

const rgb = (c: readonly number[]): string => c.slice(0, 3).map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)).join(',');

function fillKey(s: PathSpec): string {
  const f = s.fill;
  if (!f) return 'none';
  if (f.gradient) return `g:${JSON.stringify(f.gradient)}`;
  return `c:${rgb(f.color)}`;
}

function strokeKey(s: PathSpec): string {
  return s.stroke ? `c:${rgb(s.stroke.color)}` : 'none';
}

/** The weight, to a hundredth of a pixel. */
function weightKey(s: PathSpec): string {
  return s.stroke ? String(Math.round(s.stroke.size * 100) / 100) : 'none';
}

/** Everything that styles the shape, nothing that places it. */
function appearanceKey(s: PathSpec): string {
  const { subpaths: _g, id: _i, hidden: _h, locked: _l, symbol: _s, ...style } = s;
  return canon(style);
}

/** JSON with every object's keys sorted, so key order never matters. */
function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canon(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** The attribute `kind` compares, or null when the shape has nothing to compare. */
export function sameKey(s: PathSpec, kind: SameKind): string | null {
  switch (kind) {
    case 'fill':
      return fillKey(s);
    case 'stroke':
      return strokeKey(s);
    case 'stroke-weight':
      return weightKey(s);
    case 'fill-stroke':
      return `${fillKey(s)}|${strokeKey(s)}`;
    case 'appearance':
      return appearanceKey(s);
    case 'symbol':
      return s.symbol ? s.symbol.id : null;
  }
}

/**
 * The indices of `paths` that match any of `picked` on `kind` (the picked
 * shapes included). `skip` leaves out shapes that cannot be selected (hidden,
 * locked, in a locked group).
 */
export function selectSame(paths: readonly PathSpec[], picked: readonly number[], kind: SameKind, skip: (i: number) => boolean = () => false): number[] {
  const keys = new Set<string>();
  for (const i of picked) {
    const k = paths[i] ? sameKey(paths[i], kind) : null;
    if (k !== null) keys.add(k);
  }
  if (!keys.size) return [];
  const out: number[] = [];
  paths.forEach((p, i) => {
    if (skip(i)) return;
    const k = sameKey(p, kind);
    if (k !== null && keys.has(k)) out.push(i);
  });
  return out;
}
