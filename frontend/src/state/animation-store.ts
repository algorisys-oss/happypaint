import { createStore } from 'solid-js/store';
import { documentState } from './document-store';
import type { StoredAnimation } from '../storage/document-db';

/**
 * animation-store — Animation Assist runtime state (docs/animation-spec.md).
 * Frames are DERIVED from the document's top-level layers (bottom of the
 * stack = frame 1); nothing here owns pixels. Playback/onion are pushed to
 * the engine as a present-only preview by the canvas component.
 */

export type LoopMode = 'loop' | 'pingpong' | 'once';

export interface AnimationSettings {
  fps: number;
  loop: LoopMode;
  onionBefore: number;
  onionAfter: number;
  onionOpacity: number;
  onionTint: boolean;
}

export const DEFAULT_ANIMATION: AnimationSettings = {
  fps: 12,
  loop: 'loop',
  onionBefore: 1,
  onionAfter: 1,
  onionOpacity: 0.35,
  onionTint: true,
};

const [state, setState] = createStore<{
  enabled: boolean;
  playing: boolean;
  /** Current timeline slot (holds expand a frame into several slots). */
  slot: number;
  /** Ping-pong direction. */
  dir: 1 | -1;
  settings: AnimationSettings;
  /** True once animation was ever enabled for this document (persist settings). */
  everEnabled: boolean;
}>({ enabled: false, playing: false, slot: 0, dir: 1, settings: { ...DEFAULT_ANIMATION }, everEnabled: false });

export const animationState = state;

export interface FrameInfo {
  id: string;
  hold: number;
  /** First timeline slot this frame occupies. */
  firstSlot: number;
}

/** Frames: top-level nodes bottom-first, roles excluded. */
export function frames(): FrameInfo[] {
  const out: FrameInfo[] = [];
  let slot = 0;
  for (const n of documentState.layers) {
    if (n.animRole) continue;
    const hold = Math.max(1, Math.round(n.holdFrames ?? 1));
    out.push({ id: n.id, hold, firstSlot: slot });
    slot += hold;
  }
  return out;
}

/** Ids of role nodes (drawn in every frame). */
export function roleIds(): string[] {
  return documentState.layers.filter((n) => n.animRole).map((n) => n.id);
}

/** Total timeline slots (frames expanded by their holds). */
export function totalSlots(): number {
  return frames().reduce((s, f) => s + f.hold, 0);
}

/** The frame occupying a timeline slot (clamped), or null with no frames. */
export function frameAtSlot(slot: number): FrameInfo | null {
  const fs = frames();
  if (fs.length === 0) return null;
  const total = fs.reduce((s, f) => s + f.hold, 0);
  const t = Math.max(0, Math.min(total - 1, slot));
  for (const f of fs) if (t < f.firstSlot + f.hold) return f;
  return fs[fs.length - 1];
}

export function currentFrame(): FrameInfo | null {
  return frameAtSlot(state.slot);
}

/**
 * Pure playback step: next slot given the loop mode and ping-pong direction.
 * Returns the new slot, direction, and whether playback finished ('once').
 */
export function stepSlot(
  slot: number,
  total: number,
  mode: LoopMode,
  dir: 1 | -1,
): { slot: number; dir: 1 | -1; done: boolean } {
  if (total <= 1) return { slot: 0, dir, done: mode === 'once' };
  let next = slot + dir;
  if (mode === 'loop') {
    return { slot: ((next % total) + total) % total, dir, done: false };
  }
  if (mode === 'pingpong') {
    if (next >= total) return { slot: total - 2, dir: -1, done: false };
    if (next < 0) return { slot: 1, dir: 1, done: false };
    return { slot: next, dir, done: false };
  }
  // once
  if (next >= total) return { slot: total - 1, dir, done: true };
  return { slot: next, dir, done: false };
}

export function setAnimationEnabled(on?: boolean): void {
  const next = on ?? !state.enabled;
  setState('enabled', next);
  if (next) setState('everEnabled', true);
  if (!next) setState('playing', false);
  setState('slot', Math.min(state.slot, Math.max(0, totalSlots() - 1)));
}

export function setPlaying(on?: boolean): void {
  setState('playing', on ?? !state.playing);
  if (state.playing && state.settings.loop === 'once' && state.slot >= totalSlots() - 1) {
    setState('slot', 0); // replay from the start
    setState('dir', 1);
  }
}

export function setSlot(slot: number): void {
  setState('slot', Math.max(0, Math.min(Math.max(0, totalSlots() - 1), Math.round(slot))));
}

/** Advance one playback tick; stops on 'once' completion. */
export function tick(): void {
  const r = stepSlot(state.slot, totalSlots(), state.settings.loop, state.dir);
  setState('slot', r.slot);
  setState('dir', r.dir);
  if (r.done) setState('playing', false);
}

export function setAnimSettings(patch: Partial<AnimationSettings>): void {
  const next = { ...state.settings, ...patch };
  next.fps = Math.max(1, Math.min(60, Math.round(next.fps)));
  next.onionBefore = Math.max(0, Math.min(5, Math.round(next.onionBefore)));
  next.onionAfter = Math.max(0, Math.min(5, Math.round(next.onionAfter)));
  next.onionOpacity = Math.max(0.05, Math.min(1, next.onionOpacity));
  setState('settings', next);
}

/** Seed from a loaded document's meta (or reset for a fresh/legacy doc). */
export function seedAnimation(meta: StoredAnimation | undefined): void {
  setState({
    everEnabled: meta != null,
    enabled: meta?.enabled ?? false,
    playing: false,
    slot: 0,
    dir: 1,
    settings: meta
      ? {
          fps: meta.fps,
          loop: meta.loop,
          onionBefore: meta.onionBefore,
          onionAfter: meta.onionAfter,
          onionOpacity: meta.onionOpacity,
          onionTint: meta.onionTint,
        }
      : { ...DEFAULT_ANIMATION },
  });
}

/** Snapshot for the autosaved document meta (undefined until first enabled). */
export function animationMetaForSave(): StoredAnimation | undefined {
  if (!state.everEnabled) return undefined;
  return { enabled: state.enabled, ...state.settings };
}


// ── Export frame source (P4) ─────────────────────────────────────────────────
// The canvas registers a renderer that composites one frame (solo node + role
// layers, no ghosts) to a canvas; the store maps timeline slots → frame ids.

let frameRenderer: ((soloId: string, roleIds: string[]) => HTMLCanvasElement | null) | null = null;

export function registerFrameRenderer(fn: ((soloId: string, roleIds: string[]) => HTMLCanvasElement | null) | null): void {
  frameRenderer = fn;
}

export interface AnimFrameSource {
  width: number;
  height: number;
  totalSlots: number;
  frameForSlot(slot: number): HTMLCanvasElement | null;
}

/** Build an export frame source from the current document + registered renderer. */
export function buildFrameSource(width: number, height: number): AnimFrameSource {
  const roles = roleIds();
  return {
    width,
    height,
    totalSlots: totalSlots(),
    frameForSlot(slot) {
      const f = frameAtSlot(slot);
      return f && frameRenderer ? frameRenderer(f.id, roles) : null;
    },
  };
}
