/**
 * effects — live effects on a shape (vector parity Phase 8b, v0.251.0;
 * Illustrator's Effect ▸ Stylize ▸ Drop Shadow and Distort ▸ Roughen).
 *
 * File format (approved 2026-12-16 with Phase 8, additive):
 * `PathSpec.effects`, a list of effects. Absent = none, so existing drawings
 * render the same; an older version of the app ignores the list and draws
 * the shape plain.
 *
 * - **Roughen** changes the outline as drawn: `geometryOf` (live-corners.ts)
 *   applies it after live corners, so drawing, export, hit-testing and the
 *   operations that bake the outline all see the rough edge, while point
 *   editing keeps the clean points. Deterministic: the same shape, size,
 *   detail and seed always give the same edge.
 * - **Drop shadow** is painted under the whole shape — every paint of its
 *   appearance stack at once — by the reader that draws it
 *   (`drawVectorSpecs`, SVG `feDropShadow`, PDF a sharp offset copy). Parts
 *   handed on to other readers carry no shadow (`withoutShadow`).
 *
 * Lengths are document px and scale with the shape (`affineEffects`).
 * Canvas blur: `blur` is the canvas `shadowBlur` at 1:1, i.e. a Gaussian of
 * σ = blur / 2 (SVG stdDeviation).
 */

import { affinePathSpec, composeAffine, flattenSubpath, type PathAnchor, type PathSpec, type Pt, type Subpath } from '../stroke/bezier-path';
import { mapPaints } from './appearance';
import { affineEnvelope, type EnvelopeEffect } from './envelope';
import { affinePuppet, type PuppetEffect } from './puppet';

type Rgb = [number, number, number];

export interface RoughenEffect {
  kind: 'roughen';
  /** How far a point may move, document px (each axis). */
  size: number;
  /** Points per 100 px of outline. */
  detail: number;
  /** Smooth points (curves) instead of corners (a jagged edge). */
  smooth?: boolean;
  /** Fixed when the effect is added, so the edge never changes by itself. */
  seed: number;
  hidden?: boolean;
}

export interface ShadowEffect {
  kind: 'shadow';
  /** Offset, document px. */
  dx: number;
  dy: number;
  /** Softness, document px (canvas shadowBlur; σ = blur / 2). */
  blur: number;
  color: Rgb;
  opacity: number;
  hidden?: boolean;
}

/** Free Distort / Perspective / Envelope (v0.261.0, `envelope.ts`). */
/** Puppet Warp (v0.263.0, `puppet.ts`). */
/** A repeat's frame on a source (v0.264.0, `repeat.ts`). */
export type ShapeEffect = RoughenEffect | ShadowEffect | EnvelopeEffect | PuppetEffect | import('./repeat').RepeatEffect;

export const ROUGHEN_DEFAULT: Omit<RoughenEffect, 'seed'> = { kind: 'roughen', size: 5, detail: 10, smooth: false };
export const SHADOW_DEFAULT: ShadowEffect = { kind: 'shadow', dx: 7, dy: 7, blur: 5, color: [0, 0, 0], opacity: 0.75 };

/** Most points a roughened subpath may have (a huge outline at full detail). */
const MAX_POINTS = 4000;

/** The shape's roughen, if one is on and does something. */
export function roughenOf(spec: PathSpec): RoughenEffect | null {
  for (const e of spec.effects ?? []) if (e.kind === 'roughen' && !e.hidden && e.size > 0 && e.detail > 0) return e;
  return null;
}

/** The shape's drop shadow, if one is on and visible. */
export function shadowOf(spec: PathSpec): ShadowEffect | null {
  for (const e of spec.effects ?? []) if (e.kind === 'shadow' && !e.hidden && e.opacity > 0) return e;
  return null;
}

/** The shape without its drop shadow (the same object when it has none). */
export function withoutShadow(spec: PathSpec): PathSpec {
  if (!spec.effects?.some((e) => e.kind === 'shadow')) return spec;
  const rest = spec.effects.filter((e) => e.kind !== 'shadow');
  const { effects: _e, ...out } = spec;
  void _e;
  return rest.length ? { ...out, effects: rest } : out;
}

/** The shape without its roughen (after the outline was made real). */
export function withoutRoughen(spec: PathSpec): PathSpec {
  if (!spec.effects?.some((e) => e.kind === 'roughen')) return spec;
  const rest = spec.effects.filter((e) => e.kind !== 'roughen');
  const { effects: _e, ...out } = spec;
  void _e;
  return rest.length ? { ...out, effects: rest } : out;
}

/** How far the drawn paint can reach past the stored points because of
 *  effects (roughen moves points by up to `size` on each axis). */
export function roughenPad(spec: PathSpec): number {
  const r = roughenOf(spec);
  return r ? r.size * Math.SQRT2 : 0;
}

/** A small seeded PRNG (mulberry32): the same seed, the same sequence. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Points evenly spaced along a polyline (closed: no repeat of the start). */
function resample(pts: Pt[], closed: boolean, n: number): Pt[] {
  const ring = closed ? [...pts, pts[0]] : pts;
  const cum = [0];
  for (let i = 1; i < ring.length; i++) cum.push(cum[i - 1] + Math.hypot(ring[i].x - ring[i - 1].x, ring[i].y - ring[i - 1].y));
  const L = cum[cum.length - 1];
  const out: Pt[] = [];
  const count = closed ? n : n + 1;
  let j = 1;
  for (let i = 0; i < count; i++) {
    const s = (L * i) / n;
    while (j < ring.length - 1 && cum[j] < s) j++;
    const seg = cum[j] - cum[j - 1] || 1;
    const t = Math.max(0, Math.min(1, (s - cum[j - 1]) / seg));
    out.push({ x: ring[j - 1].x + (ring[j].x - ring[j - 1].x) * t, y: ring[j - 1].y + (ring[j].y - ring[j - 1].y) * t });
  }
  return out;
}

/** One subpath roughened: resampled to `detail` points per 100 px, each
 *  point moved by up to `size` on each axis. */
export function roughenSubpath(sub: Subpath, e: RoughenEffect, index: number): Subpath {
  if (sub.anchors.length < 2) return sub;
  const flat = flattenSubpath(sub, 1);
  if (flat.length < 2) return sub;
  let L = 0;
  for (let i = 1; i < flat.length; i++) L += Math.hypot(flat[i].x - flat[i - 1].x, flat[i].y - flat[i - 1].y);
  if (sub.closed) L += Math.hypot(flat[0].x - flat[flat.length - 1].x, flat[0].y - flat[flat.length - 1].y);
  if (!(L > 0)) return sub;
  const n = Math.max(sub.closed ? 3 : 1, Math.min(MAX_POINTS, Math.round((L * e.detail) / 100)));
  const pts = resample(flat, sub.closed, n);
  const rand = rng((Math.imul(e.seed | 0, 2654435761) ^ Math.imul(index + 1, 40503)) >>> 0);
  const moved = pts.map((p) => ({ x: p.x + (rand() * 2 - 1) * e.size, y: p.y + (rand() * 2 - 1) * e.size }));
  const m = moved.length;
  const anchors: PathAnchor[] = moved.map((p, i) => {
    if (!e.smooth) return { x: p.x, y: p.y, kind: 'corner' };
    // Catmull-Rom handles through the neighbours (an open path's ends keep none).
    const prev = sub.closed ? moved[(i - 1 + m) % m] : moved[i - 1];
    const next = sub.closed ? moved[(i + 1) % m] : moved[i + 1];
    if (!prev || !next) return { x: p.x, y: p.y, kind: 'corner' };
    const tx = (next.x - prev.x) / 6;
    const ty = (next.y - prev.y) / 6;
    return { x: p.x, y: p.y, kind: 'smooth', inX: -tx, inY: -ty, outX: tx, outY: ty };
  });
  return { anchors, closed: sub.closed };
}

const cache = new WeakMap<readonly Subpath[], { key: string; out: Subpath[] }>();

/** `subs` roughened by `e` (cached per outline array and effect). */
export function roughenSubpaths(subs: readonly Subpath[], e: RoughenEffect): Subpath[] {
  const key = `${e.size}|${e.detail}|${e.smooth ? 1 : 0}|${e.seed}`;
  const hit = cache.get(subs);
  if (hit && hit.key === key) return hit.out;
  const out = subs.map((s, i) => roughenSubpath(s, e, i));
  cache.set(subs, { key, out });
  return out;
}

/** Effects under an affine map whose linear part is (a b c d): lengths scale
 *  by k = √|det|, the shadow's offset takes the linear map. */
export function affineEffects(list: readonly ShapeEffect[], m: { a: number; b: number; c: number; d: number; e?: number; f?: number }): ShapeEffect[] {
  const k = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
  return list.map((e) =>
    e.kind === 'roughen'
      ? { ...e, size: e.size * k }
      : e.kind === 'envelope'
        ? // The lattice moves with the shape, translation included (v0.261.0).
          affineEnvelope(e, { a: m.a, b: m.b, c: m.c, d: m.d, e: m.e ?? 0, f: m.f ?? 0 })
        : e.kind === 'puppet'
          ? // The pins move with the shape (v0.263.0).
            affinePuppet(e, { a: m.a, b: m.b, c: m.c, d: m.d, e: m.e ?? 0, f: m.f ?? 0 })
          : e.kind === 'repeat'
            ? // The repeat's layout moves with its source (v0.264.0).
              { ...e, frame: composeAffine({ a: m.a, b: m.b, c: m.c, d: m.d, e: m.e ?? 0, f: m.f ?? 0 }, e.frame) }
            : { ...e, dx: m.a * e.dx + m.c * e.dy, dy: m.b * e.dx + m.d * e.dy, blur: e.blur * k, color: [...e.color] as Rgb },
  );
}

/** A fresh seed for a new roughen. */
export function newSeed(): number {
  return Math.floor(Math.random() * 0x7fffffff);
}

/**
 * The drop shadow as a shape (for writers that cannot blur, i.e. PDF): the
 * shape moved by the offset, every paint in the shadow's colour and opacity.
 * Null when it has no visible shadow. Sharp-edged; overlapping paints
 * (a fill under its stroke) add up where they meet.
 */
export function shadowCopy(spec: PathSpec): PathSpec | null {
  const sh = shadowOf(spec);
  if (!sh) return null;
  const moved = affinePathSpec(withoutShadow(spec), { a: 1, b: 0, c: 0, d: 1, e: sh.dx, f: sh.dy });
  return mapPaints(
    moved,
    (f) => {
      const { gradient: _gr, swatch: _sw, field: _fl, ...rest } = f;
      void _gr;
      void _sw;
      void _fl; // a shadow is one colour, not the field's (v0.268.0)
      return { ...rest, color: [...sh.color] as Rgb, opacity: f.opacity * sh.opacity };
    },
    (s) => (s.kind === 'plain' ? { ...s, color: [...sh.color] as Rgb, opacity: s.opacity * sh.opacity } : s),
  );
}
