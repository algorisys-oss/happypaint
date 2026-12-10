/**
 * The custom brush tips and grains a drawing carries (R5, v0.241.26;
 * engine/stroke/path-brush.ts): between the engine's registries (base64, as
 * the brush library keeps them) and storage (raw bytes, a chunk each in
 * `.happypaint`).
 */
import { getGrain, registerGrain } from '../engine/brush/brush-grain';
import { hasTip, registerImageTip, tipMaskToBase64 } from '../engine/brush/brush-tips';
import type { StoredAsset as StoredBrushAsset } from './document-db';

type EngineAsset = { kind: 'tip' | 'grain'; id: string; name?: string; data: string };

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** One Blob per asset, reused across saves (an asset's bytes never change under its id). */
const blobs = new Map<string, { b64: string; blob: Blob }>();

/** The engine's list (`brushAssetsForSave`) as stored; undefined when empty. */
export function brushAssetsToStored(list: EngineAsset[]): StoredBrushAsset[] | undefined {
  if (!list.length) return undefined;
  return list.map((a) => {
    const key = `${a.kind}:${a.id}`;
    let hit = blobs.get(key);
    if (!hit || hit.b64 !== a.data) {
      hit = { b64: a.data, blob: new Blob([fromBase64(a.data)], { type: 'application/octet-stream' }) };
      blobs.set(key, hit);
    }
    return { kind: a.kind, id: a.id, ...(a.name ? { name: a.name } : {}), data: hit.blob };
  });
}

/**
 * Register a drawing's tips and grains before it is drawn, so its paths find
 * them. One already registered under that id (the library's own) is kept.
 * A bad entry is skipped: its paths draw as they would without it.
 */
export async function registerStoredBrushAssets(list: StoredBrushAsset[] | undefined): Promise<void> {
  for (const a of list ?? []) {
    if (a.kind !== 'tip' && a.kind !== 'grain') continue; // fonts: state/drawing-fonts.ts
    try {
      if (a.kind === 'tip' ? hasTip(a.id) : getGrain(a.id)) continue;
      const bytes = new Uint8Array(await a.data.arrayBuffer());
      const side = Math.round(Math.sqrt(bytes.length));
      if (!bytes.length || side * side !== bytes.length) continue; // not a square 8-bit map
      const b64 = tipMaskToBase64(bytes);
      if (a.kind === 'tip') registerImageTip(a.id, b64);
      else registerGrain(a.id, b64, a.name ?? a.id);
    } catch (err) {
      console.warn('[brush-assets] could not register', a.kind, a.id, err);
    }
  }
}
