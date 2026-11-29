import { afterEach, describe, expect, test } from 'bun:test';
import { httpLicenceApi, unavailableLicenceApi } from './licence-api';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const req = { email: 'me@example.com', key: 'HP-AB12-CD34-EF56-GH78-JK90', deviceId: 'dev-1' };

function reply(status: number, body: unknown) {
  const seen: { url: string; body: Record<string, unknown> }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    seen.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  }) as typeof fetch;
  return seen;
}

describe('httpLicenceApi', () => {
  test('posts to {base}/activate with the request, app and platform', async () => {
    const seen = reply(200, { valid: true });
    expect(await httpLicenceApi('https://lic.example.com/api/').activate(req)).toEqual({ kind: 'ok' });
    expect(seen[0].url).toBe('https://lic.example.com/api/activate');
    expect(seen[0].body).toMatchObject({ ...req, app: 'happypaint', platform: 'web' });
  });
  test('validate uses /validate', async () => {
    const seen = reply(200, { valid: true });
    await httpLicenceApi('https://lic.example.com').validate(req);
    expect(seen[0].url).toBe('https://lic.example.com/validate');
  });
  test('a clear "no" is a rejection, with the server message when given', async () => {
    reply(200, { valid: false, message: 'Refunded.' });
    expect(await httpLicenceApi('https://x').activate(req)).toEqual({ kind: 'rejected', message: 'Refunded.' });
    reply(403, 'forbidden');
    expect((await httpLicenceApi('https://x').activate(req)).kind).toBe('rejected');
  });
  test('server errors, rate limits and network failures are "unreachable", not a verdict', async () => {
    reply(500, { message: 'boom' });
    expect((await httpLicenceApi('https://x').validate(req)).kind).toBe('unreachable');
    reply(429, {});
    expect((await httpLicenceApi('https://x').validate(req)).kind).toBe('unreachable');
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    expect((await httpLicenceApi('https://x').validate(req)).kind).toBe('unreachable');
  });
  test('a 200 without valid:true is not an activation', async () => {
    reply(200, { ok: 1 });
    expect((await httpLicenceApi('https://x').activate(req)).kind).toBe('unreachable');
  });
});

test('without an endpoint, activation says it is not available yet', async () => {
  expect((await unavailableLicenceApi.activate(req)).kind).toBe('unavailable');
});
