import { outlineText } from '../engine/text/text-outlines';
import { DEFAULT_TEXT, type TextSpec } from '../engine/text/text-renderer';
import type { PathSpec } from '../engine/stroke/bezier-path';
import { isConnector, placeLabel } from '../engine/vector/connectors';
import { newVectorId } from '../engine/vector/vector-tree';
import { rgbBytesToHex } from '../engine/color/color';
import { findLayerMeta, setPathObjects } from './document-store';
import { primeLocalFonts, resolveOutlineFont } from './font-source';
import { flashNotice } from './ui-store';

export const LABEL_SIZE_DEFAULT = 14;
export const LABEL_SIZE_MIN = 4;
export const LABEL_SIZE_MAX = 400;

/**
 * A connector's label (v0.255.0): its text as outlines, in one shape of the
 * layer that rides on the connector (`PathSpec.labelFor`), filled in the
 * connector's stroke colour. `settleConnectors` keeps it beside the line at
 * `connector.label.at`; dragging the label slides it along.
 *
 * - `text` empty: the label goes (the shape and the connector's record).
 * - Otherwise the label shape is made again from the text (an existing one
 *   keeps its place in the layer and along the line).
 *
 * One undo step. The outlines come from the font's own glyphs where the font
 * file can be read (as Create Outlines), else traced from the drawn text.
 */
export async function setConnectorLabel(layerId: string, connId: string, text: string, size: number): Promise<boolean> {
  void primeLocalFonts();
  const paths = findLayerMeta(layerId)?.paths;
  const conn = paths?.find((p) => p.id === connId);
  if (!paths || !conn || !isConnector(conn)) return false;
  const px = Math.min(LABEL_SIZE_MAX, Math.max(LABEL_SIZE_MIN, Number.isFinite(size) ? size : LABEL_SIZE_DEFAULT));
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!clean) {
    if (!conn.connector!.label && !paths.some((p) => p.labelFor === connId)) return false;
    const { label: _l, ...rest } = conn.connector!;
    void _l;
    const next = paths.filter((p) => p.labelFor !== connId).map((p) => (p.id === connId ? { ...p, connector: rest } : p));
    return setPathObjects(layerId, next);
  }
  const c = conn.stroke?.color ?? [0, 0, 0];
  const spec: TextSpec = { ...DEFAULT_TEXT, text: clean, fontSizePx: px, color: rgbBytesToHex(c[0] * 255, c[1] * 255, c[2] * 255), x: 0, y: 0 };
  const { specs } = await outlineText(spec, resolveOutlineFont);
  const glyphs = specs.filter((s) => s.fill).flatMap((s) => s.subpaths);
  if (!glyphs.length) {
    flashNotice('Could not draw that label — try another text', 2500);
    return false;
  }
  // The document may have changed while the fonts loaded.
  const now = findLayerMeta(layerId)?.paths;
  const nowConn = now?.find((p) => p.id === connId);
  if (!now || !nowConn || !isConnector(nowConn)) return false;
  const old = nowConn.connector!.label;
  const linked: PathSpec = { ...nowConn, connector: { ...nowConn.connector!, label: { text: clean, at: old?.at ?? 0.5, size: px } } };
  const existing = now.find((p) => p.labelFor === connId);
  const shape = placeLabel(
    {
      id: existing?.id ?? newVectorId(),
      subpaths: glyphs,
      fill: { color: [...c] as [number, number, number], opacity: conn.stroke?.opacity ?? 1 },
      fillRule: 'nonzero',
      labelFor: connId,
    },
    linked,
  );
  const next = now.map((p) => (p.id === connId ? linked : p.labelFor === connId ? shape : p));
  if (!existing) next.push(shape);
  return setPathObjects(layerId, next);
}
