import { createSignal } from 'solid-js';
import { buildPressProfile, type PressProfile } from '../engine/color/press-profile';

/**
 * press-profile-store — the app-level CMYK press profile (v0.137.0).
 *
 * When a profile is loaded (FOGRA39, SWOP, GRACoL … via Export → TIFF →
 * Load .icc), the print pipeline turns colorimetric: the soft-proof samples
 * the profile's round-trip LUT and the CMYK TIFF separates through its B2A
 * table (and embeds the profile). Without one, the built-in approximate
 * coated-press model applies — exactly the pre-v0.137 behaviour.
 *
 * Persisted in localStorage as base64 (press profiles are 0.3–2 MB; within
 * budget) and rebuilt (parse + LUT bake, ~100 ms) on first app use.
 */

const KEY = 'happypaint:press-profile';

const [profile, setProfile] = createSignal<PressProfile | null>(null);
export const pressProfile = profile;

let restored = false;

/** Restore the persisted profile (no-op if none / already done). */
export function restorePressProfile(): void {
  if (restored) return;
  restored = true;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
    setProfile(buildPressProfile(bytes));
  } catch {
    localStorage.removeItem(KEY); // corrupt/unsupported — drop it
  }
}

/** Load a `.icc` file as the press profile. Throws readable errors. */
export async function loadPressProfileFile(file: File | Blob): Promise<PressProfile> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const built = buildPressProfile(bytes); // throws if not a usable CMYK profile
  setProfile(built);
  try {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    localStorage.setItem(KEY, btoa(bin));
  } catch {
    // Too big for localStorage — keep it for the session only.
  }
  return built;
}

/** Back to the built-in approximate press model. */
export function clearPressProfile(): void {
  setProfile(null);
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
