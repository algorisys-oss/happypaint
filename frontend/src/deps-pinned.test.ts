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

/**
 * package-lock.json is what production installs (the mirror has no bun.lock);
 * bun.lock is what we test with. They drifted once — 78 of 442 packages and
 * three missing direct dependencies by v0.241.24 — so the site was built from
 * a tree nobody had tested. After changing a dependency with bun, run
 * `node scripts/sync-package-lock.mjs`.
 */
describe('package-lock.json installs what bun.lock installs', () => {
  const dir = join(import.meta.dir, '..');
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const lock = JSON.parse(readFileSync(join(dir, 'package-lock.json'), 'utf8'));
  const bunLock = JSON.parse(readFileSync(join(dir, 'bun.lock'), 'utf8').replace(/,(\s*[}\]])/g, '$1'));
  const bun = new Map<string, string>();
  for (const [key, entry] of Object.entries(bunLock.packages as Record<string, unknown[]>)) {
    const spec = entry[0] as string;
    if (typeof entry[1] !== 'string') continue; // git / workspace entries
    bun.set(key, spec.slice(spec.lastIndexOf('@') + 1));
  }
  const bunVersion = (path: string): string | undefined => {
    const key = path.replace(/^node_modules\//, '').replace(/\/node_modules\//g, '/');
    if (bun.has(key)) return bun.get(key);
    const parts = key.split('/');
    const n = parts[parts.length - 2]?.startsWith('@') ? 2 : 1;
    if (parts.length <= n) return undefined;
    const name = parts.slice(-n).join('/');
    const parent = parts.slice(0, -n).join('/');
    for (const [k, v] of bun) if (k.startsWith(`${parent}/`) && k.endsWith(`/${name}`)) return v;
    return undefined;
  };

  test('lists every direct dependency at the version package.json pins', () => {
    const root = lock.packages[''];
    for (const section of ['dependencies', 'devDependencies'] as const) {
      expect(root[section] ?? {}).toEqual(pkg[section] ?? {});
    }
  });

  test('every package both locks list is at bun’s version', () => {
    const differ: string[] = [];
    for (const [path, entry] of Object.entries(lock.packages as Record<string, { version?: string; link?: boolean }>)) {
      if (!path || entry.link) continue;
      const v = bunVersion(path);
      if (v && /^\d+\.\d+\.\d+/.test(v) && v !== entry.version) differ.push(`${path}: npm ${entry.version}, bun ${v}`);
    }
    expect(differ).toEqual([]);
  });
});
