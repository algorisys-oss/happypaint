import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Production builds with `npm install` from the OSS mirror, which carries no
 * lockfile (bun.lock is stripped). A `^`/`~` range therefore resolves to
 * whatever is newest on the day of the deploy. lucide-solid 1.48.0 shipped
 * without its per-icon type declarations; `^1.18.0` picked it up, `tsc`
 * failed, and every deploy from 2026-09-24 to 09-29 (v0.183.0–v0.186.0)
 * silently never reached the site. Exact versions make the host install what
 * we build and test against.
 *
 * Run with `bun run test` (from `frontend/`).
 */
describe('dependencies are pinned', () => {
  const pkg = JSON.parse(readFileSync(join(import.meta.dir, '..', 'package.json'), 'utf8'));
  for (const section of ['dependencies', 'devDependencies'] as const) {
    test(`${section} use exact versions`, () => {
      const loose = Object.entries(pkg[section] ?? {}).filter(
        ([, v]) => typeof v === 'string' && !(v as string).startsWith('github:') && !/^\d+\.\d+\.\d+$/.test(v as string),
      );
      expect(loose).toEqual([]);
    });
  }
});
