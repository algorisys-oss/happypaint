import { createSignal } from 'solid-js';
import { builtinPressProfile } from '../engine/color/cmyk';
import { buildPressProfile, type PressProfile } from '../engine/color/press-profile';

/**
 * press-profile-store — the app-level CMYK press (v0.137.0).
 *
 * Every print surface — the soft-proof, the gamut warning, the CMYK TIFF
 * separation — runs through ONE `PressProfile`: a loaded `.icc` (FOGRA39,
 * SWOP, GRACoL …) when the artist has one, otherwise the built-in coated-press
 * model baked into the same LUT pair (v0.155.0; before that the built-in path
 * was a separate shader model that could — and did — drift from the export).
 *
 * A loaded profile is persisted in localStorage as base64 (press profiles are
 * 0.3–2 MB; within budget) and rebuilt (parse + LUT bake, ~100 ms) on first
 * app use. The built-in bake is ~0.7 s of Newton solves, so it runs on idle
 * after the editor mounts — by the time Print preview is toggled it's there.
 */

const KEY = 'happypaint:press-profile';

const [profile, setProfile] = createSignal<PressProfile | null>(null);
/** The loaded ICC profile, or null when the built-in model is in charge. */
export const pressProfile = profile;

const [builtin, setBuiltin] = createSignal<PressProfile | null>(null);

/** The press everything prints through — loaded profile, else the built-in
 *  model (null only in the moment before the built-in bake lands). */
export const activePressProfile = (): PressProfile | null => profile() ?? builtin();

/** Bake the built-in press off the critical path (called on editor mount). */
export function warmBuiltinPressProfile(): void {
  if (builtin()) return;
  const bake = () => setBuiltin(builtinPressProfile());
  const idle = (window as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void })
    .requestIdleCallback;
  if (idle) idle(bake, { timeout: 3000 });
  else setTimeout(bake, 300);
}

/** The active press, baking the built-in synchronously if it isn't warm yet —
 *  for export paths that need a separation *now*. */
export function requirePressProfile(): PressProfile {
  const loaded = profile();
  if (loaded) return loaded;
  const b = builtin() ?? builtinPressProfile();
  if (!builtin()) setBuiltin(b);
  return b;
}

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
