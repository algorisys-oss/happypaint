import { describe, expect, test } from 'bun:test';
import { createPngPool, type PoolWorker } from './png-pool';

class FakeWorker implements PoolWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  onmessageerror: ((e: MessageEvent) => void) | null = null;
  sent: { id: number }[] = [];
  terminated = false;
  postMessage(msg: unknown): void {
    this.sent.push(msg as { id: number });
  }
  terminate(): void {
    this.terminated = true;
  }
  reply(id: number, data: object) {
    this.onmessage?.({ data: { id, ...data } } as MessageEvent);
  }
}

const px = () => new Uint8ClampedArray(4);
const fallbackBlob = new Blob(['fallback']);

describe('png-pool (review F17)', () => {
  test('a worker reply resolves its job', async () => {
    const w = new FakeWorker();
    const pool = createPngPool(() => [w], async () => fallbackBlob);
    const p = pool.encode(px(), 1, 1);
    const blob = new Blob(['ok']);
    w.reply(w.sent[0].id, { blob });
    expect(await p).toBe(blob);
  });

  test('a worker error rejects its pending jobs instead of hanging', async () => {
    const w = new FakeWorker();
    const pool = createPngPool(() => [w], async () => fallbackBlob);
    const p = pool.encode(px(), 1, 1);
    w.onerror?.(new Event('error') as ErrorEvent);
    await expect(p).rejects.toThrow('PNG worker failed');
    expect(w.terminated).toBe(true);
  });

  test('an unreadable message fails the jobs too', async () => {
    const w = new FakeWorker();
    const pool = createPngPool(() => [w], async () => fallbackBlob);
    const p = pool.encode(px(), 1, 1);
    w.onmessageerror?.({} as MessageEvent);
    await expect(p).rejects.toThrow();
  });

  test('after a failure, encodes run on the page', async () => {
    const w = new FakeWorker();
    const pool = createPngPool(() => [w], async () => fallbackBlob);
    const p = pool.encode(px(), 1, 1);
    w.onerror?.(new Event('error') as ErrorEvent);
    await p.catch(() => {});
    expect(await pool.encode(px(), 1, 1)).toBe(fallbackBlob);
    expect(w.sent.length).toBe(1);
  });

  test('no workers available: encodes run on the page', async () => {
    const pool = createPngPool(() => null, async () => fallbackBlob);
    expect(await pool.encode(px(), 1, 1)).toBe(fallbackBlob);
  });
});
