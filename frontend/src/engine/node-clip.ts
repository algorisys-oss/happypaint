/**
 * Layer / group clipboard (artist feedback round 21: "Copy layer" and "Copy
 * group" in the layer menu). Unlike the pixel clipboard (`copyRegion`), a node
 * clip keeps what the node IS — name, blend mode, opacity, clipping, mask,
 * object specs, adjustment recipe, and for a group every layer inside it — so a
 * paste gives back the same stack, in this drawing or another one.
 *
 * Everything here is detached from GL: the source document can be closed (its
 * textures freed) before the paste happens.
 */
import type { Rect } from './history/history';
import type { Layer, LayerGroup } from './layer';

export interface ClipLayer {
  kind: 'layer';
  /** A detached copy of the source layer: GL handles cleared, specs and
   *  adjustment params deep-copied. Read only for its properties. */
  props: Layer;
  /** Colour pixels cropped to the layer's content, or null when it has none
   *  (an adjustment layer, or an empty paint layer). */
  rect: Rect | null;
  pixels: Uint8Array | Float32Array | null;
  /** The full-canvas mask of the source document, or null. */
  mask: Uint8Array | Float32Array | null;
}

export interface ClipGroup {
  kind: 'group';
  props: LayerGroup;
  children: ClipNode[];
}

export type ClipNode = ClipLayer | ClipGroup;

export interface NodeClip {
  root: ClipNode;
  /** Size of the document it came from — masks are stored at this size. */
  width: number;
  height: number;
  sourceDocumentId: string | null;
}

/** How many layers a clip holds (for the "Copied 12 layers" notice). */
export function clipLayerCount(n: ClipNode): number {
  return n.kind === 'layer' ? 1 : n.children.reduce((sum, c) => sum + clipLayerCount(c), 0);
}

/**
 * Fit a full-canvas mask from a `sw × sh` document into a `dw × dh` one, in the
 * pixel type the target wants. Anchored top-left like a paste; what the source
 * didn't cover is white (a mask reveals by default).
 */
export function fitMaskToSize(
  src: Uint8Array | Float32Array,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
  wantFloat: boolean,
): Uint8Array | Float32Array {
  const out = wantFloat ? new Float32Array(dw * dh * 4).fill(1) : new Uint8Array(dw * dh * 4).fill(255);
  const scale = src instanceof Float32Array === wantFloat ? 1 : wantFloat ? 1 / 255 : 255;
  const w = Math.min(sw, dw);
  const h = Math.min(sh, dh);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w * 4; x++) {
      const v = src[y * sw * 4 + x] * scale;
      out[y * dw * 4 + x] = wantFloat ? v : Math.max(0, Math.min(255, Math.round(v)));
    }
  }
  return out;
}
