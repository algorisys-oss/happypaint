import { outlineText } from '../engine/text/text-outlines';
import type { PathSpec } from '../engine/stroke/bezier-path';
import { newVectorId, type VectorNode } from '../engine/vector/vector-tree';
import { requireFeature } from './features';
import { primeLocalFonts, resolveOutlineFont } from './font-source';
import {
  addPathObjects,
  batchHistory,
  createVectorLayer,
  deleteLayer,
  findLayerMeta,
  removeTextObject,
  setActiveLayer,
  setLayerProps,
} from './document-store';
import { flashNotice } from './ui-store';
import { toolState } from './tool-store';
import { documentState } from './document-store';

/**
 * Create Outlines (v0.231.0): text objects → a vector layer of shapes that
 * look like the text (engine/text/text-outlines.ts), in one undo step — a
 * group per object, a shape per glyph (v0.241.8).
 *
 * - The whole layer (`indices` absent): the vector layer takes the text
 *   layer's place, name, visibility, opacity and blend, and the text layer
 *   goes.
 * - Some objects: their shapes go on a new vector layer just above, and those
 *   objects leave the text layer.
 *
 * Balloon text (manga) is left as text: a balloon is a drawn frame, not type.
 */
export async function createOutlines(layerId: string, indices?: readonly number[]): Promise<string | null> {
  if (!requireFeature('text-outlines')) return null;
  // Straight from the click: Chrome asks for installed fonts only in a gesture.
  void primeLocalFonts();
  const meta = findLayerMeta(layerId);
  const texts = meta?.texts ?? [];
  const wanted = (indices ?? texts.map((_, i) => i)).filter((i) => texts[i] && texts[i].text.length > 0);
  const doable = wanted.filter((i) => !texts[i].balloon);
  if (!doable.length) {
    flashNotice(wanted.length ? 'Text in a balloon stays text — remove the balloon first' : 'No text to outline', 3000);
    return null;
  }
  const specs = doable.map((i) => JSON.parse(JSON.stringify(texts[i])));
  const results = await Promise.all(specs.map((s) => outlineText(s, resolveOutlineFont)));
  // One group per text object, a shape per glyph inside it (v0.241.8), as
  // Illustrator's Create Outlines: the word moves as one, and isolation or
  // the Layers panel reaches each letter. A lone shape needs no group.
  const shapes: PathSpec[] = [];
  const tree: VectorNode[] = [];
  results.forEach((r, k) => {
    const own = r.specs.map((s) => ({ ...s, id: newVectorId() }));
    shapes.push(...own);
    const ids = own.map((s): VectorNode => ({ kind: 'shape', id: s.id! }));
    if (own.length > 1) {
      const name = specs[k].text.split('\n')[0].trim().slice(0, 24) || 'Text';
      tree.push({ kind: 'group', group: { id: newVectorId(), name }, children: ids });
    } else tree.push(...ids);
  });
  if (!shapes.length) {
    flashNotice('Nothing to outline', 2500);
    return null;
  }
  // The document may have changed while the fonts loaded.
  const now = findLayerMeta(layerId);
  if (!now?.texts || now.texts.length !== texts.length) {
    flashNotice('The text changed — try Create Outlines again', 3000);
    return null;
  }
  const whole = !indices || doable.length === texts.length;
  let id: string | null = null;
  batchHistory(() => {
    setActiveLayer(layerId);
    id = createVectorLayer();
    if (!id) return;
    const first = texts[doable[0]].text.split('\n')[0].trim().slice(0, 24);
    setLayerProps(
      id,
      whole
        ? { name: now.name, visible: now.visible, opacity: now.opacity, blendMode: now.blendMode }
        : { name: `${first || 'Text'} outlines` },
    );
    addPathObjects(id, shapes, tree);
    if (whole) deleteLayer(layerId);
    else for (const i of [...doable].sort((a, b) => b - a)) removeTextObject(layerId, i);
  });
  if (id) {
    const traced = results.some((r) => r.traced);
    const skipped = wanted.length - doable.length;
    flashNotice(
      `Created outlines: ${shapes.length} shape${shapes.length === 1 ? '' : 's'}` +
        (traced ? ' — traced (the font file was not available; in Chrome, allow installed fonts for exact outlines)' : '') +
        (skipped ? ` · ${skipped} balloon text left as text` : ''),
      traced ? 5000 : 2500,
    );
  }
  return id;
}

/**
 * Create Outlines from where you are: the text object the Text tool has
 * selected, else every object on the active text layer.
 */
export function createOutlinesHere(): Promise<string | null> {
  const sel = toolState.activeText;
  if (sel && findLayerMeta(sel.layerId)?.texts?.[sel.objIndex]) return createOutlines(sel.layerId, [sel.objIndex]);
  const id = documentState.activeLayerId;
  if (id && findLayerMeta(id)?.texts?.length) return createOutlines(id);
  flashNotice('Select a text layer or text object to create outlines', 2500);
  return Promise.resolve(null);
}
