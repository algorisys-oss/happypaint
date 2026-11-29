import { beforeEach, describe, expect, test } from 'bun:test';
import type { LicenceApi, LicenceCheck } from '../licence/licence-api';
import { GRACE_DAYS, RECHECK_MS } from '../licence/licence';
import {
  activateLicence,
  configureLicence,
  currentLicenceStatus,
  isPremium,
  licenceState,
  recheckLicence,
  removeLicence,
} from './licence-store';

const DAY = 24 * 60 * 60 * 1000;
const KEY = 'HP-AB12-CD34-EF56-GH78';

function memStorage() {
  const m = new Map<string, string>();
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

let clock = 0;
let online = true;
let reply: LicenceCheck = { kind: 'ok' };
let deactivateReply: LicenceCheck = { kind: 'ok' };
let calls: string[] = [];
const api: LicenceApi = {
  activate: async (r) => (calls.push(`activate ${r.email} ${r.key}`), reply),
  validate: async (r) => (calls.push(`validate ${r.key}`), reply),
  deactivate: async (r) => (calls.push(`deactivate ${r.key}`), deactivateReply),
};
let storage = memStorage();

beforeEach(() => {
  clock = 1_000_000;
  online = true;
  reply = { kind: 'ok' };
  deactivateReply = { kind: 'ok' };
  calls = [];
  storage = memStorage();
  configureLicence({ api, storage, now: () => clock, online: () => online });
});

describe('activation', () => {
  test('a good key activates, persists and turns premium on', async () => {
    expect(isPremium()).toBe(false);
    expect(await activateLicence(' me@example.com ', 'hp ab12 cd34 ef56 gh78 jk90')).toBe(true);
    expect(calls).toEqual([`activate me@example.com ${KEY}`]);
    expect(isPremium()).toBe(true);
    expect(currentLicenceStatus()).toEqual({ kind: 'active', daysLeft: GRACE_DAYS });
    expect(JSON.parse(storage.m.get('happypaint-licence')!).key).toBe(KEY);
    // A new session reads it back.
    configureLicence({ storage });
    expect(licenceState.record?.email).toBe('me@example.com');
    expect(isPremium()).toBe(true);
  });

  test('form errors are caught before any request', async () => {
    expect(await activateLicence('nope', KEY)).toBe(false);
    expect(licenceState.error).toContain('email');
    expect(await activateLicence('me@example.com', 'HP-AB12')).toBe(false);
    expect(licenceState.error).toContain('full licence key');
    expect(calls).toEqual([]);
  });

  test('offline: says so and sends nothing', async () => {
    online = false;
    expect(await activateLicence('me@example.com', KEY)).toBe(false);
    expect(licenceState.error).toContain('offline');
    expect(calls).toEqual([]);
  });

  test('a rejection or an unreachable server leaves no licence, with the message', async () => {
    reply = { kind: 'rejected', message: 'No purchase found.' };
    expect(await activateLicence('me@example.com', KEY)).toBe(false);
    expect(licenceState.error).toBe('No purchase found.');
    reply = { kind: 'unreachable', message: 'Could not reach.' };
    expect(await activateLicence('me@example.com', KEY)).toBe(false);
    expect(licenceState.error).toBe('Could not reach.');
    expect(licenceState.record).toBeNull();
    expect(storage.m.has('happypaint-licence')).toBe(false);
    expect(licenceState.busy).toBe(false);
  });

  test('every request sends the same device id', async () => {
    const ids: string[] = [];
    configureLicence({ api: { activate: async (r) => (ids.push(r.deviceId), reply), validate: async (r) => (ids.push(r.deviceId), reply), deactivate: async () => reply } });
    await activateLicence('me@example.com', KEY);
    clock += RECHECK_MS;
    await recheckLicence();
    expect(ids.length).toBe(2);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[0]).toMatch(/[0-9a-f-]{36}/);
  });
});

describe('offline use and re-checks', () => {
  beforeEach(async () => {
    await activateLicence('me@example.com', KEY);
    calls = [];
  });

  test('works offline through the grace period, then pauses until a check succeeds', async () => {
    online = false;
    clock += (GRACE_DAYS - 1) * DAY;
    await recheckLicence();
    configureLicence({}); // re-read the clock
    expect(calls).toEqual([]);
    expect(isPremium()).toBe(true);
    clock += DAY;
    configureLicence({});
    expect(currentLicenceStatus().kind).toBe('lapsed');
    expect(isPremium()).toBe(false);
    online = true;
    await recheckLicence();
    expect(isPremium()).toBe(true);
    expect(currentLicenceStatus()).toEqual({ kind: 'active', daysLeft: GRACE_DAYS });
  });

  test('re-checks at most once a day unless forced', async () => {
    await recheckLicence();
    expect(calls).toEqual([]);
    await recheckLicence(true);
    expect(calls.length).toBe(1);
    clock += RECHECK_MS;
    await recheckLicence();
    expect(calls.length).toBe(2);
  });

  test('an unreachable server does not reset the grace, nor revoke', async () => {
    reply = { kind: 'unreachable', message: 'x' };
    clock += 10 * DAY;
    await recheckLicence();
    expect(currentLicenceStatus()).toEqual({ kind: 'active', daysLeft: GRACE_DAYS - 10 });
    expect(licenceState.record?.checkedAt).toBe(clock);
  });

  test('a server "no" on re-check revokes', async () => {
    reply = { kind: 'rejected', message: 'This licence was refunded.' };
    await recheckLicence(true);
    expect(currentLicenceStatus()).toEqual({ kind: 'revoked', message: 'This licence was refunded.' });
    expect(isPremium()).toBe(false);
    // and a later yes restores it
    reply = { kind: 'ok' };
    await recheckLicence(true);
    expect(isPremium()).toBe(true);
  });

  test('remove frees the seat on the server and forgets the licence', async () => {
    expect(await removeLicence()).toBe('released');
    expect(calls).toContain(`deactivate ${KEY}`);
    expect(licenceState.record).toBeNull();
    expect(storage.m.has('happypaint-licence')).toBe(false);
    expect(isPremium()).toBe(false);
  });

  test('remove while the server cannot be reached still forgets, and says the seat is kept', async () => {
    deactivateReply = { kind: 'unreachable', message: 'down' };
    expect(await removeLicence()).toBe('kept-seat');
    expect(licenceState.record).toBeNull();
  });

  test('remove offline does not call the server', async () => {
    online = false;
    expect(await removeLicence()).toBe('kept-seat');
    expect(calls.some((c) => c.startsWith('deactivate'))).toBe(false);
    expect(licenceState.record).toBeNull();
  });

  test('a corrupt stored entry reads as no licence', () => {
    storage.m.set('happypaint-licence', '{not json');
    configureLicence({ storage });
    expect(licenceState.record).toBeNull();
  });
});
