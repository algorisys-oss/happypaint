import { describe, expect, test } from 'bun:test';
import { isNewerVersion, parseVersion } from './app-version';

describe('app version comparison (R2)', () => {
  test('parses major.minor.patch only', () => {
    expect(parseVersion('0.241.22')).toEqual([0, 241, 22]);
    expect(parseVersion('dev')).toBeNull();
    expect(parseVersion(undefined)).toBeNull();
    expect(parseVersion('1.0')).toBeNull();
    expect(parseVersion('1.0.0-beta')).toBeNull();
  });

  test('compares numerically, not as text', () => {
    expect(isNewerVersion('0.241.23', '0.241.22')).toBe(true);
    expect(isNewerVersion('0.241.100', '0.241.99')).toBe(true);
    expect(isNewerVersion('0.242.0', '0.241.99')).toBe(true);
    expect(isNewerVersion('1.0.0', '0.999.999')).toBe(true);
    expect(isNewerVersion('0.241.22', '0.241.22')).toBe(false);
    expect(isNewerVersion('0.241.21', '0.241.22')).toBe(false);
  });

  test('an unknown version is never newer, and never makes the other newer', () => {
    expect(isNewerVersion(undefined, '0.241.22')).toBe(false);
    expect(isNewerVersion('0.241.22', 'dev')).toBe(false);
    expect(isNewerVersion('dev', '0.241.22')).toBe(false);
    expect(isNewerVersion(42, '0.241.22')).toBe(false);
  });
});
