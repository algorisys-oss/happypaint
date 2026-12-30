import { lookMetaOf } from '../engine/look-meta';
import type { VectorMaskSpec } from '../engine/vector-mask';
import type { BlendIf, Knockout } from '../engine/look-meta';
import { animMetaOf } from '../engine/animation-meta';
import { labelMetaOf } from '../engine/label-meta';
import { panelMetaOf } from '../engine/panel/panel-meta';
import type { FileLayerData } from '../engine/paint-engine';
import type { RecCommand, RecInteraction, Recording } from '../engine/recording/recorder';
import { checkCanvas, checkManifestSpan, checkNodes, FileFormatError, inflateLimited, MAX_MANIFEST_BYTES, parseManifest } from './container-guard';

/**
 * recording-file — the portable `.happypaint-rec` container for a recording.
 * Same shape as the `.happypaint` document file: a small header, a deflated JSON
 * manifest (docInit metadata + the command log), then the docInit layers' PNG
 * chunks. Lets a recording be downloaded and (later) re-opened to replay/export.
 */

export const RECORDING_EXT = '.happypaint-rec';
export const RECORDING_MIME = 'application/x-happypaint-rec';

const MAGIC = 'HPRC';
const VERSION = 1;
const HEADER_BYTES = 12; // magic(4) + version(2) + flags(2) + manifestLen(4)

interface ChunkRef {
  offset: number;
  len: number;
}

interface ManifestNode {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  blendMode: FileLayerData['blendMode'];
  clipped?: boolean;
  locked?: boolean;
  alphaLock?: boolean;
  inheritAlpha?: boolean;
  metallic?: FileLayerData['metallic'];
  /** Animation metadata — on groups too (a TRACK is a group). */
  holdFrames?: FileLayerData['holdFrames'];
  animTrack?: FileLayerData['animTrack'];
  animStart?: FileLayerData['animStart'];
  animRole?: FileLayerData['animRole'];
  animMotion?: FileLayerData['animMotion'];
  /** Organisational metadata (engine/label-meta.ts) — on groups too. */
  colorLabel?: FileLayerData['colorLabel'];
  /** Look fields (engine/look-meta.ts): mask density / feather, Blend If. */
  maskDensity?: number;
  maskFeather?: number;
  blendIf?: BlendIf;
  vectorMask?: VectorMaskSpec;
  knockout?: Knockout;
  /** Manga panels (v0.256.4): this path layer is its panel group\'s border. */
  panelBorder?: true;
  collapsed?: FileLayerData['collapsed'];
  /** Mask coverage, full-canvas PNG; `maskEnabled` false ⇒ the artist bypassed it. */
  mask?: ChunkRef;
  maskEnabled?: FileLayerData['maskEnabled'];
  /** Impasto relief height field, full-canvas PNG (R packed 16-bit). */
  height?: ChunkRef;
  texts?: FileLayerData['texts'];
  paths?: FileLayerData['paths'];
  vectorTree?: FileLayerData['vectorTree'];
  adjustmentKind?: FileLayerData['adjustmentKind'];
  adjustmentParams?: FileLayerData['adjustmentParams'];
  filters?: FileLayerData['filters'];
  styles?: FileLayerData['styles'];
  bbox?: FileLayerData['bbox'];
  chunk?: ChunkRef;
  /** Panel/frame spec (docs/manga-spec.md P6); groups only. */
  panel?: FileLayerData['panel'];
  children?: ManifestNode[];
}

interface Manifest {
  version: number;
  durationMs: number;
  doc: { width: number; height: number; activeLayerId: string | null };
  nodes: ManifestNode[];
  commands: RecCommand[];
  /** Parallel UI/cursor track (optional). */
  interactions?: RecInteraction[];
}

async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}


/** Encode a recording into a downloadable `.happypaint-rec` Blob. */
export async function encodeRecording(rec: Recording): Promise<Blob> {
  const chunks: Blob[] = [];
  let offset = 0;
  const push = (b: Blob): ChunkRef => {
    const ref = { offset, len: b.size };
    offset += b.size;
    chunks.push(b);
    return ref;
  };

  const toNode = (n: FileLayerData): ManifestNode => {
    if (n.children) {
      return {
        id: n.id, name: n.name, visible: n.visible, opacity: n.opacity,
        blendMode: n.blendMode, ...animMetaOf(n), ...panelMetaOf(n), ...labelMetaOf(n), styles: n.styles, children: n.children.map(toNode),
      };
    }
    const m: ManifestNode = {
      id: n.id, name: n.name, visible: n.visible, opacity: n.opacity,
      blendMode: n.blendMode, clipped: n.clipped, locked: n.locked,
      alphaLock: n.alphaLock, inheritAlpha: n.inheritAlpha, texts: n.texts, paths: n.paths, vectorTree: n.vectorTree,
      adjustmentKind: n.adjustmentKind, adjustmentParams: n.adjustmentParams, filters: n.filters, styles: n.styles,
      metallic: n.metallic, maskEnabled: n.maskEnabled, ...animMetaOf(n), ...labelMetaOf(n), ...lookMetaOf(n),
    };
    if (n.png && n.bbox) {
      m.bbox = n.bbox;
      m.chunk = push(n.png);
    }
    // A replay starts from these layers, so anything that changes how they look
    // has to travel with them — a masked or impasto layer replayed without its
    // mask or relief renders nothing like the session being replayed.
    if (n.maskPng) m.mask = push(n.maskPng);
    if (n.heightPng) m.height = push(n.heightPng);
    return m;
  };

  const manifest: Manifest = {
    version: VERSION,
    durationMs: rec.durationMs,
    doc: {
      width: rec.docInit.width,
      height: rec.docInit.height,
      activeLayerId: rec.docInit.activeLayerId,
    },
    nodes: rec.docInit.layers.map(toNode),
    commands: rec.commands,
    interactions: rec.interactions,
  };

  const manifestBytes = await deflate(new TextEncoder().encode(JSON.stringify(manifest)));
  const header = new ArrayBuffer(HEADER_BYTES);
  const dv = new DataView(header);
  for (let i = 0; i < 4; i++) dv.setUint8(i, MAGIC.charCodeAt(i));
  dv.setUint16(4, VERSION, true);
  dv.setUint16(6, 0, true); // flags (reserved)
  dv.setUint32(8, manifestBytes.byteLength, true);
  return new Blob([header, manifestBytes, ...chunks], { type: RECORDING_MIME });
}

/** Decode a `.happypaint-rec` Blob back into a Recording (for replay/import). */
export async function decodeRecording(file: Blob): Promise<Recording> {
  const dv = new DataView(await file.slice(0, HEADER_BYTES).arrayBuffer());
  const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (magic !== MAGIC) throw new Error('Not a .happypaint-rec file');
  const version = dv.getUint16(4, true);
  if (version > VERSION) throw new Error(`Unsupported recording version ${version}`);
  const manifestLen = dv.getUint32(8, true);
  // Budgets before trust (review F10): see container-guard.ts.
  const what = 'recording';
  checkManifestSpan(HEADER_BYTES, manifestLen, file.size, what);

  const manifestBytes = new Uint8Array(
    await file.slice(HEADER_BYTES, HEADER_BYTES + manifestLen).arrayBuffer(),
  );
  const raw = parseManifest(await inflateLimited(manifestBytes, MAX_MANIFEST_BYTES, what), what);
  const base = HEADER_BYTES + manifestLen;
  const rawDoc = raw.doc as Record<string, unknown> | undefined;
  if (!rawDoc || typeof rawDoc !== 'object') throw new FileFormatError(`This ${what} is damaged (no document inside).`);
  checkCanvas(rawDoc.width, rawDoc.height, what);
  checkNodes(raw.nodes, file.size - base, what);
  if (!Array.isArray(raw.commands) || (raw.interactions !== undefined && !Array.isArray(raw.interactions))) {
    throw new FileFormatError(`This ${what} is damaged (its steps are unreadable).`);
  }
  if (!raw.commands.every((c) => !!c && typeof c === 'object' && typeof (c as { op?: unknown }).op === 'string' && Number.isFinite((c as { t?: unknown }).t))) {
    throw new FileFormatError(`This ${what} is damaged (a step is unreadable).`);
  }
  const manifest = raw as unknown as Manifest;

  const slice = (c?: ChunkRef): Blob | undefined =>
    c ? file.slice(base + c.offset, base + c.offset + c.len, 'image/png') : undefined;

  const toLayer = (n: ManifestNode): FileLayerData =>
    n.children
      ? {
          id: n.id, name: n.name, visible: n.visible, opacity: n.opacity,
          blendMode: n.blendMode, ...animMetaOf(n), ...panelMetaOf(n), ...labelMetaOf(n), styles: n.styles, children: n.children.map(toLayer),
        }
      : {
          id: n.id, name: n.name, visible: n.visible, opacity: n.opacity,
          blendMode: n.blendMode, clipped: n.clipped, locked: n.locked,
          alphaLock: n.alphaLock, inheritAlpha: n.inheritAlpha, texts: n.texts, paths: n.paths, vectorTree: n.vectorTree,
          adjustmentKind: n.adjustmentKind, adjustmentParams: n.adjustmentParams, filters: n.filters, styles: n.styles,
          metallic: n.metallic, maskEnabled: n.maskEnabled, ...animMetaOf(n), ...labelMetaOf(n), ...lookMetaOf(n),
          bbox: n.bbox, png: slice(n.chunk),
          maskPng: slice(n.mask), heightPng: slice(n.height),
        };

  return {
    version: 1,
    durationMs: manifest.durationMs,
    docInit: {
      width: manifest.doc.width,
      height: manifest.doc.height,
      activeLayerId: manifest.doc.activeLayerId ?? null,
      layers: manifest.nodes.map(toLayer),
    },
    commands: manifest.commands,
    interactions: manifest.interactions,
  };
}
