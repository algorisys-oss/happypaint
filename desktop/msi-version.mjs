// Windows installer (MSI) version for a HappyPaint release.
//
// MSI ProductVersion is major.minor.build with major and minor at most 255
// and build at most 65535 (https://learn.microsoft.com/en-us/windows/win32/msi/productversion).
// HappyPaint's version reached 0.256.0, which Tauri refused to bundle
// ("app version minor number cannot be greater than 255"). The MSI gets its
// own version that keeps rising, so Windows still sees each release as an
// upgrade: 0.M.P stays as it is up to M = 255, then becomes 0.255.(M·100 + P).
// So 0.255.6 → 0.255.6, 0.256.0 → 0.255.25600, 0.256.1 → 0.255.25601.
// The app, latest.json and the other installers keep the real version.
//
// Run by .github/workflows/desktop-release.yml on the Windows job: writes
// desktop/src-tauri/tauri.windows.conf.json, which Tauri merges on Windows.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The MSI version for an app version, or throws when none fits. */
export function msiVersion(appVersion) {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(String(appVersion));
  if (!m) throw new Error(`not a version: ${appVersion}`);
  const [major, minor, patch] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (major > 0) {
    // 1.0 is a deliberate milestone; give it its own scheme when it comes.
    throw new Error(`msi-version: no mapping for ${appVersion} yet (major > 0)`);
  }
  if (minor <= 255) return `${major}.${minor}.${patch}`;
  if (patch > 99) throw new Error(`msi-version: patch ${patch} > 99 breaks the 0.255.(M·100 + P) order`);
  const build = minor * 100 + patch;
  if (build > 65535) throw new Error(`msi-version: ${appVersion} is past 0.655.35, the last that fits`);
  return `0.255.${build}`;
}

const here = dirname(fileURLToPath(import.meta.url));
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const pkg = JSON.parse(readFileSync(join(here, '../frontend/package.json'), 'utf8'));
  const v = msiVersion(pkg.version);
  const out = join(here, 'src-tauri/tauri.windows.conf.json');
  writeFileSync(out, JSON.stringify({ bundle: { windows: { wix: { version: v } } } }, null, 2) + '\n');
  console.log(`MSI version ${v} for app version ${pkg.version} → ${out}`);
}
