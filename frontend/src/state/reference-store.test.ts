import { afterEach, describe, expect, test } from 'bun:test';

/** createImageBitmap stand-in: resolves when told to, records close(). */
type FakeBitmap = { id: string; closed: boolean; close(): void };
const pending: { blob: Blob; resolve: (b: FakeBitmap) => void }[] = [];
const g = globalThis as unknown as { createImageBitmap?: unknown };
const original = g.createImageBitmap;
g.createImageBitmap = (blob: Blob) =>
  new Promise<FakeBitmap>((resolve) => pending.push({ blob, resolve }));
// A class instance, like a real ImageBitmap: the store doesn't proxy it.
class Bm implements FakeBitmap {
  closed = false;
  constructor(public id: string) {}
  close() {
    this.closed = true;
  }
}
const bitmap = (id: string): FakeBitmap => new Bm(id);

const { loadReference, referenceForSave, referenceState, clearReference } = await import('./reference-store');

const saved = (tag: string) => ({
  png: new Blob([tag]), panX: 0, panY: 0, zoom: 1, pos: { x: 0, y: 0 }, size: { w: 200, h: 200 },
});

afterEach(() => {
  pending.length = 0;
  clearReference();
});

describe('reference loads race safely (review F16)', () => {
  test("a slow decode of A doesn't land on B, and is closed", async () => {
    const a = saved('A');
    const loadingA = loadReference(a);
    await loadReference(null); // opened B, which has no reference
    const bmA = bitmap('A');
    pending[0].resolve(bmA);
    await loadingA;
    expect(referenceState.image).toBeNull();
    expect(referenceForSave()).toBeNull();
    expect(bmA.closed).toBe(true);
  });

  test('a save during the decode already records the new document’s reference', () => {
    const b = saved('B');
    void loadReference(b);
    expect(referenceForSave()?.png).toBe(b.png);
  });

  test('replacing the image closes the old bitmap', async () => {
    const one = loadReference(saved('1'));
    const bm1 = bitmap('1');
    pending[0].resolve(bm1);
    await one;
    expect((referenceState.image as unknown as FakeBitmap).id).toBe('1');
    const two = loadReference(saved('2'));
    const bm2 = bitmap('2');
    pending[1].resolve(bm2);
    await two;
    expect(bm1.closed).toBe(true);
    expect((referenceState.image as unknown as FakeBitmap).id).toBe('2');
  });
});

process.on('exit', () => {
  g.createImageBitmap = original;
});
