import { requireFeature } from './features';
import { affinePathSpec } from '../engine/stroke/bezier-path';
import { addPathObjects, batchHistory, createVectorLayer, documentState, setLayerProps } from './document-store';
import { flashNotice } from './ui-store';
import { adoptSymbols } from './symbol-store';

/**
 * File ▸ Import SVG as vector layer… (docs/pro-vector-roadmap.md, I/O): the
 * SVG's shapes become editable objects on a new vector layer named after the
 * file — one undo step. A drawing bigger than the canvas is scaled down to fit
 * (uniformly, from the top-left); a smaller one keeps its size and place.
 * Parsing is `storage/svg-import.ts`.
 */

/** Import SVG text; returns the new layer's id, or null. */
export async function importSvgText(text: string, name = 'SVG'): Promise<string | null> {
  if (!requireFeature('svg-import')) return null;
  const { svgToPathSpecs } = await import('../storage/svg-import');
  let parsed: ReturnType<typeof svgToPathSpecs>;
  try {
    parsed = svgToPathSpecs(text);
  } catch {
    flashNotice('That file is not an SVG drawing', 3200);
    return null;
  }
  const { specs, tree, width, height, skipped } = parsed;
  if (!specs.length) {
    flashNotice(skipped ? 'No shapes to import — that SVG holds only text or images' : 'No shapes found in that SVG', 3200);
    return null;
  }
  const dw = documentState.docWidth;
  const dh = documentState.docHeight;
  const k = width > 0 && height > 0 ? Math.min(1, dw / width, dh / height) : 1;
  const placed = k < 1 ? specs.map((s) => affinePathSpec(s, { a: k, b: 0, c: 0, d: k, e: 0, f: 0 })) : specs;
  let id: string | null = null;
  batchHistory(() => {
    id = createVectorLayer();
    if (!id) return;
    setLayerProps(id, { name });
    addPathObjects(id, placed, tree); // groups and clipping masks too (v0.237.0)
    adoptSymbols(placed); // <symbol>s come in as happypaint symbols (v0.228.7)
  });
  if (id) {
    const note = skipped ? ` (${skipped} text / image item${skipped === 1 ? '' : 's'} skipped)` : '';
    flashNotice(`Imported ${specs.length} shape${specs.length === 1 ? '' : 's'}${k < 1 ? `, scaled to ${Math.round(k * 100)}% to fit` : ''}${note}`, 3200);
  }
  return id;
}

/** Ask for an .svg file and import it. */
export function importSvgFile(): void {
  if (!requireFeature('svg-import')) return; // before the file picker, not after
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.svg,image/svg+xml';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    await importSvgText(await file.text(), file.name.replace(/\.svg$/i, '') || 'SVG');
  };
  input.click();
}
