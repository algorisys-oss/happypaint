/**
 * Native built-in brushes recreated from the bundled Procreate reference packs
 * (Nature Outline, Portrait). The tip/grain masks + mapped settings are baked by
 * `scripts/bake-procreate-brushes.mjs` (which runs the real import pipeline), so
 * these are byte-identical to importing the pack — just shipped as first-class
 * presets in their own library categories instead of "My Brushes".
 *
 * Importing this module registers the baked tips/grains so `getTip`/`getGrain`
 * resolve them synchronously mid-stroke (decoded lazily, then memoised).
 */
import { registerGrain } from './brush-grain';
import { registerImageTip } from './brush-tips';
import type { BrushPreset } from './brush-presets';
import { fadeTipRimBase64 } from './tip-rim-fade';
import {
  PROCREATE_GRAIN_ASSETS,
  PROCREATE_PRESETS,
  PROCREATE_TIP_ASSETS,
} from './presets-procreate.generated';

/**
 * Corrections to baked brushes, applied on load (v0.258.3). The source packs
 * are not kept, so a re-bake must keep these. Soft Skin came out of the import
 * with the Portrait pack's position jitter at our maximum (scatter 2.0): its
 * soft dabs landed up to four brush widths off the stroke ("the strokes are
 * everywhere", user 2026-12-26), and its tip kept ~17/255 at the square's
 * edge, so every dab stamped a faint rotated box. Now it stays on the stroke.
 */
const PRESET_FIXES: Record<string, (p: BrushPreset) => BrushPreset> = {
  'pc-port-03': (p) => {
    const dynamics = { ...p.dynamics };
    delete dynamics.scatter;
    return { ...p, spacing: SOFT_SKIN_SPACING, dynamics };
  },
};
/** Tips that must fade to zero before their square edge. */
const TIP_RIM_FADE = new Set(['pctip-port-03']);
/** Dense enough that the soft dabs blend into one stroke instead of beads. */
export const SOFT_SKIN_SPACING = 0.08;

for (const t of PROCREATE_TIP_ASSETS) registerImageTip(t.id, TIP_RIM_FADE.has(t.id) ? fadeTipRimBase64(t.base64) : t.base64);
for (const g of PROCREATE_GRAIN_ASSETS) registerGrain(g.id, g.base64, g.id);

const FIXED_PRESETS: BrushPreset[] = PROCREATE_PRESETS.map((p) => PRESET_FIXES[p.id]?.(p) ?? p);

export { FIXED_PRESETS as PROCREATE_PRESETS };
