import { afterEach, describe, expect, test } from 'bun:test';
import { defaultLicenceApi, httpLicenceApi, licenceApi, LICENCE_API_URL, readReply, type Transport } from './licence-api';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  delete (globalThis as { __TAURI__?: unknown }).__TAURI__;
});

const req = { email: ' me@example.com ', key: 'HP-AB12-CD34-EF56-GH78', deviceId: 'dev-1' };

function reply(status: number, body: unknown) {
  const seen: { url: string; body: Record<string, unknown> }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    seen.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  }) as typeof fetch;
  return seen;
}

/** The server's error shape (shared-docs/happypaint-licence-api.md). */
const err = (status: number, code: string, message: string) => ({ code, message, data: { status } });

describe('licence API (Algorisys WordPress)', () => {
  test('activate posts the documented body to /activate', async () => {
    const seen = reply(200, { ok: true, status: 'active', message: 'License activated.' });
    expect(await httpLicenceApi(LICENCE_API_URL).activate(req)).toEqual({ kind: 'ok' });
    expect(seen[0].url).toBe('https://algorisys.com/wp-json/algo-license/v1/activate');
    expect(seen[0].body).toEqual({
      key: 'HP-AB12-CD34-EF56-GH78',
      email: 'me@example.com',
      product: 'happypaint',
      site_url: 'https://www.happypaint.art/device/dev-1',
    });
  });

  test('validate is /check and deactivate is /deactivate, same body', async () => {
    const seen = reply(200, { ok: true });
    await httpLicenceApi('https://x/v1/').validate(req);
    await httpLicenceApi('https://x/v1').deactivate(req);
    expect(seen.map((s) => s.url)).toEqual(['https://x/v1/check', 'https://x/v1/deactivate']);
    expect(seen[0].body).toEqual(seen[1].body);
  });

  test('every documented error is a rejection with the server message', () => {
    const cases: [number, string, string][] = [
      [404, 'algo_license_invalid', 'Invalid license key.'],
      [400, 'algo_license_product', 'This key is not valid for that product.'],
      [403, 'algo_license_email', 'That email does not match this license key.'],
      [403, 'algo_license_revoked', 'This license has been revoked.'],
      [403, 'algo_license_seats', 'This license has no remaining site activations. Deactivate another site first.'],
      [403, 'algo_license_site', 'This site is not activated for that license.'],
    ];
    for (const [status, code, message] of cases) {
      expect(readReply(status, JSON.stringify(err(status, code, message)))).toEqual({ kind: 'rejected', message });
    }
  });

  test('server errors, rate limits, bad bodies and network failures are "unreachable", not a verdict', async () => {
    expect(readReply(500, JSON.stringify({ message: 'boom' })).kind).toBe('unreachable');
    expect(readReply(429, JSON.stringify(err(429, 'x', 'slow down'))).kind).toBe('unreachable');
    expect(readReply(403, '<html>blocked by a proxy</html>').kind).toBe('unreachable');
    expect(readReply(200, JSON.stringify({ ok: false })).kind).toBe('unreachable');
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    expect((await httpLicenceApi('https://x').validate(req)).kind).toBe('unreachable');
  });

  test('the desktop app goes through the Rust command, not fetch', async () => {
    const calls: unknown[] = [];
    (globalThis as { __TAURI__?: unknown }).__TAURI__ = {
      core: {
        invoke: async (cmd: string, args: unknown) => {
          calls.push([cmd, args]);
          return { status: 200, body: JSON.stringify({ ok: true }) };
        },
      },
    };
    globalThis.fetch = (async () => {
      throw new Error('fetch must not be used on desktop');
    }) as unknown as typeof fetch;
    expect(await defaultLicenceApi().activate(req)).toEqual({ kind: 'ok' });
    expect(calls).toEqual([
      [
        'licence_request',
        {
          call: 'activate',
          body: { key: 'HP-AB12-CD34-EF56-GH78', email: 'me@example.com', product: 'happypaint', site_url: 'https://www.happypaint.art/device/dev-1' },
        },
      ],
    ]);
  });

  test('a transport that throws (Rust network error) is "unreachable"', async () => {
    const broken: Transport = async () => {
      throw 'error sending request';
    };
    expect((await licenceApi(broken).activate(req)).kind).toBe('unreachable');
  });
});
