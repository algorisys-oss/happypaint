import { describe, expect, it } from 'bun:test';
// @ts-expect-error plain .mjs from the desktop folder, no types
import { msiVersion } from '../../desktop/msi-version.mjs';

const cmp = (x: string, y: string) => {
  const a = x.split('.').map(Number);
  const b = y.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
};

describe('Windows installer (MSI) version', () => {
  it('fits the MSI limits and keeps 0.255.x as it was', () => {
    expect(msiVersion('0.255.6')).toBe('0.255.6');
    expect(msiVersion('0.256.0')).toBe('0.255.25600');
    expect(msiVersion('0.256.1')).toBe('0.255.25601');
  });

  it('always rises, so Windows sees each release as an upgrade', () => {
    const seq = ['0.250.3', '0.255.0', '0.255.6', '0.255.99', '0.256.0', '0.256.1', '0.256.99', '0.257.0', '0.655.35'];
    for (let i = 1; i < seq.length; i++) expect(cmp(msiVersion(seq[i - 1]), msiVersion(seq[i]))).toBeLessThan(0);
  });

  it('fails a release that would break the order instead of shipping it', () => {
    expect(() => msiVersion('0.256.100')).toThrow();
    expect(() => msiVersion('0.655.36')).toThrow();
    expect(() => msiVersion('1.0.0')).toThrow();
  });

  it('accepts the version in package.json now', async () => {
    const pkg = (await import('../package.json')).default as { version: string };
    expect(() => msiVersion(pkg.version)).not.toThrow();
  });
});
