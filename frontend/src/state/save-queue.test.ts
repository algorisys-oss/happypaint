import { describe, expect, test } from 'bun:test';
import { createSaveQueue } from './save-queue';

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
/** A save that only finishes when the test says so. */
const deferred = () => {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe('save queue', () => {
  test('runs the save', async () => {
    let runs = 0;
    const q = createSaveQueue({ save: async () => void runs++, rearm: () => {} });
    await q.request();
    expect(runs).toBe(1);
  });

  test('never runs two saves at once', async () => {
    let runs = 0;
    const d = deferred();
    const q = createSaveQueue({
      save: () => {
        runs++;
        return d.promise;
      },
      rearm: () => {},
    });
    void q.request();
    await tick();
    void q.request();
    void q.request();
    await tick();
    expect(runs).toBe(1);
    d.resolve();
    await tick();
    expect(runs).toBe(1);
  });

  test('a request that lands mid-save re-arms instead of being dropped', async () => {
    // The bug: edits made *during* a save were silently never written.
    let rearmed = 0;
    const d = deferred();
    const q = createSaveQueue({ save: () => d.promise, rearm: () => void rearmed++ });
    void q.request();
    await tick();
    void q.request();
    expect(rearmed).toBe(0); // not until the running save settles
    d.resolve();
    await tick();
    expect(rearmed).toBe(1);
  });

  test('re-arms only once, however many requests land mid-save', async () => {
    let rearmed = 0;
    const d = deferred();
    const q = createSaveQueue({ save: () => d.promise, rearm: () => void rearmed++ });
    void q.request();
    await tick();
    void q.request();
    void q.request();
    void q.request();
    d.resolve();
    await tick();
    expect(rearmed).toBe(1);
  });

  test('settled() waits for the running save — the teardown contract', async () => {
    // Teardown must not dispose the engine while a save is still reading its
    // textures: a read from a deleted framebuffer comes back transparent, and
    // that transparent read is what replaced the artwork.
    const order: string[] = [];
    const d = deferred();
    const q = createSaveQueue({
      save: async () => {
        order.push('save:start');
        await d.promise;
        order.push('save:end');
      },
      rearm: () => {},
    });
    void q.request();
    await tick();
    const teardown = q.settled().then(() => order.push('dispose'));
    d.resolve();
    await teardown;
    expect(order).toEqual(['save:start', 'save:end', 'dispose']);
  });

  test('settled() resolves immediately when nothing is running', async () => {
    const q = createSaveQueue({ save: async () => {}, rearm: () => {} });
    let done = false;
    await q.settled().then(() => (done = true));
    expect(done).toBe(true);
  });

  test('busy reflects the run, and clears afterwards', async () => {
    const d = deferred();
    const q = createSaveQueue({ save: () => d.promise, rearm: () => {} });
    expect(q.busy).toBe(false);
    const p = q.request();
    expect(q.busy).toBe(true);
    d.resolve();
    await p;
    expect(q.busy).toBe(false);
  });

  test('takePending reports and clears the mid-save request', async () => {
    const d = deferred();
    const q = createSaveQueue({ save: () => d.promise, rearm: () => {} });
    void q.request();
    await tick();
    void q.request();
    expect(q.takePending()).toBe(true);
    expect(q.takePending()).toBe(false);
    d.resolve();
    await tick();
  });

  test('a failing save still clears the queue, so the next one can run', async () => {
    let runs = 0;
    const q = createSaveQueue({
      save: async () => {
        runs++;
        if (runs === 1) throw new Error('quota');
      },
      rearm: () => {},
    });
    await q.request().catch(() => {});
    expect(q.busy).toBe(false);
    await q.request();
    expect(runs).toBe(2);
  });
});

describe('save queue — settled() never rejects', () => {
  test('a failing save still lets the waiter proceed', async () => {
    const q = createSaveQueue({
      save: async () => {
        throw new Error('quota');
      },
      rearm: () => {},
    });
    void q.request().catch(() => {});
    let freed = false;
    await q.settled().then(() => (freed = true));
    expect(freed).toBe(true);
  });
});
