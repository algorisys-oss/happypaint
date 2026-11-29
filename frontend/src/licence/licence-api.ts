/**
 * Licence server client — the ONE place that knows the endpoint and its
 * wire format. Everything else talks in `LicenceCheck` results.
 *
 * The server is the Algorisys WordPress licence API (contract:
 * wp-algorisys-web `shared-docs/happypaint-licence-api.md`, 2026-11-29):
 *
 *   POST {base}/activate | /check | /deactivate
 *     { key, email, product: "happypaint", site_url }
 *   → 200 { ok: true, message, … }
 *   → 4xx { code: "algo_license_…", message, data: { status } }
 *
 * `site_url` is the seat: one stable id per install,
 * `https://www.happypaint.art/device/<id>`. Activating again with the same id
 * does not use a second seat; /check confirms it without adding one;
 * /deactivate frees it.
 *
 * Transport: the web app uses fetch (the server allows www.happypaint.art).
 * The desktop app goes through the Rust command `licence_request`, because
 * the server does not allow the Tauri origins and Rust has no CORS.
 */

export type LicenceCheck =
  /** The server accepted the key for this email + device. */
  | { kind: 'ok' }
  /** The server answered and said no (wrong key, revoked, no seats…). */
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
  /** Confirm this device's seat (`/check`). */
  validate(req: LicenceRequest): Promise<LicenceCheck>;
  /** Free this device's seat (`/deactivate`). */
  deactivate(req: LicenceRequest): Promise<LicenceCheck>;
}

export const LICENCE_API_URL = 'https://algorisys.com/wp-json/algo-license/v1';
/** The seat id the server stores; the host is ours, the path is the device. */
export const DEVICE_URL_PREFIX = 'https://www.happypaint.art/device/';
const TIMEOUT_MS = 15_000;

type Call = 'activate' | 'check' | 'deactivate';
/** One POST: the HTTP status and raw body, or a throw when there was no answer. */
export type Transport = (call: Call, body: Record<string, string>) => Promise<{ status: number; body: string }>;

const UNREACHABLE = 'Could not reach the licence server. Check your connection and try again.';

/** Judge a reply. Only a clear answer from the server is a verdict. */
export function readReply(status: number, text: string): LicenceCheck {
  let body: { ok?: unknown; message?: unknown; code?: unknown } = {};
  try {
    body = JSON.parse(text) ?? {};
  } catch {
    /* not JSON: judged by status alone below */
  }
  const message = typeof body.message === 'string' && body.message.trim() ? body.message.trim() : '';
  if (status >= 200 && status < 300 && body.ok === true) return { kind: 'ok' };
  // A clear "no": a client error the server explains (algo_license_* codes:
  // invalid key, wrong email, revoked, no seats, seat not active…). A 408 or
  // 429 is the server being busy, not a verdict.
  const isVerdict = status >= 400 && status < 500 && status !== 408 && status !== 429;
  if (isVerdict && (typeof body.code === 'string' || message)) {
    return { kind: 'rejected', message: message || 'This email and licence key do not match a licence.' };
  }
  return { kind: 'unreachable', message: message || `The licence server had a problem (${status}). Try again shortly.` };
}

/** Web: fetch, with a timeout. */
export function fetchTransport(base: string): Transport {
  const root = base.replace(/\/+$/, '');
  return async (call, body) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(`${root}/${call}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      return { status: res.status, body: await res.text() };
    } finally {
      clearTimeout(timer);
    }
  };
}

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

/** Desktop: the Rust command (fixed URL, no CORS). */
export function tauriTransport(invoke: Invoke): Transport {
  return async (call, body) => (await invoke('licence_request', { call, body })) as { status: number; body: string };
}

/** The licence API over `transport`. */
export function licenceApi(transport: Transport): LicenceApi {
  const post = async (call: Call, req: LicenceRequest): Promise<LicenceCheck> => {
    try {
      const res = await transport(call, {
        key: req.key.trim(),
        email: req.email.trim(),
        product: 'happypaint',
        site_url: DEVICE_URL_PREFIX + req.deviceId,
      });
      return readReply(res.status, res.body);
    } catch {
      return { kind: 'unreachable', message: UNREACHABLE };
    }
  };
  return {
    activate: (req) => post('activate', req),
    validate: (req) => post('check', req),
    deactivate: (req) => post('deactivate', req),
  };
}

/** Kept for tests and for an alternative server: the API over fetch at `base`. */
export const httpLicenceApi = (base: string): LicenceApi => licenceApi(fetchTransport(base));

/** Used where no transport works: says so instead of failing oddly. */
export const unavailableLicenceApi: LicenceApi = {
  activate: async () => ({ kind: 'unavailable', message: 'Activation is not available here.' }),
  validate: async () => ({ kind: 'unavailable', message: 'Activation is not available here.' }),
  deactivate: async () => ({ kind: 'unavailable', message: 'Activation is not available here.' }),
};

export function defaultLicenceApi(): LicenceApi {
  const invoke = (globalThis as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__?.core?.invoke;
  if (invoke) return licenceApi(tauriTransport(invoke));
  // VITE_LICENCE_API_URL overrides the server for the web build (staging).
  return httpLicenceApi(import.meta.env?.VITE_LICENCE_API_URL || LICENCE_API_URL);
}
