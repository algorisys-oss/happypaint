import { describe, expect, test } from 'bun:test';
import { createWriteBarrier } from './write-barrier';

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const deferred = () => {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe('write barrier', () => {
  test('drain resolves immediately when nothing is in flight', async () => {
    const b = createWriteBarrier();
    let done = false;
    await b.drain('a').then(() => (done = true));
    expect(done).toBe(true);
  });

  test('a read waits for the write it would otherwise overtake', async () => {
    const order: string[] = [];
    const b = createWriteBarrier();
    const w = deferred();
    void b.track(
      'a',
      w.promise.then(() => order.push('write')),
    );
    const read = b.drain('a').then(() => order.push('read'));
    await tick();
    expect(order).toEqual([]); // the read is still parked
    w.resolve();
    await read;
    expect(order).toEqual(['write', 'read']);
  });

  test('drain waits for the LAST write, not the first', async () => {
    const order: string[] = [];
    const b = createWriteBarrier();
    const w1 = deferred();
    const w2 = deferred();
    void b.track('a', w1.promise.then(() => order.push('w1')));
    void b.track('a', w2.promise.then(() => order.push('w2')));
    const read = b.drain('a').then(() => order.push('read'));
    w1.resolve();
    await tick();
    expect(order).toEqual(['w1']);
    w2.resolve();
    await read;
    expect(order).toEqual(['w1', 'w2', 'read']);
  });

  test('writes to other documents do not block the read', async () => {
    const b = createWriteBarrier();
    const w = deferred();
    void b.track('a', w.promise);
    let done = false;
    await b.drain('b').then(() => (done = true));
    expect(done).toBe(true);
    w.resolve();
  });

  test('a failed write releases the barrier instead of parking readers forever', async () => {
    const b = createWriteBarrier();
    const w = deferred();
    const tracked = b.track('a', w.promise);
    void tracked.catch(() => {});
    w.reject(new Error('quota'));
    let done = false;
    await b.drain('a').then(() => (done = true));
    expect(done).toBe(true);
  });

  test('the slot clears once the write settles', async () => {
    const b = createWriteBarrier();
    const w = deferred();
    const tracked = b.track('a', w.promise);
    expect(b.pending('a')).toBe(true);
    w.resolve();
    await tracked;
    await tick();
    expect(b.pending('a')).toBe(false);
  });

  test('track hands back the original promise, rejection and all', async () => {
    const b = createWriteBarrier();
    const boom = new Error('quota');
    await expect(b.track('a', Promise.reject(boom))).rejects.toThrow('quota');
  });
});
