/**
 * container-guard — the checks a file has to pass before its manifest is
 * trusted (review F10, 2026-11-11).
 *
 * `.happypaint` and `.happypaint-rec` files are `header + deflated JSON
 * manifest + chunks`, and the readers trusted all of it: a manifest length past
 * the end of the file, a few KB that inflate to gigabytes, a 10⁹ × 10⁹ canvas,
 * a node tree thousands deep, or a chunk reference pointing outside the file
 * all went straight into allocation or recursion. These are budgets, not a
 * full schema — generous enough for any real drawing, small enough that a bad
 * or hostile file fails with a message instead of taking the tab down.
 */

/** A file that fails a check: shown to the user as-is. */
export class FileFormatError extends Error {
  override name = 'FileFormatError';
}

/** Largest manifest, inflated. A 300-layer tiled drawing is a few MB. */
export const MAX_MANIFEST_BYTES = 256 * 1024 * 1024;
/** Largest canvas side any device can make (the GPU cap is lower). */
export const MAX_CANVAS_SIDE = 32_768;
/** Layer-tree limits: far beyond any real document. */
export const MAX_NODES = 50_000;
export const MAX_DEPTH = 64;

/** The manifest must fit inside the file. */
export function checkManifestSpan(headerBytes: number, manifestLen: number, fileSize: number, what: string): void {
  if (!Number.isInteger(manifestLen) || manifestLen <= 0 || headerBytes + manifestLen > fileSize) {
    throw new FileFormatError(`This ${what} is damaged or incomplete (its contents run past the end of the file).`);
  }
}

/** Inflate deflate-raw, giving up once the output passes `max` bytes. */
export async function inflateLimited(bytes: Uint8Array, max: number, what: string): Promise<Uint8Array> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) {
        await reader.cancel().catch(() => {});
        throw new FileFormatError(`This ${what} is too large to open (its contents unpack past ${Math.round(max / 1048576)} MB).`);
      }
      parts.push(value);
    }
  } catch (err) {
    if (err instanceof FileFormatError) throw err;
    throw new FileFormatError(`This ${what} is damaged (its contents would not unpack).`);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

/** Parse the inflated manifest; it must be a JSON object. */
export function parseManifest(bytes: Uint8Array, what: string): Record<string, unknown> {
  let v: unknown;
  try {
    v = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new FileFormatError(`This ${what} is damaged (its contents are not readable).`);
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new FileFormatError(`This ${what} is damaged (no document inside).`);
  return v as Record<string, unknown>;
}

export interface ChunkRef {
  offset: number;
  len: number;
}

const isRef = (v: unknown): v is ChunkRef =>
  !!v && typeof v === 'object' && Number.isInteger((v as ChunkRef).offset) && Number.isInteger((v as ChunkRef).len);

/** A chunk reference must be whole numbers inside the chunk area. Absent is fine. */
export function checkRef(ref: unknown, chunkBytes: number, what: string): void {
  if (ref === undefined || ref === null) return;
  if (!isRef(ref) || ref.offset < 0 || ref.len < 0 || ref.offset + ref.len > chunkBytes) {
    throw new FileFormatError(`This ${what} is damaged (a layer's pixels point outside the file).`);
  }
}

/**
 * Canvas size: whole numbers, 1 … MAX_CANVAS_SIDE. A real size above the
 * limit is not damage — a later version may raise the limit — so it says so
 * (review R1) instead of calling the size impossible.
 */
export function checkCanvas(width: unknown, height: unknown, what: string): void {
  const whole = (n: unknown) => Number.isInteger(n) && (n as number) >= 1;
  if (!whole(width) || !whole(height)) {
    throw new FileFormatError(`This ${what} has an impossible canvas size (${String(width).slice(0, 20)} × ${String(height).slice(0, 20)}).`);
  }
  if ((width as number) > MAX_CANVAS_SIDE || (height as number) > MAX_CANVAS_SIDE) {
    throw new FileFormatError(
      `This ${what} is ${width} × ${height} px, larger than this version of happypaint can open (up to ${MAX_CANVAS_SIDE.toLocaleString('en-US')} px a side).`,
    );
  }
}

/** The chunk references a manifest node may carry (both formats). */
export function nodeRefs(n: Record<string, unknown>): unknown[] {
  const refs: unknown[] = [n.chunk, n.mask, n.height];
  const ov = n.overflow as { chunk?: unknown; tiles?: unknown } | undefined;
  if (ov) {
    refs.push(ov.chunk);
    // Off-canvas tiles (R7): checked like the other tile lists below.
    if (ov.tiles !== undefined) {
      if (!Array.isArray(ov.tiles)) refs.push(false);
      else for (const t of ov.tiles) refs.push((t as { chunk?: unknown } | null)?.chunk ?? false);
    }
  }
  const psd = n.psd as { chunk?: unknown } | undefined;
  if (psd) refs.push(psd.chunk);
  for (const list of [n.tiles, n.maskTiles, n.heightTiles]) {
    if (list === undefined) continue;
    if (!Array.isArray(list)) refs.push(false);
    else for (const t of list) refs.push((t as { chunk?: unknown } | null)?.chunk ?? false);
  }
  return refs;
}

/**
 * The layer tree: an array of objects with string ids, `children` arrays for
 * groups, within the node and depth budgets, and every chunk reference inside
 * the file. Iterative, so a deep tree can't overflow the stack here.
 */
export function checkNodes(nodes: unknown, chunkBytes: number, what: string): void {
  if (!Array.isArray(nodes)) throw new FileFormatError(`This ${what} is damaged (no layer list).`);
  const stack: { list: unknown[]; depth: number }[] = [{ list: nodes, depth: 1 }];
  let count = 0;
  while (stack.length) {
    const { list, depth } = stack.pop()!;
    if (depth > MAX_DEPTH) throw new FileFormatError(`This ${what} nests groups too deeply to open.`);
    for (const raw of list) {
      if (++count > MAX_NODES) throw new FileFormatError(`This ${what} has too many layers to open.`);
      if (!raw || typeof raw !== 'object') throw new FileFormatError(`This ${what} is damaged (a layer is unreadable).`);
      const n = raw as Record<string, unknown>;
      if (typeof n.id !== 'string') throw new FileFormatError(`This ${what} is damaged (a layer has no id).`);
      for (const ref of nodeRefs(n)) checkRef(ref, chunkBytes, what);
      if (n.children !== undefined) {
        if (!Array.isArray(n.children)) throw new FileFormatError(`This ${what} is damaged (a group is unreadable).`);
        stack.push({ list: n.children, depth: depth + 1 });
      }
    }
  }
}
