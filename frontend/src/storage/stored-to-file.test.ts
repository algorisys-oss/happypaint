import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { storedNodeToFile } from './stored-to-file';
import type { StoredNode } from './document-db';

/**
 * The stored → file node conversion (docs/manga-spec.md P5).
 *
 * `StoredNode` and `FileLayerData` are the same 27 fields plus `bbox`, and this
 * converter copies them by hand — which is the exact shape of the bug this repo
 * has shipped more than any other: a field added to one list and not the copier,
 * with nothing failing anywhere. So the field lists are read out of the SOURCE
 * and compared, with every exemption carrying a written reason.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const read = (rel: string) => readFileSync(join(import.meta.dir, '..', rel), 'utf8');

/** Field names declared in an interface, read from its source declaration. */
function interfaceFields(src: string, name: string): string[] {
  const at = src.indexOf(`export interface ${name} {`);
  expect(at).toBeGreaterThan(-1);
  let depth = 0;
  let end = at;
  const open = src.indexOf('{', at);
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) {
      end = i;
      break;
    }
  }
  const body = src.slice(open + 1, end);
  return [...body.matchAll(/^\s{2}(\w+)\??:/gm)].map((m) => m[1]);
}

describe('stored → file carries every field', () => {
  const CONVERTER = read('storage/stored-to-file.ts');
  const stored = interfaceFields(read('storage/document-db.ts'), 'StoredNode');
  const file = interfaceFields(read('engine/paint-engine.ts'), 'FileLayerData');

  /** Fields the converter does not name directly, each with the reason. */
  const EXEMPT: Record<string, string> = {
    bbox: 'Derived, not copied: written only alongside a legacy full-canvas png, as that image cropped to the whole document.',
    psdPixelsUnchanged: 'Set only by serializeLayersForFile for the PSD writer (a live comparison against the engine), never stored.',
    psdMaskUnchanged: 'Set only by serializeLayersForFile for the PSD writer (a live comparison against the engine), never stored.',
  };

  test('the two types really are near-identical — the premise of this test', () => {
    // If they diverge substantially the copy-by-hand approach stops being
    // reasonable and this test should be reconsidered, not silenced.
    const onlyInFile = file.filter((f) => !stored.includes(f));
    expect(onlyInFile.sort()).toEqual(['bbox', 'psdMaskUnchanged', 'psdPixelsUnchanged']);
  });

  test('every StoredNode field is named by the converter', () => {
    for (const f of stored) {
      expect(CONVERTER, `storedNodeToFile never reads node.${f}`).toContain(`node.${f}`);
    }
  });

  test('every FileLayerData field is written, or exempted with a reason', () => {
    for (const f of file) {
      if (EXEMPT[f]) {
        expect(EXEMPT[f].length).toBeGreaterThan(30);
        continue;
      }
      // Written either as `out.f =` or in the initial object literal (`f:`),
      // which is where the five non-optional fields are set.
      expect(CONVERTER, `storedNodeToFile never writes ${f}`).toMatch(
        new RegExp(`(out\\.${f}\\s*=|^\\s*${f}: node\\.${f},)`, 'm'),
      );
    }
  });

  test('exemptions name fields that still exist', () => {
    for (const f of Object.keys(EXEMPT)) expect(file).toContain(f);
  });
});

describe('storedNodeToFile', () => {
  const base: StoredNode = {
    id: 'l1',
    name: 'Art',
    visible: true,
    opacity: 0.5,
    blendMode: 'multiply',
  };

  test('carries the required fields through', () => {
    expect(storedNodeToFile(base, 100, 80)).toMatchObject({
      id: 'l1',
      name: 'Art',
      visible: true,
      opacity: 0.5,
      blendMode: 'multiply',
    });
  });

  test('absent optionals stay absent — a file gains no key the document lacked', () => {
    const out = storedNodeToFile(base, 100, 80);
    expect('clipped' in out).toBe(false);
    expect('panel' in out).toBe(false);
    expect('tiles' in out).toBe(false);
  });

  test('a false flag is carried, not dropped as falsy', () => {
    // `visible: false` and `clipped: false` mean something; a truthiness check
    // would silently turn a hidden layer visible on export.
    const out = storedNodeToFile({ ...base, visible: false, clipped: false }, 100, 80);
    expect(out.visible).toBe(false);
    expect(out.clipped).toBe(false);
  });

  test('opacity 0 survives', () => {
    expect(storedNodeToFile({ ...base, opacity: 0 }, 100, 80).opacity).toBe(0);
  });

  test('a legacy full-canvas png gains a full-canvas bbox', () => {
    const png = new Blob(['x']);
    const out = storedNodeToFile({ ...base, png }, 640, 480);
    expect(out.png).toBe(png);
    expect(out.bbox).toEqual({ x: 0, y: 0, width: 640, height: 480 });
  });

  test('tiles win over a legacy png, and bring no bbox', () => {
    const out = storedNodeToFile(
      { ...base, png: new Blob(['old']), tiles: [{ key: 1, hash: 'h', png: new Blob(['t']) }] },
      640,
      480,
    );
    expect(out.tiles).toHaveLength(1);
    expect(out.png).toBeUndefined();
    expect(out.bbox).toBeUndefined();
  });

  test('hash-less tiles get DISTINCT hashes — dedup must not merge them', () => {
    // The failure this prevents: encodeHappyPaint reuses one chunk per hash, so
    // two tiles sharing a sentinel hash would come back as the same pixels.
    const out = storedNodeToFile(
      {
        ...base,
        tiles: [
          { key: 1, png: new Blob(['a']) },
          { key: 2, png: new Blob(['b']) },
        ],
      },
      100,
      80,
    );
    const hashes = out.tiles!.map((t) => t.hash);
    expect(new Set(hashes).size).toBe(2);
    expect(hashes.every((h) => h.length > 0)).toBe(true);
  });

  test('a real hash is kept, so dedup still works where it can', () => {
    const out = storedNodeToFile(
      { ...base, tiles: [{ key: 1, hash: 'abc', png: new Blob(['a']) }] },
      100,
      80,
    );
    expect(out.tiles![0].hash).toBe('abc');
  });

  test('mask tiles are scoped apart from pixel tiles', () => {
    // Same tile key on both would otherwise generate the same fallback hash and
    // dedup a mask against the pixels it masks.
    const out = storedNodeToFile(
      {
        ...base,
        tiles: [{ key: 7, png: new Blob(['a']) }],
        maskTiles: [{ key: 7, png: new Blob(['b']) }],
      },
      100,
      80,
    );
    expect(out.tiles![0].hash).not.toBe(out.maskTiles![0].hash);
  });

  test('groups recurse, and their children convert too', () => {
    const out = storedNodeToFile(
      { ...base, children: [{ ...base, id: 'c1', name: 'Inside', clipped: true }] },
      100,
      80,
    );
    expect(out.children).toHaveLength(1);
    expect(out.children![0]).toMatchObject({ id: 'c1', name: 'Inside', clipped: true });
  });

  test('a panel spec rides along on a group', () => {
    const panel = { outline: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], gutter: 8 };
    expect(storedNodeToFile({ ...base, panel }, 100, 80).panel).toEqual(panel);
  });
});
