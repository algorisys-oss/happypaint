import type { Layer, LayerNode } from './layer';
import { createLayer, destroyLayer, isGroup } from './layer';

/**
 * Fallback print resolution when a caller supplies none. The engine imports
 * nothing from `storage/` (CLAUDE.md decision #1), so this mirrors
 * `storage/document-db.ts`'s `DEFAULT_DPI` rather than importing it — and a
 * test pins the two together so they cannot drift apart. It lives here, not in
 * `paint-engine.ts`, because the adjustment renderer needs it too and
 * `paint-engine → adjustment-renderer` already runs the other way.
 */
export const ENGINE_DEFAULT_DPI = 300;

/**
 * PaintDocument — the document model: dimensions plus an ordered node tree
 * (index 0 = bottom). Nodes are paint layers or groups, and groups nest.
 * Pixels live in each paint layer's GPU texture.
 */

export interface PaintDocument {
  /** Document size in document pixels (independent of screen/zoom). */
  width: number;
  height: number;
  /** Bottom-to-top. */
  layers: LayerNode[];
}

export function createDocument(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  /** Background fill (RGBA 0..1); null = no Background layer (transparent
   *  canvas); undefined = the classic white. */
  background?: [number, number, number, number] | null,
): PaintDocument {
  if (width <= 0 || height <= 0) {
    throw new Error(`Invalid document size ${width}x${height}`);
  }
  const layers =
    background === null
      ? [createLayer(gl, width, height, 'Layer 1')]
      : [
          createLayer(gl, width, height, 'Background', background ?? [1, 1, 1, 1]),
          createLayer(gl, width, height, 'Layer 1'),
        ];
  return { width, height, layers };
}

export function destroyDocument(gl: WebGL2RenderingContext, doc: PaintDocument): void {
  for (const layer of flattenPaintLayers(doc.layers)) destroyLayer(gl, layer);
  doc.layers.length = 0;
}

/** All paint layers in the tree, bottom-to-top, depth-first (groups nest). */
export function flattenPaintLayers(nodes: LayerNode[]): Layer[] {
  const out: Layer[] = [];
  for (const node of nodes) {
    if (isGroup(node)) out.push(...flattenPaintLayers(node.children));
    else out.push(node);
  }
  return out;
}
