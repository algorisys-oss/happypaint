import { describe, expect, test } from 'bun:test';
import type { FileLayerData } from '../engine/paint-engine';
import { decodeRecording, encodeRecording } from './recording-file';
import type { Recording } from '../engine/recording/recorder';

/**
 * The `.happypaint-rec` container, round-tripped headlessly.
 *
 * A recording replays by rebuilding `docInit`'s layers and then applying the
 * command log, so **anything that changes how those layers look has to travel
 * with them**. It didn't: the container carried a hand-written subset of
 * `FileLayerData` and silently dropped masks, `metallic`, impasto relief and
 * every animation field — so replaying a session that started from a masked or
 * metallic document rendered nothing like the original (fixed v0.173.9). The
 * group branch dropped the animation fields too, which is exactly the bug
 * `animation-meta.ts` exists to prevent.
 *
 * Nothing here touches pixels or GL — encode/decode need only Blob +
 * CompressionStream.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const leaf = (id: string, extra: Partial<FileLayerData> = {}): FileLayerData => ({
  id,
  name: id,
  visible: true,
  opacity: 1,
  blendMode: 'normal',
  ...extra,
});

const rec = (layers: FileLayerData[]): Recording =>
  ({
    durationMs: 1234,
    docInit: { width: 64, height: 48, activeLayerId: layers[0]?.id ?? null, layers },
    commands: [],
    interactions: [],
  }) as unknown as Recording;

const roundTrip = async (layers: FileLayerData[]) =>
  (await decodeRecording(await encodeRecording(rec(layers)))).docInit.layers;

describe('recording container — the starting document', () => {
  test('the plain layer fields survive', async () => {
    const [n] = await roundTrip([
      leaf('a', { visible: false, opacity: 0.5, blendMode: 'multiply', clipped: true, locked: true, alphaLock: true, inheritAlpha: true }),
    ]);
    expect([n.visible, n.opacity, n.blendMode]).toEqual([false, 0.5, 'multiply']);
    expect([n.clipped, n.locked, n.alphaLock, n.inheritAlpha]).toEqual([true, true, true, true]);
  });

  test('metallic paint survives', async () => {
    const [n] = await roundTrip([leaf('a', { metallic: 0.75 })]);
    expect(n.metallic).toBe(0.75);
  });

  test('a mask travels with the layer, disabled flag included', async () => {
    const maskPng = new Blob([new Uint8Array([1, 2, 3, 4, 5])], { type: 'image/png' });
    const [n] = await roundTrip([leaf('a', { maskPng, maskEnabled: false })]);
    expect(n.maskPng).toBeTruthy();
    expect(await n.maskPng!.arrayBuffer()).toEqual(await maskPng.arrayBuffer());
    expect(n.maskEnabled).toBe(false);
  });

  test('impasto relief travels with the layer', async () => {
    const heightPng = new Blob([new Uint8Array([9, 8, 7])], { type: 'image/png' });
    const [n] = await roundTrip([leaf('a', { heightPng })]);
    expect(await n.heightPng!.arrayBuffer()).toEqual(await heightPng.arrayBuffer());
  });

  test('several blob chunks on one layer stay distinct', async () => {
    // Pixels, mask and relief are three chunks in one node — an offset error
    // here hands a layer somebody else's bytes rather than failing outright.
    const png = new Blob([new Uint8Array([1, 1, 1])], { type: 'image/png' });
    const maskPng = new Blob([new Uint8Array([2, 2])], { type: 'image/png' });
    const heightPng = new Blob([new Uint8Array([3, 3, 3, 3])], { type: 'image/png' });
    const [n] = await roundTrip([leaf('a', { png, bbox: { x: 0, y: 0, width: 1, height: 1 }, maskPng, heightPng })]);
    expect(new Uint8Array(await n.png!.arrayBuffer())).toEqual(new Uint8Array([1, 1, 1]));
    expect(new Uint8Array(await n.maskPng!.arrayBuffer())).toEqual(new Uint8Array([2, 2]));
    expect(new Uint8Array(await n.heightPng!.arrayBuffer())).toEqual(new Uint8Array([3, 3, 3, 3]));
  });

  test('a layer with no mask or relief gains no keys', async () => {
    const [n] = await roundTrip([leaf('a')]);
    expect(n.maskPng).toBeUndefined();
    expect(n.heightPng).toBeUndefined();
  });
});

describe('recording container — animation metadata', () => {
  test('a sheet keeps its hold and role', async () => {
    const nodes = await roundTrip([
      leaf('bg', { animRole: 'background' }),
      leaf('f1', { holdFrames: 3 }),
      leaf('f2', { animStart: 0 }),
    ]);
    expect(nodes.map((n) => [n.id, n.holdFrames ?? 1])).toEqual([['bg', 1], ['f1', 3], ['f2', 1]]);
    expect(nodes[0].animRole).toBe('background');
    // Column 0 is a pin, not an absent field — the classic hand-copy trap.
    expect(nodes[2].animStart).toBe(0);
  });

  test('a TRACK is a group, so groups carry the fields too', async () => {
    const nodes = await roundTrip([
      leaf('g', { animTrack: true, children: [leaf('sheet', { holdFrames: 2 })] }),
    ]);
    expect(nodes[0].animTrack).toBe(true);
    expect(nodes[0].children?.[0].holdFrames).toBe(2);
  });
});

describe('recording container — structure', () => {
  test('nesting, ids and the doc header survive', async () => {
    const decoded = await decodeRecording(
      await encodeRecording(rec([leaf('g', { children: [leaf('c1'), leaf('c2')] })])),
    );
    expect(decoded.docInit.width).toBe(64);
    expect(decoded.docInit.height).toBe(48);
    expect(decoded.docInit.activeLayerId).toBe('g');
    expect(decoded.docInit.layers[0].children?.map((c) => c.id)).toEqual(['c1', 'c2']);
    expect(decoded.durationMs).toBe(1234);
  });
});

describe('a damaged recording fails cleanly (review F10)', () => {
  test('a manifest length past the end of the file', async () => {
    const good = new Uint8Array(await (await encodeRecording(rec([leaf('a')]))).arrayBuffer());
    new DataView(good.buffer).setUint32(8, good.byteLength * 4, true);
    await expect(decodeRecording(new Blob([good]))).rejects.toThrow('past the end');
  });

  test('an unreadable step', async () => {
    const r = rec([leaf('a')]);
    (r as unknown as { commands: unknown[] }).commands = [{ op: 'endStroke', t: 'soon' }];
    await expect(decodeRecording(await encodeRecording(r))).rejects.toThrow('step is unreadable');
  });

  test('a valid recording still decodes', async () => {
    expect((await roundTrip([leaf('a')]))[0].id).toBe('a');
  });
});
