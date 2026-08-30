import { afterEach, describe, expect, test } from 'bun:test';
import { resolveRedirectUri } from './google-drive-auth';

/**
 * The OAuth redirect URI must be BYTE-IDENTICAL to one registered on the Google
 * Cloud OAuth client, or Google answers the popup with `redirect_uri_mismatch`
 * (docs/google-oauth-setup.md §2 registers `<origin>/oauth-callback.html`).
 * It must also be where `public/oauth-callback.html` actually ships — the site
 * root — which is NOT where the app shell lives since v0.165.0 moved it to
 * `/app/`.
 */

const realWindow = (globalThis as { window?: unknown }).window;

function atLocation(origin: string, pathname: string) {
  (globalThis as { window?: unknown }).window = { location: { origin, pathname } };
}

afterEach(() => {
  (globalThis as { window?: unknown }).window = realWindow;
});

describe('resolveRedirectUri', () => {
  test('production: the app at /app/ still redirects to the root callback', () => {
    atLocation('https://www.happypaint.art', '/app/');
    expect(resolveRedirectUri()).toBe('https://www.happypaint.art/oauth-callback.html');
  });

  test('dev: the app at /app/ still redirects to the root callback', () => {
    atLocation('http://localhost:5173', '/app/');
    expect(resolveRedirectUri()).toBe('http://localhost:5173/oauth-callback.html');
  });

  test('a deep route path does not leak into the callback url', () => {
    atLocation('https://www.happypaint.art', '/app/index.html');
    expect(resolveRedirectUri()).toBe('https://www.happypaint.art/oauth-callback.html');
  });

  test('the site root resolves to the same single registered uri', () => {
    atLocation('https://www.happypaint.art', '/');
    expect(resolveRedirectUri()).toBe('https://www.happypaint.art/oauth-callback.html');
  });
});
