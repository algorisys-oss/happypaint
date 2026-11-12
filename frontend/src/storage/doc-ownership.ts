/**
 * doc-ownership — one browser tab edits a drawing at a time (review F11).
 *
 * The editor holds a Web Lock named after the drawing for as long as it has the
 * drawing open. A second tab (or window) that opens the same drawing finds the
 * lock taken and shows a choice instead of a second editor. "Edit here instead"
 * asks the owner, over a BroadcastChannel, to save and let go; the owner
 * answers `ack` at once, then `released` (the lock is free) or `refused` (its
 * save failed, so it keeps the drawing). An owner that never answers — a frozen
 * background tab — can be taken over (`steal`); the revision check in
 * `putDocument` (doc-revision.ts) is what keeps both tabs' strokes then.
 *
 * Without Web Locks every acquire succeeds and the revision check is the only
 * guard. Locks are released when the tab closes, so a crashed tab never leaves
 * a drawing stuck.
 */

/** The slice of `LockManager` used here. */
export interface LocksLike {
  request(
    name: string,
    options: { ifAvailable?: boolean; steal?: boolean; signal?: AbortSignal },
    callback: (lock: unknown) => unknown,
  ): Promise<unknown>;
}

export interface ChannelLike {
  postMessage(msg: unknown): void;
  addEventListener(type: 'message', fn: (e: { data: unknown }) => void): void;
}

export type HandoverResult = 'handed' | 'refused' | 'timeout';

type Msg = { type: 'release' | 'ack' | 'refused'; id: string; nonce: string };

export interface OwnershipDeps {
  locks: LocksLike | null;
  channel: ChannelLike | null;
  newNonce: () => string;
  /** How long to wait for an owner's first answer (ms). */
  ackTimeoutMs?: number;
  /** How long an owner that answered may take to save and let go (ms). */
  saveTimeoutMs?: number;
}

export interface DocOwnership {
  /** Take the drawing if no other tab has it. True when this tab now owns it. */
  acquire(id: string): Promise<boolean>;
  /** Let go (after the drawing has been saved and closed). */
  release(id: string): void;
  isHeld(id: string): boolean;
  /** Ask the owning tab to save and let go, and take the drawing when it does. */
  requestHandover(id: string): Promise<HandoverResult>;
  /** Take the drawing from a tab that did not answer. */
  takeOver(id: string): Promise<boolean>;
  /** Owner side: save and close `id`; resolve true once it may be let go. */
  onReleaseAsked(fn: ((id: string) => Promise<boolean>) | null): void;
  /** Owner side: another tab took `id` without asking (a take-over). */
  onLost(fn: ((id: string) => void) | null): void;
}

const lockName = (id: string) => `happypaint-doc:${id}`;

export function createDocOwnership(deps: OwnershipDeps): DocOwnership {
  const { locks, channel } = deps;
  const ackTimeoutMs = deps.ackTimeoutMs ?? 3000;
  const saveTimeoutMs = deps.saveTimeoutMs ?? 60000;
  /** id → the function that ends this tab's hold on the lock. */
  const held = new Map<string, () => void>();
  /** Handover answers awaited by this tab, by nonce. */
  const waiting = new Map<string, (type: 'ack' | 'refused') => void>();
  let releaseAsked: ((id: string) => Promise<boolean>) | null = null;
  let lost: ((id: string) => void) | null = null;

  const post = (msg: Msg) => channel?.postMessage(msg);

  /** Resolves true once held, false if not granted (busy, or aborted first). */
  function hold(id: string, options: { ifAvailable?: boolean; steal?: boolean; signal?: AbortSignal }): Promise<boolean> {
    if (held.has(id)) return Promise.resolve(true);
    if (!locks) {
      held.set(id, () => {});
      return Promise.resolve(true);
    }
    return new Promise<boolean>((resolve) => {
      let end: (() => void) | null = null;
      locks
        .request(lockName(id), options, (lock) => {
          if (!lock) {
            resolve(false);
            return undefined;
          }
          return new Promise<void>((done) => {
            end = done;
            held.set(id, done);
            resolve(true);
          });
        })
        .catch(() => {
          // Either aborted before it was granted (resolve false), or taken
          // from this tab while held (a steal): tell the owner it is gone.
          if (end && held.get(id) === end) {
            held.delete(id);
            lost?.(id);
          }
          resolve(false);
        });
    });
  }

  channel?.addEventListener('message', (e) => {
    const msg = e.data as Msg | null;
    if (!msg || typeof msg !== 'object' || typeof msg.id !== 'string') return;
    if (msg.type === 'release') {
      if (!held.has(msg.id)) return; // not ours to answer
      post({ type: 'ack', id: msg.id, nonce: msg.nonce });
      const ask = releaseAsked;
      void (async () => {
        let ok = false;
        try {
          ok = ask ? await ask(msg.id) : true;
        } catch {
          ok = false;
        }
        // Letting go IS the answer the asker waits on.
        if (ok) release(msg.id);
        else post({ type: 'refused', id: msg.id, nonce: msg.nonce });
      })();
    } else if (msg.type === 'ack' || msg.type === 'refused') {
      waiting.get(msg.nonce)?.(msg.type);
    }
  });

  function release(id: string): void {
    const end = held.get(id);
    held.delete(id);
    end?.();
  }

  async function requestHandover(id: string): Promise<HandoverResult> {
    if (held.has(id)) return 'handed';
    if (!locks) return 'handed';
    if (!channel) return 'timeout';
    const nonce = deps.newNonce();
    const abort = new AbortController();
    let outcome: HandoverResult | null = null;
    const settle = (r: HandoverResult) => {
      if (outcome) return;
      outcome = r;
      if (r !== 'handed') abort.abort();
    };
    let timer = setTimeout(() => settle('timeout'), ackTimeoutMs);
    waiting.set(nonce, (type) => {
      if (type === 'refused') return settle('refused');
      // It answered: give its save time to finish.
      clearTimeout(timer);
      timer = setTimeout(() => settle('timeout'), saveTimeoutMs);
    });
    const got = hold(id, { signal: abort.signal });
    post({ type: 'release', id, nonce });
    const ok = await got;
    clearTimeout(timer);
    waiting.delete(nonce);
    if (ok) {
      outcome = 'handed';
      return 'handed';
    }
    return outcome ?? 'timeout';
  }

  return {
    acquire: (id) => hold(id, { ifAvailable: true }),
    release,
    isHeld: (id) => held.has(id),
    requestHandover,
    takeOver: (id) => hold(id, { steal: true }),
    onReleaseAsked: (fn) => {
      releaseAsked = fn;
    },
    onLost: (fn) => {
      lost = fn;
    },
  };
}

let shared: DocOwnership | null = null;

/** This tab's ownership, on the browser's Web Locks and BroadcastChannel. */
export function docOwnership(): DocOwnership {
  if (!shared) {
    const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: LocksLike }) : null;
    shared = createDocOwnership({
      locks: nav?.locks ?? null,
      channel: typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('happypaint-doc-ownership') : null,
      newNonce: () => crypto.randomUUID(),
    });
  }
  return shared;
}
