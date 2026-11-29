import { describe, expect, test } from 'bun:test';
import {
  formatKey,
  GRACE_DAYS,
  isEmailValid,
  isKeyComplete,
  licenceStatus,
  maskKey,
  needsRecheck,
  RECHECK_MS,
  type LicenceRecord,
} from './licence';

const DAY = 24 * 60 * 60 * 1000;
const rec = (over: Partial<LicenceRecord> = {}): LicenceRecord => ({
  email: 'a@b.co',
  key: 'HP-AAAA-BBBB-CCCC-DDDD',
  activatedAt: 0,
  validatedAt: 0,
  checkedAt: 0,
  ...over,
});

describe('formatKey', () => {
  test('groups typed characters with the HP prefix', () => {
    expect(formatKey('a')).toBe('HP-A');
    expect(formatKey('abcd')).toBe('HP-ABCD');
    expect(formatKey('abcde')).toBe('HP-ABCD-E');
  });
  test('accepts a pasted key with or without prefix, spaces or dashes', () => {
    const want = 'HP-AB12-CD34-EF56-GH78';
    expect(formatKey(want)).toBe(want);
    expect(formatKey('hp ab12 cd34 ef56 gh78')).toBe(want);
    expect(formatKey('AB12CD34EF56GH78')).toBe(want);
    expect(formatKey(' hp-ab12-cd34-ef56-gh78 \n')).toBe(want);
  });
  test('caps the length and drops junk', () => {
    expect(formatKey('AB12CD34EF56GH78JK90XYZ')).toBe('HP-AB12-CD34-EF56-GH78');
    expect(formatKey('#$%')).toBe('');
    expect(formatKey('')).toBe('');
  });
  test('keeps working while the user edits a formatted key', () => {
    // Backspacing through a dash must not get stuck.
    expect(formatKey('HP-ABCD-')).toBe('HP-ABCD');
    expect(formatKey('HP-')).toBe('');
  });
});

describe('isKeyComplete', () => {
  test('only a full key counts', () => {
    expect(isKeyComplete('HP-AB12-CD34-EF56-GH78')).toBe(true);
    expect(isKeyComplete('HP-9Z3K-07QX-M4T1-B8C6')).toBe(true); // mixed digits and letters, as the server issues
    expect(isKeyComplete('HP-AB12-CD34-EF56')).toBe(false);
    expect(isKeyComplete('HP-AB12-CD34-EF56-GH78-JK90')).toBe(false);
    expect(isKeyComplete('HP-XXXX-XXXX-XXXX-XXX')).toBe(false);
    expect(isKeyComplete('hp-ab12-cd34-ef56-gh78-jk90')).toBe(false);
  });
});

test('maskKey shows only the last group', () => {
  expect(maskKey('HP-AB12-CD34-EF56-GH78')).toBe('HP-••••-••••-••••-GH78');
});

test('isEmailValid', () => {
  expect(isEmailValid('customer@example.com')).toBe(true);
  expect(isEmailValid(' customer@example.com ')).toBe(true);
  expect(isEmailValid('customer@example')).toBe(false);
  expect(isEmailValid('customer example.com')).toBe(false);
  expect(isEmailValid('')).toBe(false);
});

describe('licenceStatus: works offline, then pauses after the grace period', () => {
  test('no record', () => {
    expect(licenceStatus(null, 0)).toEqual({ kind: 'none' });
  });
  test('fresh activation has the full grace', () => {
    expect(licenceStatus(rec(), 0)).toEqual({ kind: 'active', daysLeft: GRACE_DAYS });
  });
  test('counts down while offline', () => {
    expect(licenceStatus(rec(), 10 * DAY + 5)).toEqual({ kind: 'active', daysLeft: GRACE_DAYS - 10 });
    expect(licenceStatus(rec(), (GRACE_DAYS - 1) * DAY)).toEqual({ kind: 'active', daysLeft: 1 });
  });
  test('lapses after GRACE_DAYS without a successful check', () => {
    expect(licenceStatus(rec(), GRACE_DAYS * DAY)).toEqual({ kind: 'lapsed' });
  });
  test('a clock set backwards does not extend the grace', () => {
    expect(licenceStatus(rec({ validatedAt: 100 * DAY }), 0)).toEqual({ kind: 'active', daysLeft: GRACE_DAYS });
  });
  test('revoked wins', () => {
    expect(licenceStatus(rec({ revoked: true, message: 'Refunded' }), 0)).toEqual({ kind: 'revoked', message: 'Refunded' });
  });
});

describe('needsRecheck', () => {
  test('once a day, not for revoked or missing records', () => {
    expect(needsRecheck(null, 0)).toBe(false);
    expect(needsRecheck(rec(), RECHECK_MS - 1)).toBe(false);
    expect(needsRecheck(rec(), RECHECK_MS)).toBe(true);
    expect(needsRecheck(rec({ revoked: true }), RECHECK_MS * 5)).toBe(false);
  });
  test('a last check in the future (clock moved back) is due now', () => {
    expect(needsRecheck(rec({ checkedAt: 10 * DAY }), DAY)).toBe(true);
  });
});
