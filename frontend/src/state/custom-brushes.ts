import { createSignal } from 'solid-js';
import type { BrushSettings } from '../engine/brush/brush-presets';
import { registerImageTip } from '../engine/brush/brush-tips';

/**
 * Custom brush library — user-saved brushes persisted to localStorage. A brush
 * is a full BrushSettings snapshot plus an id and name; the brush store applies
 * one via applyBrush(). Most reference built-in tip/grain ids so the JSON stays
 * small; a "Capture brush" carries its own 128² tip bitmap inline as base64
 * (`tip`) and is registered as an image tip under `tipId = 'custom:<id>'`.
 * (Inline base64 is the MVP; large libraries of captured tips will move to
 * IndexedDB when that lands.)
 */

export type CustomBrush = BrushSettings & { id: string; name: string; tip?: string };

const KEY = 'happypaint:brushes';

function load(): CustomBrush[] {
  try {
    const raw = localStorage.getItem(KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function persist(list: CustomBrush[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // storage full / unavailable — keep the in-memory list working anyway.
  }
}

const initial = load();
// Re-register captured image tips so getTip() resolves them on the next stroke.
for (const b of initial) if (b.tip) registerImageTip(b.tipId, b.tip);

const [brushes, setBrushes] = createSignal<CustomBrush[]>(initial);

export const customBrushes = brushes;

function newId(): string {
  return `b_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
}

export function addCustomBrush(name: string, settings: BrushSettings): CustomBrush {
  const brush: CustomBrush = { ...settings, id: newId(), name: name.trim() || 'Brush' };
  const next = [...brushes(), brush];
  setBrushes(next);
  persist(next);
  return brush;
}

/**
 * Save a brush whose tip was captured from the canvas: stores the 128² coverage
 * bitmap (base64) inline, registers it as an image tip, and points the brush's
 * `tipId` at it.
 */
export function addCapturedBrush(name: string, settings: BrushSettings, tipBase64: string): CustomBrush {
  const id = newId();
  const tipId = `custom:${id}`;
  registerImageTip(tipId, tipBase64);
  const brush: CustomBrush = { ...settings, tipId, id, name: name.trim() || 'Brush', tip: tipBase64 };
  const next = [...brushes(), brush];
  setBrushes(next);
  persist(next);
  return brush;
}

export function removeCustomBrush(id: string): void {
  const next = brushes().filter((b) => b.id !== id);
  setBrushes(next);
  persist(next);
}
