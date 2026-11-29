import { createMemo, createRoot } from 'solid-js';
import { createStore } from 'solid-js/store';
import {
  formatKey,
  KEY_PLACEHOLDER,
  isEmailValid,
  isKeyComplete,
  licenceStatus,
  needsRecheck,
  type LicenceRecord,
  type LicenceStatus,
} from '../licence/licence';
import { defaultLicenceApi, type LicenceApi } from '../licence/licence-api';
import { isOnline } from '../utils/online-status';

/**
 * Licence state — what this device knows about its HappyPaint licence, kept
 * in localStorage (survives desktop upgrades: the webview cleanup clears
 * only CacheStorage). Activation needs the internet; after that the licence
 * works offline and is re-checked once a day whenever the app is online
 * (`licence/licence.ts` holds the grace rule).
 *
 * Nothing is gated on it yet. Premium features will read `isPremium()`.
 * The device id is this install's seat on the licence server
 * (`licence/licence-api.ts`).
 */

const RECORD_KEY = 'happypaint-licence';
const DEVICE_KEY = 'happypaint-device-id';
/** How often the clock ticks for the countdown and the background re-check. */
const TICK_MS = 60 * 60 * 1000;

interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Injected dependencies; tests replace them (configureLicence). */
const deps: {
  api: LicenceApi;
  storage: KeyValueStorage | null;
  now: () => number;
  online: () => boolean;
} = {
  api: defaultLicenceApi(),
  storage: (() => {
    try {
      return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
      return null; // storage blocked (private mode, sandbox): licence lasts the session
    }
  })(),
  now: () => Date.now(),
  online: isOnline,
};

const [state, setState] = createStore({
  record: null as LicenceRecord | null,
  /** A request is in flight. */
  busy: false,
  /** Message from the last activation attempt, shown under the form. */
  error: null as string | null,
  /** Clock for the status, refreshed on every tick and change. */
  now: deps.now(),
});

export const licenceState = state;

const memos = createRoot(() => ({
  status: createMemo<LicenceStatus>(() => licenceStatus(state.record, state.now)),
}));

/** Reactive licence status for the UI. */
export const currentLicenceStatus = (): LicenceStatus => memos.status();
/** Reactive: may premium features run? The single gate they should read. */
export const isPremium = (): boolean => memos.status().kind === 'active';

function load(): LicenceRecord | null {
  try {
    const raw = deps.storage?.getItem(RECORD_KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as Partial<LicenceRecord>;
    if (typeof r.email !== 'string' || typeof r.key !== 'string' || typeof r.validatedAt !== 'number') return null;
    return {
      email: r.email,
      key: r.key,
      activatedAt: typeof r.activatedAt === 'number' ? r.activatedAt : r.validatedAt,
      validatedAt: r.validatedAt,
      checkedAt: typeof r.checkedAt === 'number' ? r.checkedAt : r.validatedAt,
      revoked: r.revoked === true ? true : undefined,
      message: typeof r.message === 'string' ? r.message : undefined,
    };
  } catch {
    return null; // corrupt entry: treat as no licence rather than crash
  }
}

function save(rec: LicenceRecord | null): void {
  setState({ record: rec, now: deps.now() });
  try {
    if (rec) deps.storage?.setItem(RECORD_KEY, JSON.stringify(rec));
    else deps.storage?.removeItem(RECORD_KEY);
  } catch {
    /* quota or blocked storage: keep the in-memory state */
  }
}

/** A random id for this install, so the server can count devices per key. */
export function deviceId(): string {
  try {
    const have = deps.storage?.getItem(DEVICE_KEY);
    if (have) return have;
    const id = crypto.randomUUID();
    deps.storage?.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return 'unknown-device';
  }
}

/** Validate the form, then ask the server. Resolves true when activated. */
export async function activateLicence(emailIn: string, keyIn: string): Promise<boolean> {
  const email = emailIn.trim();
  const key = formatKey(keyIn);
  if (!isEmailValid(email)) {
    setState('error', 'Enter the email address you used to buy HappyPaint.');
    return false;
  }
  if (!isKeyComplete(key)) {
    setState('error', `Enter the full licence key, like ${KEY_PLACEHOLDER}.`);
    return false;
  }
  if (!deps.online()) {
    setState('error', 'You are offline. Connect to the internet to activate.');
    return false;
  }
  if (state.busy) return false;
  setState({ busy: true, error: null });
  try {
    const res = await deps.api.activate({ email, key, deviceId: deviceId() });
    if (res.kind !== 'ok') {
      setState('error', res.message);
      return false;
    }
    const now = deps.now();
    save({ email, key, activatedAt: now, validatedAt: now, checkedAt: now });
    return true;
  } finally {
    setState('busy', false);
  }
}

/**
 * Re-check the stored licence with the server. Only while online, and only
 * when due unless `force`. A "no" revokes; no answer changes nothing but the
 * time of the attempt (the offline grace keeps counting from the last yes).
 */
export async function recheckLicence(force = false): Promise<void> {
  const rec = state.record;
  if (!rec || state.busy || !deps.online()) return;
  if (!force && !needsRecheck(rec, deps.now())) return;
  setState('busy', true);
  try {
    const res = await deps.api.validate({ email: rec.email, key: rec.key, deviceId: deviceId() });
    // The record may have been removed or replaced while we waited.
    if (state.record?.key !== rec.key) return;
    const now = deps.now();
    if (res.kind === 'ok') save({ ...rec, validatedAt: now, checkedAt: now, revoked: undefined, message: undefined });
    else if (res.kind === 'rejected') save({ ...rec, checkedAt: now, revoked: true, message: res.message });
    else save({ ...rec, checkedAt: now });
  } finally {
    setState('busy', false);
  }
}

/**
 * Remove the licence from this device and free its seat on the server, so the
 * key can be activated on another device. The local licence goes either way;
 * when the server could not be reached, the result says so, because the seat
 * then stays in use until someone frees it.
 */
export async function removeLicence(): Promise<'released' | 'kept-seat'> {
  const rec = state.record;
  let released = false;
  if (rec && deps.online()) {
    setState('busy', true);
    try {
      const res = await deps.api.deactivate({ email: rec.email, key: rec.key, deviceId: deviceId() });
      // "Not activated" (already freed elsewhere) also means the seat is free.
      released = res.kind === 'ok' || res.kind === 'rejected';
    } finally {
      setState('busy', false);
    }
  }
  save(null);
  setState('error', null);
  return released || !rec ? 'released' : 'kept-seat';
}

export function clearLicenceError(): void {
  setState('error', null);
}

let started = false;
/**
 * Load the stored licence and start the background re-check: now, whenever
 * the device comes back online, and hourly. Safe to call more than once.
 */
export function initLicence(): void {
  if (started) return;
  started = true;
  setState({ record: load(), now: deps.now() });
  void recheckLicence();
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('online', () => void recheckLicence());
    setInterval(() => {
      setState('now', deps.now());
      void recheckLicence();
    }, TICK_MS);
  }
}

/** Test seam: swap dependencies, and reload the record from the new storage. */
export function configureLicence(over: Partial<typeof deps>): void {
  Object.assign(deps, over);
  setState({ record: load(), busy: false, error: null, now: deps.now() });
}
