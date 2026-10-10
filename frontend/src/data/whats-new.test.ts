import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WHATS_NEW } from './whats-new';

/**
 * The What's New popup (tap the version) lists WHATS_NEW, which is kept by
 * hand. v0.199.3 shipped without its entry, so the popup's newest item was
 * 0.199.2 while the badge beside it said 0.199.3. Every version bump needs
 * its entry and its release note in the same commit.
 */
describe("what's new matches the app version", () => {
  const version: string = JSON.parse(readFileSync(join(import.meta.dir, '..', '..', 'package.json'), 'utf8')).version;

  test('the newest entry is the current version', () => {
    expect(WHATS_NEW[0]?.version).toBe(version);
  });

  test('the current version has a release note', () => {
    expect(existsSync(join(import.meta.dir, '..', '..', '..', 'release-notes', `${version}.md`))).toBe(true);
  });

  test('entries are newest first, without duplicates', () => {
    const key = (v: string) => v.split('.').map(Number);
    for (let i = 1; i < WHATS_NEW.length; i++) {
      const [a, b] = [key(WHATS_NEW[i - 1].version), key(WHATS_NEW[i].version)];
      const newer = a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
      expect(newer).toBeGreaterThan(0);
    }
  });
});
