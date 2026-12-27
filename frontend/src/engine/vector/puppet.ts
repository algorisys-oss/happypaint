/**
 * puppet — Puppet Warp as a live effect on a shape (vector Phase 3, part 3,
 * v0.263.0; Illustrator's Puppet Warp tool).
 *
 * Pins are put on a shape and dragged: the shape bends like a sheet of
 * rubber, each pin carrying the shape near it, the rest following smoothly.
 * A pin left where it was holds that part still.
 *
 * File format (approved 2026-12-27 for all of Phase 3, additive): one more
 * kind in `PathSpec.effects`. Absent = no warp, so every saved drawing looks
 * as before; an older app version ignores the unknown effect and draws the
 * shape unwarped.
 *
 * The map is rigid moving least squares (Schaefer, McPhail & Warren, "Image
 * Deformation Using Moving Least Squares", SIGGRAPH 2006). For a point v,
 * pin i at rest p_i now at q_i weighs w_i = 1 / |p_i − v|²; with the weighted
 * centres p* and q*, and p̂_i = p_i − p*, q̂_i = q_i − q*, the rotation that
 * best takes the p̂ onto the q̂ has
 *
 *     cos θ ∝ Σ w_i (p̂_i · q̂_i),   sin θ ∝ Σ w_i (p̂_i × q̂_i)
 *
 * and f(v) = R(θ)(v − p*) + q*. Every pin lands exactly where it was put
 * (its weight grows without bound there), one pin only moves the shape, and
 * pins not moved change nothing. "Stretch" lets the map scale as well
 * (the similarity variant: s = |(Σw p̂·q̂, Σw p̂×q̂)| / Σw |p̂|²), so two pins
 * pulled apart stretch the shape instead of bending it.
 *
 * Unlike Illustrator, which warps a triangle mesh, the map is meshless: it
 * does not know which parts of the outline are joined, so a pin pulls
 * nearby empty space too (two arms close together move together). It is
 * smooth everywhere and needs no triangulation of the outline.
 *
 * Pins are kept in the effect's own space (`frame` maps it to the page), so
 * moving, turning or resizing the shape moves its pins exactly with it.
 * The outline is warped last (after live corners, Roughen and any envelope)
 * with the same sample-and-refit as the envelope (`warpSubpath`).
 *
 * Several shapes warped together share one pin set (same `group`).
 */

import type { Affine, PathSpec, Pt, Subpath } from '../stroke/bezier-path';
import { warpSubpath } from './envelope';

export interface PuppetPin {
  /** Where the pin was put on the unwarped shape (effect space). */
  x: number;
  y: number;
  /** Where it is now (effect space). */
  tx: number;
  ty: number;
}

export interface PuppetEffect {
  kind: 'puppet';
  /** Effect space → document px (the identity when made). */
  frame: Affine;
  pins: PuppetPin[];
  /** The warp may scale as well as bend (similarity, not rigid). */
  stretch?: boolean;
  /** Shapes warped together carry the same group id. */
  group?: string;
  hidden?: boolean;
}

/** Most pins one warp may hold. */
export const MAX_PINS = 64;

const IDENTITY: Affine = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
const apply = (m: Affine, p: Pt): Pt => ({ x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f });

function invert(m: Affine): Affine {
  const det = m.a * m.d - m.b * m.c;
  const a = m.d / det;
  const b = -m.b / det;
  const c = -m.c / det;
  const d = m.a / det;
  return { a, b, c, d, e: -(a * m.e + c * m.f), f: -(b * m.e + d * m.f) };
}

const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** A stored warp that can be used (finite numbers, an invertible frame). */
export function validPuppet(e: PuppetEffect): boolean {
  const f = e.frame;
  if (!f || ![f.a, f.b, f.c, f.d, f.e, f.f].every(fin) || Math.abs(f.a * f.d - f.b * f.c) < 1e-9) return false;
  if (!Array.isArray(e.pins) || e.pins.length > MAX_PINS) return false;
  return e.pins.every((p) => p && fin(p.x) && fin(p.y) && fin(p.tx) && fin(p.ty));
}

/** The shape's warp, if one is on and has pins. */
export function puppetOf(spec: PathSpec): PuppetEffect | null {
  for (const e of spec.effects ?? []) if (e.kind === 'puppet' && !e.hidden && e.pins.length && validPuppet(e)) return e;
  return null;
}

/** The stored warp, shown or hidden, even with no pins yet (for editing). */
export function storedPuppet(spec: PathSpec): PuppetEffect | null {
  for (const e of spec.effects ?? []) if (e.kind === 'puppet' && validPuppet(e)) return e;
  return null;
}

/** The shape without its warp (the same object when it has none). */
export function withoutPuppet(spec: PathSpec): PathSpec {
  if (!spec.effects?.some((e) => e.kind === 'puppet')) return spec;
  const rest = spec.effects.filter((e) => e.kind !== 'puppet');
  const { effects: _e, ...out } = spec;
  void _e;
  return rest.length ? { ...out, effects: rest } : out;
}

/** The shape with `w` as its warp (replacing any it had). */
export function withPuppet(spec: PathSpec, w: PuppetEffect): PathSpec {
  const rest = (spec.effects ?? []).filter((e) => e.kind !== 'puppet');
  return { ...spec, effects: [...rest, w] };
}

/** A warp with no pins yet. */
export function newPuppet(group?: string, stretch = false): PuppetEffect {
  return { kind: 'puppet', frame: { ...IDENTITY }, pins: [], ...(stretch ? { stretch: true } : {}), ...(group ? { group } : {}) };
}

/** The map in effect space (rigid, or similarity with `stretch`). */
export function mlsPoint(pins: readonly PuppetPin[], v: Pt, stretch = false): Pt {
  const n = pins.length;
  if (!n) return v;
  let sw = 0;
  let px = 0;
  let py = 0;
  let qx = 0;
  let qy = 0;
  const w = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const p = pins[i];
    const d2 = (p.x - v.x) ** 2 + (p.y - v.y) ** 2;
    // On a pin: exactly where the pin is now.
    if (d2 < 1e-12) return { x: p.tx, y: p.ty };
    w[i] = 1 / d2;
    sw += w[i];
    px += w[i] * p.x;
    py += w[i] * p.y;
    qx += w[i] * p.tx;
    qy += w[i] * p.ty;
  }
  px /= sw;
  py /= sw;
  qx /= sw;
  qy /= sw;
  let dot = 0;
  let crs = 0;
  let mu = 0;
  for (let i = 0; i < n; i++) {
    const p = pins[i];
    const ax = p.x - px;
    const ay = p.y - py;
    const bx = p.tx - qx;
    const by = p.ty - qy;
    dot += w[i] * (ax * bx + ay * by);
    crs += w[i] * (ax * by - ay * bx);
    mu += w[i] * (ax * ax + ay * ay);
  }
  const len = Math.hypot(dot, crs);
  // One pin (or all on one spot): no turn to find, only the move.
  let c = 1;
  let s = 0;
  if (len > 1e-12) {
    const k = stretch && mu > 1e-12 ? 1 / mu : 1 / len;
    c = dot * k;
    s = crs * k;
  }
  const dx = v.x - px;
  const dy = v.y - py;
  return { x: c * dx - s * dy + qx, y: s * dx + c * dy + qy };
}

/** A document point through the warp. */
export function puppetPoint(e: PuppetEffect, p: Pt, inv = invert(e.frame)): Pt {
  return apply(e.frame, mlsPoint(e.pins, apply(inv, p), !!e.stretch));
}

const cache = new WeakMap<readonly Subpath[], { key: string; out: Subpath[] }>();

/** `subs` through the warp (cached per outline array and warp). */
export function puppetSubpaths(subs: readonly Subpath[], e: PuppetEffect): Subpath[] {
  if (!e.pins.length) return subs as Subpath[];
  const key = JSON.stringify([e.frame, e.pins, e.stretch ? 1 : 0]);
  const hit = cache.get(subs);
  if (hit && hit.key === key) return hit.out;
  const inv = invert(e.frame);
  const out = subs.map((s) => warpSubpath(s, (p) => puppetPoint(e, p, inv)));
  cache.set(subs, { key, out });
  return out;
}

/** The warp under an affine map of the shape: the frame takes the map, so
 *  the warped shape takes exactly the same map. */
export function affinePuppet(e: PuppetEffect, m: Affine): PuppetEffect {
  const f = e.frame;
  const frame: Affine = {
    a: m.a * f.a + m.c * f.b,
    b: m.b * f.a + m.d * f.b,
    c: m.a * f.c + m.c * f.d,
    d: m.b * f.c + m.d * f.d,
    e: m.a * f.e + m.c * f.f + m.e,
    f: m.b * f.e + m.d * f.f + m.f,
  };
  return { ...e, frame };
}

/** The pins in document px: where each was put, and where it is now. */
export function pinsOnPage(e: PuppetEffect): { rest: Pt; at: Pt }[] {
  return e.pins.map((p) => ({ rest: apply(e.frame, { x: p.x, y: p.y }), at: apply(e.frame, { x: p.tx, y: p.ty }) }));
}

/**
 * The point of the unwarped shape that the warp puts at `at` (document px),
 * in effect space: a fixed-point search, r ← r + (at − f(r)). Exact for the
 * moves a warp makes in practice; for a fold it settles on one of the
 * points that land there.
 */
export function unwarp(e: PuppetEffect, at: Pt): Pt {
  const inv = invert(e.frame);
  const goal = apply(inv, at);
  let r = { ...goal };
  for (let k = 0; k < 40; k++) {
    const f = mlsPoint(e.pins, r, !!e.stretch);
    const dx = goal.x - f.x;
    const dy = goal.y - f.y;
    if (dx * dx + dy * dy < 1e-8) break;
    r = { x: r.x + dx, y: r.y + dy };
  }
  return r;
}

/** The warp with one more pin at `at` (document px), where the shape is
 *  drawn now: the shape does not move. Null at the pin limit. */
export function addPin(e: PuppetEffect, at: Pt): PuppetEffect | null {
  if (e.pins.length >= MAX_PINS) return null;
  const rest = unwarp(e, at);
  const now = apply(invert(e.frame), at);
  return { ...e, pins: [...e.pins, { x: rest.x, y: rest.y, tx: now.x, ty: now.y }] };
}

/** Pin `k` moved to `at` (document px). */
export function movePin(e: PuppetEffect, k: number, at: Pt): PuppetEffect {
  const q = apply(invert(e.frame), at);
  return { ...e, pins: e.pins.map((p, i) => (i === k ? { ...p, tx: q.x, ty: q.y } : p)) };
}

/** The warp without pin `k`. */
export function removePin(e: PuppetEffect, k: number): PuppetEffect {
  return { ...e, pins: e.pins.filter((_, i) => i !== k) };
}

/** Every pin back where it was put: the shape unwarped, the pins kept. */
export function resetPins(e: PuppetEffect): PuppetEffect {
  return { ...e, pins: e.pins.map((p) => ({ ...p, tx: p.x, ty: p.y })) };
}

/**
 * A grid over `box` (document px, the unwarped shapes' box) bent by the
 * warp, as polylines, for the on-canvas overlay: `n` cells on the long side.
 */
export function puppetGrid(e: PuppetEffect, box: { x: number; y: number; width: number; height: number }, n = 8, samples = 24): Pt[][] {
  const inv = invert(e.frame);
  const long = Math.max(box.width, box.height, 1e-6);
  const cols = Math.max(1, Math.round((n * box.width) / long));
  const rows = Math.max(1, Math.round((n * box.height) / long));
  const lines: Pt[][] = [];
  const at = (u: number, v: number) => puppetPoint(e, { x: box.x + u * box.width, y: box.y + v * box.height }, inv);
  for (let i = 0; i <= rows; i++) {
    const line: Pt[] = [];
    for (let k = 0; k <= samples; k++) line.push(at(k / samples, i / rows));
    lines.push(line);
  }
  for (let j = 0; j <= cols; j++) {
    const line: Pt[] = [];
    for (let k = 0; k <= samples; k++) line.push(at(j / cols, k / samples));
    lines.push(line);
  }
  return lines;
}
