/**
 * The running app's version (Vite bakes `__APP_VERSION__` in from
 * package.json); 'dev' where it isn't defined, e.g. under `bun test`.
 */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

/** `major.minor.patch` as numbers, or null for anything else ('dev', junk). */
export function parseVersion(v: unknown): [number, number, number] | null {
  if (typeof v !== 'string') return null;
  const m = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/**
 * True when version `a` is strictly newer than `b`. Anything that doesn't
 * parse (absent, 'dev', junk) is never newer and never older, so an unknown
 * stamp can't lock a drawing (R2, docs/file-format-spec.md §2.3).
 */
export function isNewerVersion(a: unknown, b: unknown): boolean {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
