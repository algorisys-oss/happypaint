import { describe, expect, test } from 'bun:test';
import { createDocOwnership, type ChannelLike, type LocksLike } from './doc-ownership';

/** A browser's lock manager, shared by the "tabs" of one test. */
function fakeLocks(): LocksLike {
  type Holder = { reject: (e: unknown) => void };
  type Waiter = { grant: () => void; signal?: AbortSignal };
  const holders = new Map<string, Holder>();
  const queues = new Map<string, Waiter[]>();
  const next = (name: string) => {
    holders.delete(name);
    const w = queues.get(name)?.shift();
    w?.grant();
  };
  return {
    request(name, options, callback) {
      return new Promise((resolve, reject) => {
        const grant = () => {
          const mine: Holder = { reject };
          holders.set(name, mine);
          Promise.resolve(callback({ name })).then(
            (v) => {
              if (holders.get(name) === mine) next(name);
              resolve(v);
            },
            (e) => {
              if (holders.get(name) === mine) next(name);
              reject(e);
            },
          );
        };
        if (options.steal) {
          holders.get(name)?.reject(new DOMException('stolen', 'AbortError'));
          holders.delete(name);
          return grant();
        }
        if (!holders.has(name) && !(queues.get(name)?.length)) return grant();
        if (options.ifAvailable) {
          Promise.resolve(callback(null)).then(resolve, reject);
          return;
        }
        const w: Waiter = { grant, signal: options.signal };
        const q = queues.get(name) ?? [];
        q.push(w);
        queues.set(name, q);
        options.signal?.addEventListener('abort', () => {
          const i = q.indexOf(w);
          if (i >= 0) q.splice(i, 1);
          reject(new DOMException('aborted', 'AbortError'));
        });
      });
    },
  };
}

/** BroadcastChannel endpoints on one bus: a message reaches every OTHER one. */
function fakeBus() {
  const ends: { fns: ((e: { data: unknown }) => void)[] }[] = [];
  return (): ChannelLike => {
    const me = { fns: [] as ((e: { data: unknown }) => void)[] };
    ends.push(me);
    return {
      postMessage: (data) => {
        for (const o of ends) if (o !== me) for (const fn of o.fns) setTimeout(() => fn({ data }), 0);
      },
      addEventListener: (_t, fn) => void me.fns.push(fn),
    };
  };
}

let n = 0;
function tabs(count: number, opts: { ackTimeoutMs?: number; saveTimeoutMs?: number } = {}) {
  const locks = fakeLocks();
  const bus = fakeBus();
  return Array.from({ length: count }, () =>
    createDocOwnership({ locks, channel: bus(), newNonce: () => `n${++n}`, ...opts }),
  );
}

describe('one tab edits a drawing at a time (review F11)', () => {
  test('the first tab gets the drawing; a second tab finds it taken', async () => {
    const [a, b] = tabs(2);
    expect(await a.acquire('d1')).toBe(true);
    expect(await b.acquire('d1')).toBe(false);
    expect(await b.acquire('d2')).toBe(true);
  });

  test('a released drawing can be opened by the other tab', async () => {
    const [a, b] = tabs(2);
    await a.acquire('d1');
    a.release('d1');
    await Promise.resolve();
    expect(await b.acquire('d1')).toBe(true);
    expect(a.isHeld('d1')).toBe(false);
  });

  test('asking for it: the owner saves and lets go, and the asker has it', async () => {
    const [a, b] = tabs(2);
    await a.acquire('d1');
    const asked: string[] = [];
    a.onReleaseAsked(async (id) => {
      asked.push(id);
      return true;
    });
    expect(await b.requestHandover('d1')).toBe('handed');
    expect(asked).toEqual(['d1']);
    expect(b.isHeld('d1')).toBe(true);
    expect(a.isHeld('d1')).toBe(false);
  });

  test('an owner whose save fails keeps the drawing', async () => {
    const [a, b] = tabs(2);
    await a.acquire('d1');
    a.onReleaseAsked(async () => false);
    expect(await b.requestHandover('d1')).toBe('refused');
    expect(a.isHeld('d1')).toBe(true);
    expect(b.isHeld('d1')).toBe(false);
    // The asker's wait for the lock was withdrawn: a later release is not taken.
    a.release('d1');
    await new Promise((r) => setTimeout(r, 5));
    expect(b.isHeld('d1')).toBe(false);
  });

  test('a slow save is waited for once the owner has answered', async () => {
    const [a, b] = tabs(2, { ackTimeoutMs: 20 });
    await a.acquire('d1');
    a.onReleaseAsked(() => new Promise((r) => setTimeout(() => r(true), 60)));
    expect(await b.requestHandover('d1')).toBe('handed');
  });

  test('an owner that never answers times out, and can be taken over', async () => {
    const locks = fakeLocks();
    const bus = fakeBus();
    // The owner tab is frozen: it holds the lock but hears nothing.
    const frozen = createDocOwnership({ locks, channel: null, newNonce: () => 'x' });
    const b = createDocOwnership({ locks, channel: bus(), newNonce: () => 'y', ackTimeoutMs: 20 });
    const lost: string[] = [];
    frozen.onLost((id) => lost.push(id));
    await frozen.acquire('d1');
    expect(await b.requestHandover('d1')).toBe('timeout');
    expect(b.isHeld('d1')).toBe(false);
    expect(await b.takeOver('d1')).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(lost).toEqual(['d1']);
    expect(frozen.isHeld('d1')).toBe(false);
  });

  test('only the tab that holds the drawing answers', async () => {
    const [a, b, c] = tabs(3);
    const asked: string[] = [];
    b.onReleaseAsked(async (id) => (asked.push(`b:${id}`), true));
    c.onReleaseAsked(async (id) => (asked.push(`c:${id}`), true));
    await c.acquire('d1');
    expect(await a.requestHandover('d1')).toBe('handed');
    expect(asked).toEqual(['c:d1']);
  });

  test('releasing does not report the drawing as lost', async () => {
    const [a] = tabs(1);
    const lost: string[] = [];
    a.onLost((id) => lost.push(id));
    await a.acquire('d1');
    a.release('d1');
    await new Promise((r) => setTimeout(r, 0));
    expect(lost).toEqual([]);
  });

  test('without Web Locks every tab may open it (the revision check guards saves)', async () => {
    const a = createDocOwnership({ locks: null, channel: null, newNonce: () => 'z' });
    const b = createDocOwnership({ locks: null, channel: null, newNonce: () => 'w' });
    expect(await a.acquire('d1')).toBe(true);
    expect(await b.acquire('d1')).toBe(true);
  });
});
