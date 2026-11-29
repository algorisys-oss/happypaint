/**
 * Licence model — pure, no I/O. The key format, the email check, and the
 * offline rule: an activated licence keeps working offline, and is re-checked
 * with the licence server whenever the app is online. If the app cannot
 * reach the server for GRACE_DAYS in a row, premium pauses until it can.
 *
 * The network side is `licence-api.ts`; the state + persistence is
 * `state/licence-store.ts`. Nothing is gated on the licence yet (2026-11-27):
 * `isPremium()` in the store is the seam premium features will read.
 */

/** Keys look like HP-XXXX-XXXX-XXXX-XXXX (A–Z, 0–9), as the licence server issues them. */
export const KEY_PREFIX = 'HP';
export const KEY_GROUPS = 4;
export const KEY_GROUP_LEN = 4;
export const KEY_PLACEHOLDER = 'HP-XXXX-XXXX-XXXX-XXXX';

/** Re-check with the server at most this often while online. */
export const RECHECK_MS = 24 * 60 * 60 * 1000;
/** Premium keeps working this long after the last successful check. */
export const GRACE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Format what the user typed or pasted as a key: upper-case, drop anything
 * that isn't A–Z/0–9, drop a leading HP, then re-group with dashes. Partial
 * input formats as far as it goes, so typing feels natural.
 */
export function formatKey(input: string): string {
  let raw = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (raw.startsWith(KEY_PREFIX)) raw = raw.slice(KEY_PREFIX.length);
  raw = raw.slice(0, KEY_GROUPS * KEY_GROUP_LEN);
  if (!raw) return '';
  const groups = raw.match(new RegExp(`.{1,${KEY_GROUP_LEN}}`, 'g')) ?? [];
  return [KEY_PREFIX, ...groups].join('-');
}

/** A complete, well-formed key (after formatKey). */
export function isKeyComplete(key: string): boolean {
  return new RegExp(`^${KEY_PREFIX}(-[A-Z0-9]{${KEY_GROUP_LEN}}){${KEY_GROUPS}}$`).test(key);
}

/** The key with all but its last group hidden, for display once activated. */
export function maskKey(key: string): string {
  const parts = key.split('-');
  if (parts.length < 3) return key;
  return [parts[0], ...parts.slice(1, -1).map((p) => '•'.repeat(p.length)), parts[parts.length - 1]].join('-');
}

/** Good-enough email shape check; the server has the final word. */
export function isEmailValid(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

/** What this device remembers about its licence. */
export interface LicenceRecord {
  email: string;
  key: string;
  /** When the server first accepted it (ms since epoch). */
  activatedAt: number;
  /** Last time the server confirmed it (ms). */
  validatedAt: number;
  /** Last time a check was attempted, successful or not (ms). */
  checkedAt: number;
  /** The server said the key is no longer valid (refunded, moved, revoked). */
  revoked?: boolean;
  /** The server's reason, when it gave one. */
  message?: string;
}

export type LicenceStatus =
  /** No licence on this device. */
  | { kind: 'none' }
  /** Confirmed recently enough; premium on. `daysLeft` = offline days left. */
  | { kind: 'active'; daysLeft: number }
  /** Not confirmed for GRACE_DAYS; premium paused until the next check. */
  | { kind: 'lapsed' }
  /** The server rejected it on a re-check; premium off. */
  | { kind: 'revoked'; message?: string };

export function licenceStatus(rec: LicenceRecord | null, now: number): LicenceStatus {
  if (!rec) return { kind: 'none' };
  if (rec.revoked) return { kind: 'revoked', message: rec.message };
  // A clock set backwards must not extend the grace forever, nor end it.
  const since = Math.max(0, now - rec.validatedAt);
  const daysLeft = GRACE_DAYS - Math.floor(since / DAY_MS);
  if (daysLeft <= 0) return { kind: 'lapsed' };
  return { kind: 'active', daysLeft };
}

/** Due for a background re-check (only attempted while online). */
export function needsRecheck(rec: LicenceRecord | null, now: number): boolean {
  if (!rec || rec.revoked) return false;
  return now - rec.checkedAt >= RECHECK_MS || now < rec.checkedAt;
}
