import { describe, expect, test } from 'bun:test';
import type { FileLayerData } from '../engine/paint-engine';
import { decodeHappyPaint, encodeHappyPaint, readSavedPicture, type HappyPaintMeta } from './happypaint-file';
import { defaultEffect } from '../engine/styles/layer-styles';
import { crc32 } from './crc32';

/**
 * The native `.happypaint` container, round-tripped headlessly.
 *
 * The point of these tests is the ANIMATION metadata. It rides on the layer
 * tree as optional fields, which made it easy to add — and just as easy to
 * drop, because a group and a layer are written by two different branches and
 * only one of them was carrying the fields. A saved exposure sheet reopened as
 * a flipbook, with no error anywhere: the file simply didn't say it was a
 * track. Nothing here touches pixels, so it runs without a canvas or a GL
 * context — encode/decode only need Blob + CompressionStream.
 *
 * Run with `bun run test` (from `frontend/`).
 */

/** headCrc of a generation-12 file's bytes (spec §1): header with the field
 *  zeroed, then the manifest. */
function headCrcOf(u: Uint8Array): number {
  const dv = new DataView(u.buffer, u.byteOffset);
  const headerLen = dv.getUint32(8, true);
  const sealed = u.slice(0, headerLen + dv.getUint32(12, true));
  sealed.fill(0, 16, 20);
  return crc32(sealed);
}

const deflateJson = async (v: unknown) =>
  new Uint8Array(await new Response(new Blob([new TextEncoder().encode(JSON.stringify(v))]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());

/** A generation-12 file's manifest and chunk area. */
async function openUp(b: Blob): Promise<{ manifest: Record<string, any>; chunks: Uint8Array }> {
  const u = new Uint8Array(await b.arrayBuffer());
  const dv = new DataView(u.buffer);
  const headerLen = dv.getUint32(8, true);
  const base = headerLen + dv.getUint32(12, true);
  const json = await new Response(new Blob([u.slice(headerLen, base)]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  return { manifest: JSON.parse(json), chunks: u.slice(base) };
}

/** Seal a manifest + chunk area as a generation-`version` file (≥ 12 layout). */
async function sealV12(manifest: unknown, chunks: Uint8Array, version = 12): Promise<Blob> {
  const z = await deflateJson(manifest);
  const u = new Uint8Array(20 + z.byteLength + chunks.byteLength);
  const dv = new DataView(u.buffer);
  'HPNT'.split('').forEach((c, i) => dv.setUint8(i, c.charCodeAt(0)));
  dv.setUint16(4, version, true);
  dv.setUint16(6, 0x0001, true);
  dv.setUint32(8, 20, true);
  dv.setUint32(12, z.byteLength, true);
  u.set(z, 20);
  u.set(chunks, 20 + z.byteLength);
  dv.setUint32(16, headCrcOf(u), true);
  return new Blob([u]);
}

/** A generation-11 file as v0.211.4 … v0.241.21 wrote it: 12-byte header,
 *  checksummed chunks, HPCK trailer. */
async function sealV11(manifest: unknown, chunks: Uint8Array): Promise<Uint8Array> {
  const z = await deflateJson(manifest);
  const u = new Uint8Array(12 + z.byteLength + chunks.byteLength + 8);
  const dv = new DataView(u.buffer);
  'HPNT'.split('').forEach((c, i) => dv.setUint8(i, c.charCodeAt(0)));
  dv.setUint16(4, 11, true);
  dv.setUint16(6, 0x0001, true);
  dv.setUint32(8, z.byteLength, true);
  u.set(z, 12);
  u.set(chunks, 12 + z.byteLength);
  const end = u.length - 8;
  'HPCK'.split('').forEach((c, i) => dv.setUint8(end + i, c.charCodeAt(0)));
  dv.setUint32(end + 4, crc32(u.subarray(0, 12 + z.byteLength)), true);
  return u;
}

const meta = (): HappyPaintMeta => ({
  id: 'doc1',
  name: 'Walk cycle',
  width: 64,
  height: 48,
  updatedAt: 1_000,
});

/** A pixel-free layer — enough to carry metadata through the container. */
const leaf = (id: string, extra: Partial<FileLayerData> = {}): FileLayerData => ({
  id,
  name: id,
  visible: true,
  opacity: 1,
  blendMode: 'normal',
  ...extra,
});

const group = (id: string, children: FileLayerData[], extra: Partial<FileLayerData> = {}): FileLayerData =>
  leaf(id, { children, ...extra });

async function roundTrip(nodes: FileLayerData[]) {
  const blob = await encodeHappyPaint(meta(), nodes, null, '0.0.0-test');
  return decodeHappyPaint(blob);
}

/**
 * A mask the artist switched OFF has to come back off. `maskEnabled` was the
 * field the whole persistence chain forgot: the layer panel offers "Disable
 * mask", the toggle is undoable and the compositor honours it at four sites,
 * but it appeared in none of the five storage types, none of the three
 * serializers and not the loader. So disabling a mask and reopening the
 * document silently re-enabled it — every pixel intact, the document rendering
 * differently from how it was saved. Fixed v0.173.8.
 *
 * Absent means enabled (the compositor tests `maskEnabled !== false`), so the
 * "stays absent" case below is what keeps existing files byte-identical.
 */
/**
 * Colour labels ride BOTH node kinds and group collapse rides groups — so this
 * covers the layer branch and the group branch of the same container, which is
 * exactly the split that has dropped a field here five times before. The decode
 * side is tested as much as the encode side deliberately: the group branch of
 * `toDecoded` was the one that forgot `labelMetaOf` while this was being built,
 * and a writer whose reader drops the field looks identical to no persistence
 * at all.
 */
describe('colour labels and group collapse survive the file', () => {
  test('a labelled layer comes back with its colour', async () => {
    const { nodes } = await roundTrip([leaf('a', { colorLabel: 'red' })]);
    expect(nodes[0].colorLabel).toBe('red');
  });

  test('a labelled GROUP comes back with its colour — the other branch', async () => {
    const { nodes } = await roundTrip([group('g', [leaf('a')], { colorLabel: 'violet' })]);
    expect(nodes[0].colorLabel).toBe('violet');
  });

  test('a collapsed group comes back collapsed', async () => {
    const { nodes } = await roundTrip([group('g', [leaf('a')], { collapsed: true })]);
    expect(nodes[0].collapsed).toBe(true);
  });

  test('a child inside a group keeps its own label', async () => {
    const { nodes } = await roundTrip([
      group('g', [leaf('a', { colorLabel: 'green' }), leaf('b')], { collapsed: true }),
    ]);
    expect(nodes[0].children?.[0].colorLabel).toBe('green');
    expect(nodes[0].children?.[1].colorLabel).toBeUndefined();
  });

  test('an unlabelled node gains no keys — older files stay byte-identical', async () => {
    const { nodes } = await roundTrip([group('g', [leaf('a')])]);
    expect('colorLabel' in nodes[0]).toBe(false);
    expect('collapsed' in nodes[0]).toBe(false);
    expect('colorLabel' in nodes[0].children![0]).toBe(false);
  });

  test('labels coexist with the animation and panel metadata on one group', async () => {
    // Three independent one-place spreads on the same branch; a later one
    // overwriting an earlier one would be silent.
    const { nodes } = await roundTrip([
      group('g', [leaf('a')], { animTrack: true, holdFrames: 4, colorLabel: 'blue', collapsed: true }),
    ]);
    expect(nodes[0].animTrack).toBe(true);
    expect(nodes[0].holdFrames).toBe(4);
    expect(nodes[0].colorLabel).toBe('blue');
    expect(nodes[0].collapsed).toBe(true);
  });
});

/**
 * Panels ride on GROUPS, and a group branch that forgets a field is this
 * project's most-repeated bug — `.happypaint` alone has dropped animation
 * fields at five points. So the native format gets a real round trip rather
 * than only a source-level pin.
 */
describe('panels survive the file', () => {
  const panel = {
    outline: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 80 }, { x: 0, y: 80 }],
    gutter: 16,
    border: 4,
    borderColor: '#000000',
  };

  test('a panel group keeps its outline, gutter and border', async () => {
    const out = await roundTrip([group('p1', [leaf('art')], { panel })]);
    expect(out.nodes[0].panel).toEqual(panel);
  });

  test('the outline survives point for point', async () => {
    // A polygon is an array of objects — the shape a shallow copy quietly
    // shares and a lossy serializer quietly truncates.
    const out = await roundTrip([group('p1', [leaf('art')], { panel })]);
    expect(out.nodes[0].panel?.outline).toHaveLength(4);
    expect(out.nodes[0].panel?.outline[2]).toEqual({ x: 100, y: 80 });
  });

  test('a plain group gains no panel key', async () => {
    const out = await roundTrip([group('g', [leaf('a')])]);
    expect(out.nodes[0].panel).toBeUndefined();
  });

  test('panels and animation metadata coexist on the same group', async () => {
    // A TRACK is a group too, so both one-place spreads land on the same branch
    // — the place where one of them is most likely to be dropped.
    const out = await roundTrip([group('p1', [leaf('a')], { panel, animTrack: true, holdFrames: 3 })]);
    expect(out.nodes[0].panel?.gutter).toBe(16);
    expect(out.nodes[0].animTrack).toBe(true);
    expect(out.nodes[0].holdFrames).toBe(3);
  });
});

describe('mask enable/disable survives the file', () => {
  test('a disabled mask comes back disabled', async () => {
    const out = await roundTrip([leaf('a', { maskEnabled: false })]);
    expect(out.nodes[0].maskEnabled).toBe(false);
  });

  test('a layer that never touched the toggle gains no key', async () => {
    // The convention the compositor already relies on: absent = enabled. If a
    // writer started emitting `true` here, every existing document would grow
    // the field on its next save for no behavioural gain.
    const out = await roundTrip([leaf('a')]);
    expect(out.nodes[0].maskEnabled).toBeUndefined();
  });

  test('an explicitly re-enabled mask round-trips as enabled', async () => {
    const out = await roundTrip([leaf('a', { maskEnabled: true })]);
    expect(out.nodes[0].maskEnabled).not.toBe(false);
  });

  test('siblings keep their own setting', async () => {
    const out = await roundTrip([
      leaf('off', { maskEnabled: false }),
      leaf('on'),
    ]);
    expect(out.nodes.map((n) => [n.id, n.maskEnabled ?? true])).toEqual([
      ['off', false],
      ['on', true],
    ]);
  });

  test('a disabled mask inside a group survives too', async () => {
    // Groups and layers are written by two different branches — the exact shape
    // of the bug these tests were originally written for.
    const out = await roundTrip([group('g', [leaf('child', { maskEnabled: false })])]);
    expect(out.nodes[0].children?.[0].maskEnabled).toBe(false);
  });
});

describe('happypaint file round trip', () => {
  test('the document meta survives', async () => {
    const out = await roundTrip([leaf('a')]);
    expect(out.meta.name).toBe('Walk cycle');
    expect(out.width).toBe(64);
    expect(out.height).toBe(48);
  });

  test('a flipbook keeps its holds and its background/foreground roles', async () => {
    const out = await roundTrip([
      leaf('bg', { animRole: 'background' }),
      leaf('f1', { holdFrames: 3 }),
      leaf('f2', { holdFrames: 2 }),
      leaf('fg', { animRole: 'foreground' }),
    ]);
    expect(out.nodes.map((n) => [n.id, n.holdFrames ?? 1])).toEqual([
      ['bg', 1],
      ['f1', 3],
      ['f2', 2],
      ['fg', 1],
    ]);
    expect(out.nodes[0].animRole).toBe('background');
    expect(out.nodes[3].animRole).toBe('foreground');
  });

  /**
   * The regression that motivated this file: `animTrack` lives on a GROUP, and
   * the group branch of the serialiser wrote only id/name/visible/opacity/
   * blendMode. The file came back as ordinary groups, so `isTracksDoc()` said
   * "flipbook" and every row collapsed into one.
   */
  test('an exposure sheet comes back as tracks, not as plain groups', async () => {
    const out = await roundTrip([
      leaf('paper', { animRole: 'background' }),
      group('colour', [leaf('c1', { holdFrames: 4 })], { animTrack: true }),
      group('line', [leaf('l1', { holdFrames: 2 }), leaf('l2', { holdFrames: 2, animStart: 3 })], {
        animTrack: true,
      }),
    ]);
    expect(out.nodes.map((n) => n.animTrack)).toEqual([undefined, true, true]);
  });

  test('every sheet keeps its own hold and its pinned column', async () => {
    const out = await roundTrip([
      group('line', [leaf('l1', { holdFrames: 2 }), leaf('l2', { holdFrames: 2, animStart: 5 })], {
        animTrack: true,
      }),
    ]);
    const sheets = out.nodes[0].children!;
    expect(sheets.map((s) => [s.id, s.holdFrames, s.animStart])).toEqual([
      ['l1', 2, undefined],
      ['l2', 2, 5],
    ]);
  });

  test('a gap is preserved: animStart 0 is a pin, not an absent field', async () => {
    // 0 is falsy, so any `if (n.animStart)` on the write path would silently
    // turn a sheet pinned to column 0 into a packed one.
    const out = await roundTrip([group('line', [leaf('l1', { animStart: 0 })], { animTrack: true })]);
    expect(out.nodes[0].children![0].animStart).toBe(0);
  });

  test('an ordinary group is untouched — no animation fields invented', async () => {
    const out = await roundTrip([group('folder', [leaf('a'), leaf('b')])]);
    expect(out.nodes[0].animTrack).toBeUndefined();
    expect(out.nodes[0].animStart).toBeUndefined();
    expect(out.nodes[0].children).toHaveLength(2);
  });

  test('the animation settings ride along in the document meta', async () => {
    const blob = await encodeHappyPaint(
      { ...meta(), animation: { enabled: true, fps: 24, loop: 'pingpong', onionBefore: 2, onionAfter: 1, onionOpacity: 0.4, onionTint: true } },
      [leaf('a')],
      null,
      '0.0.0-test',
    );
    const out = await decodeHappyPaint(blob);
    expect(out.meta.animation).toMatchObject({ enabled: true, fps: 24, loop: 'pingpong' });
  });

  test('drawing guides ride along in the document meta', async () => {
    const blob = await encodeHappyPaint(
      {
        ...meta(),
        guides: {
          lines: [{ id: 'g1', x: 100, y: 250, angle: Math.PI / 4 }],
          rulers: true,
          units: 'cm',
          snapGuides: true,
          grid: { enabled: true, size: 32, subdivisions: 2, snap: true, color: '#808080' },
        },
      },
      [leaf('a')],
      null,
      '0.0.0-test',
    );
    const out = await decodeHappyPaint(blob);
    expect(out.meta.guides?.lines).toHaveLength(1);
    expect(out.meta.guides?.lines?.[0]).toMatchObject({ x: 100, y: 250 });
    expect(out.meta.guides?.lines?.[0].angle).toBeCloseTo(Math.PI / 4);
    expect(out.meta.guides?.rulers).toBe(true);
    expect(out.meta.guides?.units).toBe('cm');
    expect(out.meta.guides?.grid?.size).toBe(32);
  });

  test('artboards ride along in the document meta (v0.228.0)', async () => {
    const boards = [{ id: 'ab1', name: 'Home', x: 10, y: 20, width: 300, height: 200 }];
    const out = await decodeHappyPaint(
      await encodeHappyPaint({ ...meta(), artboards: boards }, [leaf('a')], null, '0.0.0-test'),
    );
    expect(out.meta.artboards).toEqual(boards);
    const none = await decodeHappyPaint(await encodeHappyPaint(meta(), [leaf('a')], null, '0.0.0-test'));
    expect(none.meta.artboards).toBeUndefined();
  });

  test('the symbol library rides along in the document meta (v0.228.7)', async () => {
    const symbols = [{ id: 'S1', name: 'Badge', master: [{ subpaths: [{ closed: true, anchors: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }] }], fill: { color: [1, 0, 0] as [number, number, number], opacity: 1 } }] }];
    const out = await decodeHappyPaint(
      await encodeHappyPaint({ ...meta(), symbols }, [leaf('a')], null, '0.0.0-test'),
    );
    expect(out.meta.symbols).toEqual(symbols);
    const none = await decodeHappyPaint(await encodeHappyPaint(meta(), [leaf('a')], null, '0.0.0-test'));
    expect(none.meta.symbols).toBeUndefined();
  });

  test('global swatches and linked shapes survive a save (v0.245.0)', async () => {
    const swatches = [{ id: 'SW1', name: 'Brand red', color: [1, 0, 0] as [number, number, number] }];
    const sq = { closed: true, anchors: [{ x: 0, y: 0, kind: 'corner' as const }, { x: 4, y: 0, kind: 'corner' as const }, { x: 4, y: 4, kind: 'corner' as const }] };
    const linked = {
      id: 'p',
      subpaths: [sq],
      fill: { color: [1, 0, 0] as [number, number, number], opacity: 1, swatch: 'SW1' },
      stroke: { kind: 'plain' as const, brushId: 'x', size: 2, color: [1, 0, 0] as [number, number, number], opacity: 1, swatch: 'SW1' },
    };
    const out = await decodeHappyPaint(
      await encodeHappyPaint({ ...meta(), swatches }, [leaf('v', { paths: [linked] })], null, '0.0.0-test'),
    );
    expect(out.meta.swatches).toEqual(swatches);
    const v = out.nodes[0] as FileLayerData;
    expect(v.paths?.[0].fill).toEqual(linked.fill);
    expect(v.paths?.[0].stroke?.swatch).toBe('SW1');
    const none = await decodeHappyPaint(await encodeHappyPaint(meta(), [leaf('a')], null, '0.0.0-test'));
    expect(none.meta.swatches).toBeUndefined();
  });

  test('a document with no guides carries no guides key', async () => {
    const out = await decodeHappyPaint(
      await encodeHappyPaint(meta(), [leaf('a')], null, '0.0.0-test'),
    );
    expect(out.meta.guides).toBeUndefined();
  });

  test('a file that isn’t ours is rejected rather than misread', async () => {
    await expect(decodeHappyPaint(new Blob([new Uint8Array(64)]))).rejects.toThrow('Not a .happypaint file');
  });
});

/**
 * Smart filters (round 21) are a stack of plain-JSON recipes on a layer; the
 * pixels stay raw, so a file that dropped them would reopen looking different
 * with no error — exactly how `maskEnabled` went missing before.
 */
describe('smart filters survive the file', () => {
  const stack = [
    { id: 'f1', kind: 'gaussian-blur' as const, params: { radius: 12 } },
    { id: 'f2', kind: 'noise' as const, params: { amount: 0.3, mono: false }, enabled: false },
  ];

  test('the stack comes back in order, with its settings and its hidden flag', async () => {
    const out = await roundTrip([leaf('a', { filters: stack })]);
    expect(out.nodes[0].filters).toEqual(stack);
  });

  test('inside a group too', async () => {
    const out = await roundTrip([group('g', [leaf('a', { filters: stack })])]);
    expect(out.nodes[0].children![0].filters).toEqual(stack);
  });

  test('a layer without filters gains no key', async () => {
    const out = await roundTrip([leaf('a')]);
    expect(out.nodes[0].filters).toBeUndefined();
  });
});

/**
 * Layer styles (round 26) are a recipe like smart filters: dropping them would
 * reopen a stroked, shadowed layer as bare pixels with no error.
 */
describe('layer styles survive the file', () => {
  const styles = {
    fillOpacity: 0.4,
    effects: [
      { ...defaultEffect('stroke'), size: 5, color: '#112233', position: 'center' as const },
      { ...defaultEffect('drop-shadow'), enabled: false },
      defaultEffect('gradient-overlay'),
    ],
  };

  test('every effect comes back with its settings, off ones included', async () => {
    const out = await roundTrip([leaf('a', { styles })]);
    expect(out.nodes[0].styles).toEqual(styles);
  });

  test('a styled group keeps its styles (v0.196.4)', async () => {
    const out = await roundTrip([{ ...group('g', [leaf('a')]), styles }]);
    expect(out.nodes[0].styles).toEqual(styles);
  });

  test('inside a group too, and an unstyled layer gains no key', async () => {
    const out = await roundTrip([group('g', [leaf('a', { styles }), leaf('b')])]);
    expect(out.nodes[0].children![0].styles).toEqual(styles);
    expect(out.nodes[0].children![1].styles).toBeUndefined();
  });
});

/**
 * Off-canvas pixels (round 22): a layer moved half off the canvas keeps the
 * part outside, as a rect + PNG. Losing the key on save or open would bring
 * back exactly the deletion the artist reported, only one reopen later.
 */
describe('off-canvas pixels survive the file', () => {
  const png = new Blob([new Uint8Array([137, 80, 78, 71, 1, 2, 3])], { type: 'image/png' });

  test('the rect and the PNG bytes round-trip', async () => {
    const rect = { x: -120, y: 10, width: 120, height: 30 };
    const out = await roundTrip([leaf('a', { overflow: { rect, png } })]);
    expect(out.nodes[0].overflow?.rect).toEqual(rect);
    const bytes = new Uint8Array(await out.nodes[0].overflow!.png.arrayBuffer());
    expect([...bytes]).toEqual([137, 80, 78, 71, 1, 2, 3]);
  });

  test('inside a group too', async () => {
    const rect = { x: 64, y: 0, width: 5, height: 5 };
    const out = await roundTrip([group('g', [leaf('child', { overflow: { rect, png } })])]);
    expect(out.nodes[0].children?.[0].overflow?.rect).toEqual(rect);
  });

  test('a layer with nothing off-canvas gains no key', async () => {
    const out = await roundTrip([leaf('a')]);
    expect(out.nodes[0].overflow).toBeUndefined();
    expect((await openUp(await encodeHappyPaint(meta(), [leaf('a')], null, '0.0.0-test'))).manifest.requires).toBeUndefined();
  });
});

/**
 * R7 (v0.241.29): off-canvas pixels as 256² tiles at SIGNED grid indices, so
 * no step needs one canvas of the whole off-canvas area (a large move used to
 * exceed the browser's canvas-area limit on save). An older reader would open
 * the drawing without them and lose them on its next save, so a file holding
 * them lists `overflow-tiles` in `requires` (spec §2).
 */
describe('off-canvas tiles (R7)', () => {
  const t = (x: number, y: number, body: string) => ({ x, y, png: new Blob([body], { type: 'image/png' }) });
  const rect = { x: -300, y: -20, width: 290, height: 600 };

  test('tiles at negative indices round-trip byte for byte, and the file requires overflow-tiles', async () => {
    const nodes = [leaf('a', { overflow: { rect, tiles: [t(-2, -1, 'A'), t(-1, -1, 'B'), t(-2, 0, 'C'), t(-1, 1, 'D')] } })];
    const blob = await encodeHappyPaint(meta(), nodes, null, '0.0.0-test');
    const { manifest } = await openUp(blob);
    expect(manifest.requires).toEqual(['overflow-tiles']);
    expect(manifest.minApp).toBe('0.241.29');
    expect(manifest.nodes[0].overflow.chunk).toBeUndefined(); // no whole-rect image
    const ov = (await decodeHappyPaint(blob)).nodes[0].overflow!;
    expect(ov.rect).toEqual(rect);
    expect(ov.png).toBeUndefined();
    expect(await Promise.all(ov.tiles!.map(async (x) => [x.x, x.y, await x.png.text()]))).toEqual([[-2, -1, 'A'], [-1, -1, 'B'], [-2, 0, 'C'], [-1, 1, 'D']]);
  });

  test('float tiles keep their format', async () => {
    const out = await roundTrip([leaf('a', { overflow: { rect, tiles: [t(-1, 0, 'F')], fmt: 'f32' } })]);
    expect(out.nodes[0].overflow?.fmt).toBe('f32');
    expect(out.nodes[0].overflow?.tiles?.[0].png.type).toBe('application/x-happypaint-float-tile');
  });

  test('the single-image form is still written as it is (a book page stored before R7) and needs no feature', async () => {
    const png = new Blob(['whole'], { type: 'image/png' });
    const blob = await encodeHappyPaint(meta(), [leaf('a', { overflow: { rect, png } })], null, '0.0.0-test');
    expect((await openUp(blob)).manifest.requires).toBeUndefined();
    expect(await (await decodeHappyPaint(blob)).nodes[0].overflow!.png!.text()).toBe('whole');
  });

  test('a tile with a malformed index is dropped; the rest of the drawing opens', async () => {
    const blob = await encodeHappyPaint(meta(), [leaf('a', { overflow: { rect, tiles: [t(-2, 0, 'keep'), t(-1, 0, 'drop'), t(-1, 1, 'far')] } })], null, '0.0.0-test');
    const { manifest, chunks } = await openUp(blob);
    const tiles = manifest.nodes[0].overflow.tiles;
    tiles[1].x = 0.5;
    tiles[2].y = 1e9;
    const ov = (await decodeHappyPaint(await sealV12(manifest, chunks))).nodes[0].overflow!;
    expect(await Promise.all(ov.tiles!.map((x) => x.png.text()))).toEqual(['keep']);
  });

  test('a damaged tile chunk reads as empty, like any other tile (spec §5); its neighbour is intact', async () => {
    const blob = await encodeHappyPaint(meta(), [leaf('a', { overflow: { rect, tiles: [t(-2, 0, 'past'), t(-1, 0, 'crc'), t(-1, 1, 'good')] } })], null, '0.0.0-test');
    const { manifest, chunks } = await openUp(blob);
    const tiles = manifest.nodes[0].overflow.tiles;
    tiles[0].chunk = { ...tiles[0].chunk, offset: 1e6 };
    tiles[1].chunk = { ...tiles[1].chunk, crc: (tiles[1].chunk.crc ^ 1) >>> 0 };
    const ov = (await decodeHappyPaint(await sealV12(manifest, chunks))).nodes[0].overflow!;
    expect(await Promise.all(ov.tiles!.map((x) => x.png.text()))).toEqual(['', '', 'good']);
  });
});

/** Saved selections (v0.194.0) are document metadata, like guides. */
describe('saved selections survive the file', () => {
  test('names and run-length masks come back', async () => {
    const saved = [{ id: 's1', name: 'Hair', w: 4, h: 2, rle: '1,2,5' }];
    const blob = await encodeHappyPaint({ ...meta(), savedSelections: saved }, [leaf('a')], null, '0.0.0-test');
    const out = await decodeHappyPaint(blob);
    expect(out.meta.savedSelections).toEqual(saved);
  });
  test('a document without any stays without the key', async () => {
    const out = await decodeHappyPaint(await encodeHappyPaint(meta(), [leaf('a')], null, '0.0.0-test'));
    expect(out.meta.savedSelections).toBeUndefined();
  });
});

describe('watercolour physics (wetModel, v0.199.0)', () => {
  test('a drawing keeps the physics it was painted with across save and open', async () => {
    const blob = await encodeHappyPaint({ ...meta(), wetModel: 2 }, [leaf('a')], null, '0.0.0-test');
    expect((await decodeHappyPaint(blob)).meta.wetModel).toBe(2);
  });

  test('a file from before it opens with the original physics', async () => {
    const blob = await encodeHappyPaint(meta(), [leaf('a')], null, '0.0.0-test');
    expect((await decodeHappyPaint(blob)).meta.wetModel).toBeUndefined();
  });
});

/**
 * A PSD-born document keeps its Photoshop originals through a .happypaint save
 * (docs/psd-parity-spec.md, phase 2): each layer's record and the file shell
 * are binary chunks, and the fingerprints ride in the manifest.
 */
describe('PSD originals survive a .happypaint round trip', () => {
  test('layer records, fingerprints and the file shell come back byte for byte', async () => {
    const raw = new Uint8Array([0, 0, 1, 2, 3, 250, 251, 252]);
    const groupRaw = new Uint8Array([0, 0, 2, 9, 8, 7]);
    const shell = new Uint8Array([56, 66, 80, 83, 0, 1, 42]);
    const blob = await encodeHappyPaint(
      { ...meta(), psd: { shell: new Blob([shell]), layersIn: 'Lr16', layerCount: -3, layerTrailing: 2 } },
      [
        group('g', [leaf('a', { psd: { raw: new Blob([raw]), pixelSig: 'p1', maskSig: 'm1', mappedSig: '[null,null,null]' } })], {
          psd: { raw: new Blob([groupRaw]), mappedSig: 'g' },
        }),
      ],
      null,
      '0.0.0-test',
    );
    const out = await decodeHappyPaint(blob);
    const a = out.nodes[0].children![0];
    expect(new Uint8Array(await a.psd!.raw.arrayBuffer())).toEqual(raw);
    expect([a.psd!.pixelSig, a.psd!.maskSig, a.psd!.mappedSig]).toEqual(['p1', 'm1', '[null,null,null]']);
    expect(new Uint8Array(await out.nodes[0].psd!.raw.arrayBuffer())).toEqual(groupRaw);
    expect(new Uint8Array(await out.meta.psd!.shell.arrayBuffer())).toEqual(shell);
    expect([out.meta.psd!.layersIn, out.meta.psd!.layerCount, out.meta.psd!.layerTrailing]).toEqual(['Lr16', -3, 2]);
  });
});

describe('a damaged or hostile file fails cleanly (review F10)', () => {
  const HEADER = 12;
  const rebuild = async (manifest: object, chunks = new Uint8Array(0)) => {
    const z = new Uint8Array(await new Response(new Blob([new TextEncoder().encode(JSON.stringify(manifest))]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const h = new DataView(new ArrayBuffer(HEADER));
    'HPNT'.split('').forEach((c, i) => h.setUint8(i, c.charCodeAt(0)));
    h.setUint16(4, 7, true);
    h.setUint32(8, z.byteLength, true);
    return new Blob([h.buffer, z, chunks]);
  };
  const base = { doc: { id: 'd', name: 'x', width: 64, height: 48 }, nodes: [] as object[] };

  test('a manifest length past the end of the file', async () => {
    const good = new Uint8Array(await (await encodeHappyPaint(meta(), [leaf('a')], null, 't')).arrayBuffer());
    new DataView(good.buffer).setUint32(8, good.byteLength * 4, true);
    await expect(decodeHappyPaint(new Blob([good]))).rejects.toThrow('past the end');
  });

  test('an impossible canvas size', async () => {
    await expect(decodeHappyPaint(await rebuild({ ...base, doc: { ...base.doc, width: 0 } }))).rejects.toThrow('impossible canvas size');
    await expect(decodeHappyPaint(await rebuild({ ...base, doc: { ...base.doc, width: 1.5 } }))).rejects.toThrow('impossible canvas size');
  });

  test('a canvas above the limit says the limit, not "impossible" (review R1)', async () => {
    await expect(decodeHappyPaint(await rebuild({ ...base, doc: { ...base.doc, width: 40_000 } }))).rejects.toThrow('larger than this version of happypaint can open');
  });

  test('a tile pointing past the end of the file is damage: blank, the layer kept (spec §5)', async () => {
    const nodes = [{ id: 'a', name: 'a', visible: true, opacity: 1, blendMode: 'normal', tiles: [{ key: 0, hash: 'h', chunk: { offset: 0, len: 999 } }] }];
    const out = await decodeHappyPaint(await rebuild({ ...base, nodes }, new Uint8Array(10)));
    expect(out.nodes[0].id).toBe('a');
    expect(out.nodes[0].tiles![0].png.size).toBe(0);
  });

  test('a ref that is not a ref is still refused', async () => {
    const nodes = [{ id: 'a', name: 'a', visible: true, opacity: 1, blendMode: 'normal', tiles: [{ key: 0, hash: 'h', chunk: { offset: -4, len: 2 } }] }];
    await expect(decodeHappyPaint(await rebuild({ ...base, nodes }, new Uint8Array(10)))).rejects.toThrow('outside the file');
  });

  test('a valid file still opens', async () => {
    const d = await decodeHappyPaint(await encodeHappyPaint(meta(), [group('g', [leaf('a')])], null, 't'));
    expect(d.nodes[0].children?.[0].id).toBe('a');
  });
});

describe('float drawings keep exact samples (review F07)', () => {
  const header = async (b: Blob) => new DataView(await b.slice(0, 12).arrayBuffer()).getUint16(4, true);

  test('float tiles and off-canvas pixels round-trip with their format', async () => {
    const { encodeFloatTile, decodeFloatTile } = await import('./tile-float');
    const px = new Float32Array(16 * 4).map((_, i) => (i % 5) * 1.25 + 0.5001000165939331);
    const t = await encodeFloatTile(px, 4, 4, 'f32');
    const ov = await encodeFloatTile(px, 8, 2, 'f32');
    const nodes = [
      leaf('L', {
        tiles: [
          { key: 0, hash: 'a', png: t, fmt: 'f32' },
          { key: 1 << 16, hash: 'b', png: new Blob(['png-bytes'], { type: 'image/png' }) },
        ],
        overflow: { rect: { x: -8, y: 0, width: 8, height: 2 }, png: ov, fmt: 'f32' },
      }),
    ];
    const blob = await encodeHappyPaint(meta(), nodes, null, '0.0.0-test');
    expect(await header(blob)).toBe(12);
    const out = await decodeHappyPaint(blob);
    const l = out.nodes[0];
    expect(l.tiles?.map((x) => x.fmt)).toEqual(['f32', undefined]);
    expect(l.overflow?.fmt).toBe('f32');
    const back = await decodeFloatTile(l.tiles![0].png);
    expect(Array.from(back.pixels)).toEqual(Array.from(px));
  });

  test('every file is written as generation 12, float or not (the version is the layout)', async () => {
    const blob = await encodeHappyPaint(meta(), [leaf('L', { tiles: [{ key: 0, hash: 'a', png: new Blob(['p']) }] })], null, '0.0.0-test');
    expect(await header(blob)).toBe(12);
  });
});

describe('tiled impasto relief (review F14)', () => {
  const header = async (b: Blob) => new DataView(await b.slice(0, 12).arrayBuffer()).getUint16(4, true);
  test('relief tiles round-trip and never dedup against colour tiles', async () => {
    const same = new Blob(['same-bytes'], { type: 'image/png' });
    const nodes = [
      leaf('L', {
        tiles: [{ key: 0, hash: 'x', png: same }],
        heightTiles: [{ key: 0, hash: 'x', png: new Blob(['relief!!!!'], { type: 'image/png' }) }],
      }),
    ];
    const blob = await encodeHappyPaint(meta(), nodes, null, '0.0.0-test');
    expect(await header(blob)).toBe(12);
    const out = await decodeHappyPaint(blob);
    const l = out.nodes[0];
    expect(await l.heightTiles?.[0].png.text()).toBe('relief!!!!');
    expect(await l.tiles?.[0].png.text()).toBe('same-bytes');
    expect(l.heightPng).toBeUndefined();
  });
});

describe('header flags and chunk checksums', () => {
  const enc = new TextEncoder();
  const bytesOf = async (b: Blob) => new Uint8Array(await b.arrayBuffer());
  const flagsOf = (u: Uint8Array) => new DataView(u.buffer).getUint16(6, true);
  /** Position of `marker` in the file (the test tiles hold unique text). */
  const find = (u: Uint8Array, marker: string): number => {
    const m = enc.encode(marker);
    outer: for (let i = 0; i + m.length <= u.length; i++) {
      for (let j = 0; j < m.length; j++) if (u[i + j] !== m[j]) continue outer;
      return i;
    }
    throw new Error(`marker ${marker} not in file`);
  };
  const twoTiles = () => [
    leaf('L', {
      tiles: [
        { key: 0, hash: 'a', png: new Blob(['tile-one-bytes'], { type: 'image/png' }) },
        { key: 1, hash: 'b', png: new Blob(['tile-two-bytes'], { type: 'image/png' }) },
      ],
    }),
  ];
  const encode = (nodes: FileLayerData[], thumb: Blob | null = null) => encodeHappyPaint(meta(), nodes, thumb, '0.0.0-test');

  test('a new file is generation 12: checksums, a 20-byte header, no trailer', async () => {
    const u = await bytesOf(await encode(twoTiles()));
    const dv = new DataView(u.buffer);
    expect(dv.getUint16(4, true)).toBe(12);
    expect(flagsOf(u) & 0x0001).toBe(1);
    expect(dv.getUint32(8, true)).toBe(20);
    expect(20 + dv.getUint32(12, true)).toBeLessThan(u.length);
    // The last bytes are the last chunk, not an HPCK trailer.
    expect(String.fromCharCode(...u.slice(u.length - 8, u.length - 4))).not.toBe('HPCK');
  });

  test('a corrupt tile costs only that tile: it comes back empty, the rest intact', async () => {
    const u = await bytesOf(await encode(twoTiles()));
    u[find(u, 'tile-two-bytes') + 3] ^= 0xff;
    const out = await decodeHappyPaint(new Blob([u]));
    const tiles = out.nodes[0].tiles!;
    expect(await tiles[0].png.text()).toBe('tile-one-bytes');
    expect(tiles[1].png.size).toBe(0);
    expect(tiles[1].png.type).toBe('image/png');
  });

  test('a deduplicated tile that is corrupt is empty everywhere it is used', async () => {
    const same = () => new Blob(['shared-tile'], { type: 'image/png' });
    const u = await bytesOf(await encode([leaf('L', { tiles: [{ key: 0, hash: 's', png: same() }, { key: 1, hash: 's', png: same() }] })]));
    u[find(u, 'shared-tile')] ^= 0x01;
    const tiles = (await decodeHappyPaint(new Blob([u]))).nodes[0].tiles!;
    expect(tiles.map((t) => t.png.size)).toEqual([0, 0]);
  });

  test('a corrupt thumbnail reads as no thumbnail; a corrupt PSD record is dropped', async () => {
    const nodes = [leaf('a', { psd: { raw: new Blob(['psd-record-bytes']), pixelSig: 'p' } })];
    const u = await bytesOf(await encode(nodes, new Blob(['thumb-bytes'], { type: 'image/jpeg' })));
    u[find(u, 'thumb-bytes')] ^= 0x01;
    u[find(u, 'psd-record-bytes')] ^= 0x01;
    const out = await decodeHappyPaint(new Blob([u]));
    expect(out.thumbnail).toBeNull();
    expect(out.nodes[0].psd).toBeUndefined();
    expect(out.nodes[0].id).toBe('a');
  });

  test('a corrupt manifest is refused', async () => {
    const u = await bytesOf(await encode(twoTiles()));
    u[20 + 2] ^= 0x01; // inside the deflated manifest
    await expect(decodeHappyPaint(new Blob([u]))).rejects.toThrow('damaged');
  });

  test('a damaged header is refused too: headCrc covers it', async () => {
    const u = await bytesOf(await encode(twoTiles()));
    u[6] ^= 0x80; // an optional flag bit nobody set
    await expect(decodeHappyPaint(new Blob([u]))).rejects.toThrow('failed its checksum');
  });

  test('a file cut short opens with what came before the cut (spec §5)', async () => {
    const u = await bytesOf(await encode(twoTiles()));
    const cut = find(u, 'tile-two-bytes') + 4;
    const out = await decodeHappyPaint(new Blob([u.slice(0, cut)]));
    const tiles = out.nodes[0].tiles!;
    expect(await tiles[0].png.text()).toBe('tile-one-bytes');
    expect(tiles[1].png.size).toBe(0);
  });

  test('an unknown required flag is refused; an unknown optional flag is ignored', async () => {
    const u = await bytesOf(await encode(twoTiles()));
    const dv = new DataView(u.buffer);
    // headCrc covers the header, so flip the bit and re-seal it as a newer
    // writer would.
    const reseal = (flags: number) => {
      dv.setUint16(6, flags, true);
      dv.setUint32(16, headCrcOf(u), true);
      return new Blob([u]);
    };
    await expect(decodeHappyPaint(reseal(0x0001 | 0x0100))).rejects.toThrow('newer version');
    const out = await decodeHappyPaint(reseal(0x0001 | 0x0080));
    expect(await out.nodes[0].tiles![0].png.text()).toBe('tile-one-bytes');
  });

  test('a file written before checksums (flags 0, no crc, no trailer) still opens', async () => {
    const manifest = {
      doc: { id: 'd', name: 'x', width: 64, height: 48 },
      nodes: [{ id: 'a', name: 'a', visible: true, opacity: 1, blendMode: 'normal', tiles: [{ key: 0, hash: 'h', chunk: { offset: 0, len: 5 } }] }],
    };
    const z = new Uint8Array(await new Response(new Blob([enc.encode(JSON.stringify(manifest))]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const h = new DataView(new ArrayBuffer(12));
    'HPNT'.split('').forEach((c, i) => h.setUint8(i, c.charCodeAt(0)));
    h.setUint16(4, 9, true);
    h.setUint32(8, z.byteLength, true);
    const out = await decodeHappyPaint(new Blob([h.buffer, z, enc.encode('hello')]));
    expect(await out.nodes[0].tiles![0].png.text()).toBe('hello');
  });
});

describe('generation 12 rules (docs/file-format-spec.md)', () => {
  const file = () => encodeHappyPaint(meta(), [leaf('a', { tiles: [{ key: 0, hash: 'h', png: new Blob(['tile-bytes'], { type: 'image/png' }) }] })], null, '0.0.0-test');

  test('a newer generation is refused with "update", not a bare version number', async () => {
    const { manifest, chunks } = await openUp(await file());
    await expect(decodeHappyPaint(await sealV12(manifest, chunks, 13))).rejects.toThrow('made by a newer version of happypaint (file format 13). Update happypaint');
  });

  test('a feature this reader does not know is refused by name, with the version that reads it', async () => {
    const { manifest, chunks } = await openUp(await file());
    const err = await decodeHappyPaint(await sealV12({ ...manifest, requires: ['audio-tracks'], minApp: '1.3.0' }, chunks)).catch((e) => e as Error);
    expect(err.name).toBe('FileFormatError');
    expect(err.message).toContain('audio-tracks');
    expect(err.message).toContain('Update happypaint 1.3.0 or later');
  });

  test('an empty requires list opens; a malformed one is damage', async () => {
    const { manifest, chunks } = await openUp(await file());
    expect((await decodeHappyPaint(await sealV12({ ...manifest, requires: [] }, chunks))).nodes[0].id).toBe('a');
    await expect(decodeHappyPaint(await sealV12({ ...manifest, requires: 'x' }, chunks))).rejects.toThrow('feature list is unreadable');
  });

  test('compact PSD data is listed as psd-compact (v0.241.24) and comes back marked', async () => {
    const raw = new Blob(['record'], { type: 'application/octet-stream' });
    const nodes = [
      leaf('slim', { psd: { raw, compact: true, slim: true, pixelSig: 'w1:x' } }),
      leaf('full', { psd: { raw } }),
    ];
    const blob = await encodeHappyPaint(
      { ...meta(), psd: { shell: new Blob(['shell']), layersIn: 'main', compact: true } },
      nodes, null, '0.0.0-test',
    );
    const { manifest } = await openUp(blob);
    expect(manifest.requires).toEqual(['psd-compact']);
    expect(manifest.minApp).toBe('0.241.24');
    const back = await decodeHappyPaint(blob);
    expect(back.nodes[0].psd).toMatchObject({ compact: true, slim: true, pixelSig: 'w1:x' });
    expect(back.nodes[1].psd?.compact).toBeUndefined();
    expect(back.nodes[1].psd?.slim).toBeUndefined();
    expect(back.meta.psd?.compact).toBe(true);
  });

  test('the custom brush tips and grains a drawing carries come back byte for byte (R5, v0.241.26)', async () => {
    const tip = new Uint8Array(16 * 16).map((_, i) => (i * 7) & 0xff);
    const grain = new Uint8Array(8 * 8).map((_, i) => 255 - i);
    const blob = await encodeHappyPaint(
      { ...meta(), brushAssets: [{ kind: 'tip', id: 'custom:b1', data: new Blob([tip]) }, { kind: 'grain', id: 'grain-x', name: 'Rough', data: new Blob([grain]) }] },
      [leaf('a')], null, '0.0.0-test',
    );
    const { manifest } = await openUp(blob);
    expect(manifest.doc.assets.map((a: { kind: string; id: string }) => [a.kind, a.id])).toEqual([['tip', 'custom:b1'], ['grain', 'grain-x']]);
    expect(manifest.requires).toBeUndefined(); // additive: an older reader ignores them
    const back = (await decodeHappyPaint(blob)).meta.brushAssets!;
    expect(back.map((a) => [a.kind, a.id, a.name])).toEqual([['tip', 'custom:b1', undefined], ['grain', 'grain-x', 'Rough']]);
    expect(new Uint8Array(await back[0].data.arrayBuffer())).toEqual(tip);
    expect(new Uint8Array(await back[1].data.arrayBuffer())).toEqual(grain);
  });

  test('a damaged or malformed asset is dropped; the drawing still opens', async () => {
    const blob = await encodeHappyPaint(
      { ...meta(), brushAssets: [{ kind: 'tip', id: 'custom:b1', data: new Blob([new Uint8Array(16)]) }, { kind: 'grain', id: 'g', data: new Blob([new Uint8Array(16)]) }] },
      [leaf('a')], null, '0.0.0-test',
    );
    const { manifest, chunks } = await openUp(blob);
    const assets = manifest.doc.assets;
    const damaged = { ...manifest, doc: { ...manifest.doc, assets: [{ ...assets[0], chunk: { ...assets[0].chunk, crc: (assets[0].chunk.crc + 1) >>> 0 } }, assets[1], { kind: 'pattern', id: 'f', chunk: assets[1].chunk }, { kind: 'tip', id: 42, chunk: assets[1].chunk }] } };
    const back = await decodeHappyPaint(await sealV12(damaged, chunks));
    expect(back.nodes[0].id).toBe('a');
    expect(back.meta.brushAssets!.map((a) => a.id)).toEqual(['g']);
  });

  test('fonts travel as assets with their fingerprint; links and the off switch come back (R5 fonts, v0.241.27)', async () => {
    const font = new Uint8Array([0, 1, 0, 0, 9, 9, 9]);
    const sha = 'ab'.repeat(32);
    const blob = await encodeHappyPaint(
      {
        ...meta(),
        brushAssets: [{ kind: 'font', id: 'My-Font', name: 'My Font', sha256: sha, data: new Blob([font]) }],
        fontLinks: [{ family: '"Lobster"', label: 'Lobster', url: 'https://fonts.googleapis.com/css2?family=Lobster' }],
        embedFonts: false,
      },
      [leaf('a')], null, '0.0.0-test',
    );
    const { manifest } = await openUp(blob);
    expect(manifest.requires).toBeUndefined(); // additive
    const back = (await decodeHappyPaint(blob)).meta;
    expect(back.brushAssets!.map((a) => [a.kind, a.id, a.name, a.sha256])).toEqual([['font', 'My-Font', 'My Font', sha]]);
    expect(new Uint8Array(await back.brushAssets![0].data.arrayBuffer())).toEqual(font);
    expect(back.fontLinks).toEqual([{ family: '"Lobster"', label: 'Lobster', url: 'https://fonts.googleapis.com/css2?family=Lobster' }]);
    expect(back.embedFonts).toBe(false);
  });

  test('a malformed font fingerprint or link is dropped', async () => {
    const blob = await encodeHappyPaint({ ...meta(), brushAssets: [{ kind: 'font', id: 'F', data: new Blob([new Uint8Array(4)]) }] }, [leaf('a')], null, '0.0.0-test');
    const { manifest, chunks } = await openUp(blob);
    const m = { ...manifest, doc: { ...manifest.doc, assets: [{ ...manifest.doc.assets[0], sha256: 'not-hex' }], fontLinks: [{ family: 1, url: 'x' }, { family: 'A', url: 'https://fonts.googleapis.com/a' }] } };
    const back = (await decodeHappyPaint(await sealV12(m, chunks))).meta;
    expect(back.brushAssets![0].sha256).toBeUndefined();
    expect(back.fontLinks).toEqual([{ family: 'A', label: 'A', url: 'https://fonts.googleapis.com/a' }]);
  });

  test('PSD data kept in full lists nothing', async () => {
    const blob = await encodeHappyPaint(meta(), [leaf('full', { psd: { raw: new Blob(['r']) } })], null, '0.0.0-test');
    expect((await openUp(blob)).manifest.requires).toBeUndefined();
  });

  test('a writer records its pixel conventions and does not list baseline features', async () => {
    const { manifest } = await openUp(await file());
    expect(manifest.doc.pixels).toEqual({ tileSize: 256, png: 'straight', float: 'premultiplied-linear', reliefRange: 16 });
    expect(manifest.requires).toBeUndefined();
    expect(manifest.minApp).toBeUndefined();
  });

  test('a file with different conventions is refused, not misread', async () => {
    const { manifest, chunks } = await openUp(await file());
    for (const pixels of [{ tileSize: 512 }, { png: 'premultiplied' }, { float: 'straight' }, { reliefRange: 32 }]) {
      const m = { ...manifest, doc: { ...manifest.doc, pixels: { ...manifest.doc.pixels, ...pixels } } };
      await expect(decodeHappyPaint(await sealV12(m, chunks))).rejects.toThrow("layout this version of happypaint can't read");
    }
  });

  test('an unknown colour space or depth is refused instead of shown as sRGB', async () => {
    const { manifest, chunks } = await openUp(await file());
    await expect(decodeHappyPaint(await sealV12({ ...manifest, doc: { ...manifest.doc, colorSpace: 'rec2020' } }, chunks))).rejects.toThrow('colour space');
    await expect(decodeHappyPaint(await sealV12({ ...manifest, doc: { ...manifest.doc, depth: '64-bit-float' } }, chunks))).rejects.toThrow('colour depth');
    const p3 = await decodeHappyPaint(await sealV12({ ...manifest, doc: { ...manifest.doc, colorSpace: 'display-p3', depth: '16-bit-float' } }, chunks));
    expect(p3.meta.colorSpace).toBe('display-p3');
  });

  test('createdWith survives the file; a document that never had one gains none', async () => {
    const withIt = await decodeHappyPaint(await encodeHappyPaint({ ...meta(), createdWith: '0.241.22' }, [leaf('a')], null, '0.300.0'));
    expect(withIt.meta.createdWith).toBe('0.241.22');
    const { manifest } = await openUp(await encodeHappyPaint(meta(), [leaf('a')], null, 't'));
    expect('createdWith' in manifest.doc).toBe(false);
  });

  test('a header length out of range is damage', async () => {
    const u = new Uint8Array(await (await file()).arrayBuffer());
    new DataView(u.buffer).setUint32(8, 10, true);
    await expect(decodeHappyPaint(new Blob([u]))).rejects.toThrow('header is unreadable');
  });

  test('a longer header (a later field) is skipped to headerLen', async () => {
    const { manifest, chunks } = await openUp(await file());
    const z = await deflateJson(manifest);
    const u = new Uint8Array(28 + z.byteLength + chunks.byteLength);
    const dv = new DataView(u.buffer);
    'HPNT'.split('').forEach((c, i) => dv.setUint8(i, c.charCodeAt(0)));
    dv.setUint16(4, 12, true);
    dv.setUint16(6, 0x0001, true);
    dv.setUint32(8, 28, true);
    dv.setUint32(12, z.byteLength, true);
    u.set([1, 2, 3, 4, 5, 6, 7, 8], 20);
    u.set(z, 28);
    u.set(chunks, 28 + z.byteLength);
    dv.setUint32(16, headCrcOf(u), true);
    const out = await decodeHappyPaint(new Blob([u]));
    expect(await out.nodes[0].tiles![0].png.text()).toBe('tile-bytes');
  });
});

describe('generation 11 files (v0.211.4 … v0.241.21) still open', () => {
  const tiles = (len1: number, len2: number) => [{
    id: 'L', name: 'L', visible: true, opacity: 1, blendMode: 'normal',
    tiles: [
      { key: 0, hash: 'a', chunk: { offset: 0, len: len1, crc: crc32(new TextEncoder().encode('tile-one-bytes')) } },
      { key: 1, hash: 'b', chunk: { offset: len1, len: len2, crc: crc32(new TextEncoder().encode('tile-two-bytes')) } },
    ],
  }];
  const chunks = new TextEncoder().encode('tile-one-bytestile-two-bytes');
  const manifest = { app: '0.241.21', doc: { id: 'd', name: 'x', width: 64, height: 48 }, nodes: tiles(14, 14) };

  test('a whole generation-11 file opens', async () => {
    const out = await decodeHappyPaint(new Blob([await sealV11(manifest, chunks)]));
    expect(await out.nodes[0].tiles![1].png.text()).toBe('tile-two-bytes');
  });

  test('its trailer still guards the manifest', async () => {
    const u = await sealV11(manifest, chunks);
    u[12 + 2] ^= 0x01;
    await expect(decodeHappyPaint(new Blob([u]))).rejects.toThrow('damaged');
  });

  test('one cut short (trailer gone) is salvaged: before the cut opens, after it is blank', async () => {
    const u = await sealV11(manifest, chunks);
    const cut = u.length - 8 - 6; // the trailer and the end of tile two
    const out = await decodeHappyPaint(new Blob([u.slice(0, cut)]));
    const t = out.nodes[0].tiles!;
    expect(await t[0].png.text()).toBe('tile-one-bytes');
    expect(t[1].png.size).toBe(0);
  });

  test('re-saving it writes generation 12', async () => {
    const out = await decodeHappyPaint(new Blob([await sealV11(manifest, chunks)]));
    const again = await encodeHappyPaint(out.meta, out.nodes.map((n) => ({ ...n, tiles: n.tiles!.map((t) => ({ ...t, hash: t.hash! })) })), null, 't');
    expect(new DataView(await again.slice(0, 6).arrayBuffer()).getUint16(4, true)).toBe(12);
    expect(await (await decodeHappyPaint(again)).nodes[0].tiles![0].png.text()).toBe('tile-one-bytes');
  });
});

/**
 * Groups and clipping masks over a vector layer's shapes (v0.233.0+). The
 * file writer `serializeLayersForFile` listed `paths` without `vectorTree`
 * until v0.235.0 — autosave kept the groups, a saved .happypaint lost them.
 */
describe('the vector tree survives the file', () => {
  test('groups and a clipping mask come back as saved; a layer without one gains no key', async () => {
    const tree = [
      { kind: 'shape' as const, id: 'a' },
      { kind: 'group' as const, group: { id: 'g', name: 'Clip Group 1', clip: true }, children: [{ kind: 'shape' as const, id: 'b' }, { kind: 'shape' as const, id: 'c' }] },
    ];
    const sq = { closed: true, anchors: [{ x: 0, y: 0, kind: 'corner' as const }, { x: 4, y: 0, kind: 'corner' as const }, { x: 4, y: 4, kind: 'corner' as const }] };
    const paths = ['a', 'b', 'c'].map((id) => ({ id, subpaths: [sq], fill: { color: [1, 0, 0] as [number, number, number], opacity: 1 } }));
    const { nodes } = await roundTrip([leaf('v', { paths, vectorTree: tree }), leaf('w', { paths: [paths[0]] })]);
    expect(nodes[0].vectorTree).toEqual(tree);
    expect('vectorTree' in nodes[1] && nodes[1].vectorTree !== undefined).toBe(false);
  });

  test('live corner radii (v0.247.0) and stroke width profiles (v0.248.0) come back as saved', async () => {
    const spec = {
      subpaths: [{ closed: true, anchors: [{ x: 0, y: 0, kind: 'corner' as const, radius: 12.5 }, { x: 40, y: 0, kind: 'corner' as const }, { x: 40, y: 40, kind: 'corner' as const }] }],
      stroke: { kind: 'plain' as const, size: 6, color: [0, 0, 1] as [number, number, number], opacity: 1, widths: [{ t: 0, w: 0 }, { t: 0.5, w: 2.5 }, { t: 1, w: 0 }] },
    };
    const { nodes } = await roundTrip([leaf('v', { paths: [spec] })]);
    const back = nodes[0].paths![0];
    expect(back.subpaths[0].anchors[0].radius).toBe(12.5);
    expect('radius' in back.subpaths[0].anchors[1]).toBe(false);
    expect(back.stroke!.widths).toEqual(spec.stroke.widths);
  });

  test('an appearance stack (v0.250.0) comes back as saved', async () => {
    const appearance = [
      { kind: 'stroke' as const, stroke: { kind: 'plain' as const, brushId: '', size: 14, color: [0, 0, 1] as [number, number, number], opacity: 0.5 }, hidden: true },
      { kind: 'base' as const },
      { kind: 'fill' as const, fill: { color: [0, 1, 0] as [number, number, number], opacity: 0.25 } },
    ];
    const spec = {
      subpaths: [{ closed: true, anchors: [{ x: 0, y: 0, kind: 'corner' as const }, { x: 40, y: 0, kind: 'corner' as const }, { x: 40, y: 40, kind: 'corner' as const }] }],
      fill: { color: [1, 0, 0] as [number, number, number], opacity: 1 },
      appearance,
    };
    const { nodes } = await roundTrip([leaf('v', { paths: [spec, { ...spec, appearance: undefined }] })]);
    expect(nodes[0].paths![0].appearance).toEqual(appearance);
    expect('appearance' in nodes[0].paths![1] && nodes[0].paths![1].appearance !== undefined).toBe(false);
  });
});

/**
 * The full-size picture (review R4, spec §4 "Picture"): optional, written
 * beside the layers, ignored by readers that don't know it, and readable on
 * its own when the drawing itself can't be opened — which is the whole point,
 * so the "can't open" cases are tested against the same file that refuses.
 */
describe('the saved picture (R4)', () => {
  /** Bytes with a PNG signature; the format never decodes the picture. */
  const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4, 5, 6, 7, 8]);
  const png = () => new Blob([pngBytes], { type: 'image/png' });
  const tile = { key: 0, hash: 'h', png: new Blob(['tile-bytes'], { type: 'image/png' }) };
  const withPicture = () => encodeHappyPaint(meta(), [leaf('a', { tiles: [tile] })], null, '0.0.0-test', png());

  test('written as a PNG chunk with the canvas size, and read back', async () => {
    const blob = await withPicture();
    const { manifest } = await openUp(blob);
    expect(manifest.composite).toMatchObject({ type: 'image/png', width: 64, height: 48, chunk: { len: pngBytes.length } });
    expect(typeof manifest.composite.chunk.crc).toBe('number');
    expect(manifest.requires).toBeUndefined(); // additive: older readers ignore it
    const doc = await decodeHappyPaint(blob);
    expect(new Uint8Array(await doc.composite!.arrayBuffer())).toEqual(pngBytes);
    expect(doc.nodes[0].tiles?.length).toBe(1);
  });

  test('absent when none is given: the file is what it was before', async () => {
    const blob = await encodeHappyPaint(meta(), [leaf('a', { tiles: [tile] })], null, '0.0.0-test');
    expect((await openUp(blob)).manifest.composite).toBeUndefined();
    expect((await decodeHappyPaint(blob)).composite).toBeNull();
    expect(await readSavedPicture(blob)).toBeNull();
  });

  test('a damaged picture is dropped; the drawing still opens', async () => {
    const { manifest, chunks } = await openUp(await withPicture());
    const off = manifest.composite.chunk.offset;
    const bent = chunks.slice();
    bent[off + 9] ^= 0xff;
    const doc = await decodeHappyPaint(await sealV12(manifest, bent));
    expect(doc.composite).toBeNull();
    expect(doc.nodes[0].id).toBe('a');
    expect(await readSavedPicture(await sealV12(manifest, bent))).toBeNull();
  });

  test('a malformed entry is ignored, never a refusal', async () => {
    const { manifest, chunks } = await openUp(await withPicture());
    for (const bad of [{ ...manifest.composite, type: 'image/webp' }, { ...manifest.composite, width: 0 }, { ...manifest.composite, chunk: { offset: -1, len: 4 } }, 'x']) {
      const blob = await sealV12({ ...manifest, composite: bad }, chunks);
      expect((await decodeHappyPaint(blob)).composite).toBeNull();
      expect(await readSavedPicture(blob)).toBeNull();
    }
  });

  test('read on its own from a file this version refuses: newer generation, unknown feature, newer pixel layout', async () => {
    const { manifest, chunks } = await openUp(await withPicture());
    const refused = [
      await sealV12(manifest, chunks, 13),
      await sealV12({ ...manifest, requires: ['audio-tracks'], minApp: '1.3.0' }, chunks),
      await sealV12({ ...manifest, doc: { ...manifest.doc, pixels: { ...manifest.doc.pixels, tileSize: 512 } } }, chunks),
    ];
    for (const blob of refused) {
      await expect(decodeHappyPaint(blob)).rejects.toThrow('Update happypaint');
      const pic = await readSavedPicture(blob);
      expect(pic).toMatchObject({ width: 64, height: 48, name: 'Walk cycle' });
      expect(new Uint8Array(await pic!.png.arrayBuffer())).toEqual(pngBytes);
    }
  });

  test('read on its own from a file whose layer list failed its checksum', async () => {
    const u = new Uint8Array(await (await withPicture()).arrayBuffer());
    new DataView(u.buffer).setUint32(16, headCrcOf(u) ^ 1, true);
    await expect(decodeHappyPaint(new Blob([u]))).rejects.toThrow('damaged');
    expect((await readSavedPicture(new Blob([u])))?.width).toBe(64);
  });

  test('not a picture: wrong signature, past the end, older generations, other files', async () => {
    const { manifest, chunks } = await openUp(await withPicture());
    const noSig = chunks.slice();
    noSig[manifest.composite.chunk.offset] = 0;
    delete manifest.composite.chunk.crc;
    expect(await readSavedPicture(await sealV12(manifest, noSig))).toBeNull();
    expect(await readSavedPicture(await sealV12({ ...manifest, composite: { ...manifest.composite, chunk: { offset: chunks.length, len: 8 } } }, chunks))).toBeNull();
    expect(await readSavedPicture(new Blob([await sealV11(manifest, chunks)]))).toBeNull();
    expect(await readSavedPicture(new Blob(['not a drawing at all']))).toBeNull();
    expect(await readSavedPicture(new Blob([]))).toBeNull();
  });
});

describe('a file that names no depth (R10 corpus)', () => {
  const noDepth = (): HappyPaintMeta => {
    const m = meta();
    delete m.depth;
    return m;
  };
  test('opens as 8-bit when written before the depth selector (v0.47.0): those versions painted only in 8 bits', async () => {
    for (const app of ['0.4.0', '0.10.3', '0.46.9']) {
      const d = await decodeHappyPaint(await encodeHappyPaint(noDepth(), [], null, app));
      expect(d.meta.depth).toBe('8-bit');
    }
  });
  test('keeps the default when a later version wrote it, or the writer is unknown', async () => {
    for (const app of ['0.47.0', '0.241.32', 'dev', '0.0.0-test']) {
      const d = await decodeHappyPaint(await encodeHappyPaint(noDepth(), [], null, app));
      expect(d.meta.depth).toBeUndefined();
    }
  });
  test('a named depth always wins', async () => {
    const d = await decodeHappyPaint(await encodeHappyPaint({ ...noDepth(), depth: '32-bit-float' }, [], null, '0.10.3'));
    expect(d.meta.depth).toBe('32-bit-float');
  });
});

describe('Add blending model (addModel, v0.272.5)', () => {
  test('a new drawing keeps model 2 through a save', async () => {
    const blob = await encodeHappyPaint({ ...meta(), addModel: 2 }, [leaf('a')], null, '0.0.0-test');
    expect((await decodeHappyPaint(blob)).meta.addModel).toBe(2);
  });
  test('an older drawing stores nothing, so it keeps its look', async () => {
    for (const addModel of [undefined, 1]) {
      const blob = await encodeHappyPaint({ ...meta(), addModel }, [leaf('a')], null, '0.0.0-test');
      expect((await decodeHappyPaint(blob)).meta.addModel).toBeUndefined();
    }
  });
});

describe('pigment mixing model (pigmentModel, v0.257.0)', () => {
  test('a spectral drawing keeps model 2 through a save', async () => {
    const blob = await encodeHappyPaint({ ...meta(), pigmentModel: 2 }, [leaf('a')], null, '0.0.0-test');
    expect((await decodeHappyPaint(blob)).meta.pigmentModel).toBe(2);
  });
  test('a classic drawing stores nothing and opens as classic', async () => {
    for (const pigmentModel of [undefined, 1]) {
      const blob = await encodeHappyPaint({ ...meta(), pigmentModel }, [leaf('a')], null, '0.0.0-test');
      expect((await decodeHappyPaint(blob)).meta.pigmentModel).toBeUndefined();
    }
  });
});
