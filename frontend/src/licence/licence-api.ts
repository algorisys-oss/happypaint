/**
 * Licence server client — the ONE place that knows the endpoint and its
 * wire format. Everything else talks in `LicenceCheck` results.
 *
 * PROVISIONAL CONTRACT (2026-11-27): the real endpoint is not decided yet.
 * When it is, set `VITE_LICENCE_API_URL` and adjust `post()` / `readReply()`
 * below to match; the store and the dialog need no change. Assumed for now:
 *
 *   POST {base}/activate   { email, key, deviceId, app, version, platform }
 *   POST {base}/validate   (same body)
 *   → 200 { valid: true }  |  200/4xx { valid: false, message?: string }
 *
 * The desktop app calls it from its webview, so the server must answer CORS
 * for the Tauri origin as well as www.happypaint.art (the desktop CSP already
 * allows any https: connect-src).
 */

export type LicenceCheck =
  /** The server accepted the key for this email + device. */
  | { kind: 'ok' }
  /** The server answered and said no (wrong key, refunded, device limit…). */
  | { kind: 'rejected'; message: string }
  /** Couldn't reach the server, or it failed: try again later, no verdict. */
  | { kind: 'unreachable'; message: string }
  /** No server configured in this build. */
  | { kind: 'unavailable'; message: string };

export interface LicenceRequest {
  email: string;
  key: string;
  deviceId: string;
}

export interface LicenceApi {
  activate(req: LicenceRequest): Promise<LicenceCheck>;
  validate(req: LicenceRequest): Promise<LicenceCheck>;
}

const TIMEOUT_MS = 15_000;

function platform(): 'desktop' | 'web' {
  return (globalThis as { __TAURI__?: unknown }).__TAURI__ ? 'desktop' : 'web';
}

async function readReply(res: Response): Promise<LicenceCheck> {
  let body: { valid?: unknown; message?: unknown } = {};
  try {
    body = await res.json();
  } catch {
    /* not JSON: judged by status alone below */
  }
  const message = typeof body.message === 'string' && body.message.trim() ? body.message.trim() : '';
  if (res.ok && body.valid === true) return { kind: 'ok' };
  // A clear "no" from the server: a 2xx saying invalid, or a client error.
  if ((res.ok && body.valid === false) || (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429)) {
    return { kind: 'rejected', message: message || 'This email and licence key do not match a purchase.' };
  }
  return { kind: 'unreachable', message: message || `The licence server had a problem (${res.status}). Try again shortly.` };
}

/** The HTTP client for `base` (no trailing slash needed). */
export function httpLicenceApi(base: string): LicenceApi {
  const root = base.replace(/\/+$/, '');
  const post = async (path: string, req: LicenceRequest): Promise<LicenceCheck> => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(`${root}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: req.email,
          key: req.key,
          deviceId: req.deviceId,
          app: 'happypaint',
          version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '',
          platform: platform(),
        }),
        signal: ctrl.signal,
      });
      return await readReply(res);
    } catch {
      return { kind: 'unreachable', message: 'Could not reach the licence server. Check your connection and try again.' };
    } finally {
      clearTimeout(timer);
    }
  };
  return {
    activate: (req) => post('activate', req),
    validate: (req) => post('validate', req),
  };
}

/** Used while no endpoint is configured: says so instead of failing oddly. */
export const unavailableLicenceApi: LicenceApi = {
  activate: async () => ({ kind: 'unavailable', message: 'Activation is not available yet. It is coming soon.' }),
  validate: async () => ({ kind: 'unavailable', message: 'Activation is not available yet.' }),
};

export function defaultLicenceApi(): LicenceApi {
  const base = import.meta.env?.VITE_LICENCE_API_URL;
  return base ? httpLicenceApi(base) : unavailableLicenceApi;
}
