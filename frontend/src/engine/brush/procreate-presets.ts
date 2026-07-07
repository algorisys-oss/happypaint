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
import {
  PROCREATE_GRAIN_ASSETS,
  PROCREATE_PRESETS,
  PROCREATE_TIP_ASSETS,
} from './presets-procreate.generated';

for (const t of PROCREATE_TIP_ASSETS) registerImageTip(t.id, t.base64);
for (const g of PROCREATE_GRAIN_ASSETS) registerGrain(g.id, g.base64, g.id);

export { PROCREATE_PRESETS };
