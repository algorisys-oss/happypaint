import { lookMetaOf } from '../engine/look-meta';
import type { FileLayerData, InitialNode } from '../engine/paint-engine';
import { animMetaOf } from '../engine/animation-meta';
import { labelMetaOf } from '../engine/label-meta';
import { panelMetaOf } from '../engine/panel/panel-meta';
import { decodeHeightField } from '../engine/wet/height-codec';
import type { RecCommand } from '../engine/recording/recorder';

/**
 * Pre-decode async payloads in a command log before a (synchronous) replay —
 * currently `insertImage` PNG data URLs → ImageBitmaps stashed on `_bitmap`.
 */
export async function prepareCommands(cmds: RecCommand[]): Promise<void> {
  for (const c of cmds) {
    if (c.op !== 'insertImage') continue;
    const a = c.args as { dataURL?: string; _bitmap?: ImageBitmap };
    if (a.dataURL && !a._bitmap) {
      try {
        a._bitmap = await createImageBitmap(await (await fetch(a.dataURL)).blob());
      } catch {
        /* skip an undecodable image */
      }
    }
  }
}

/**
 * recording-replay — decode a recording's `docInit` (cropped PNG per layer) into
 * `InitialNode[]` the engine can load as the replay start state. Ids are
 * preserved so the command log's layer references resolve. Also used to snapshot
 * / restore the user's live document around a replay.
 */
export async function fileLayersToInitial(
  layers: FileLayerData[],
  width: number,
  height: number,
): Promise<InitialNode[]> {
  const conv = async (n: FileLayerData): Promise<InitialNode> => {
    if (n.children) {
      const children: InitialNode[] = [];
      for (const c of n.children) children.push(await conv(c));
      return {
        id: n.id, name: n.name, visible: n.visible, opacity: n.opacity,
        blendMode: n.blendMode, ...animMetaOf(n), ...panelMetaOf(n), ...labelMetaOf(n), styles: n.styles, children,
      };
    }
    const node: InitialNode = {
      id: n.id, name: n.name, visible: n.visible, opacity: n.opacity,
      blendMode: n.blendMode, clipped: n.clipped, locked: n.locked,
      alphaLock: n.alphaLock, inheritAlpha: n.inheritAlpha, texts: n.texts, paths: n.paths, vectorTree: n.vectorTree,
      adjustmentKind: n.adjustmentKind, adjustmentParams: n.adjustmentParams, filters: n.filters, styles: n.styles,
      metallic: n.metallic, maskEnabled: n.maskEnabled, ...animMetaOf(n), ...labelMetaOf(n), ...lookMetaOf(n),
    };
    // Place the bbox-cropped PNG back onto a full-document canvas → a bitmap the
    // engine uploads as the layer's starting pixels.
    if (n.png && n.bbox) {
      const cropped = await createImageBitmap(n.png);
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      c.getContext('2d')?.drawImage(cropped, n.bbox.x, n.bbox.y);
      cropped.close?.();
      node.bitmap = await createImageBitmap(c);
    }
    // The mask is stored full-canvas (no bbox crop), so it maps straight across.
    if (n.maskPng) {
      node.maskBitmap = await createImageBitmap(n.maskPng).catch(() => undefined);
    }
    // Impasto relief (v0.143.0+): decode the packed height field if present.
    if (n.heightPng) {
      node.heightField = (await decodeHeightField(n.heightPng, width, height)) ?? undefined;
    }
    return node;
  };
  const out: InitialNode[] = [];
  for (const n of layers) out.push(await conv(n));
  return out;
}
