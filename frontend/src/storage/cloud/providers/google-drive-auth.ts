/**
 * Google Drive — PKCE OAuth 2.0 Flow
 *
 * Handles the entire OAuth lifecycle for Google Drive using the PKCE
 * (Proof Key for Code Exchange) flow. Runs entirely client-side — no backend.
 *
 * Flow:
 *   1. Generate code_verifier + code_challenge (SHA-256)
 *   2. Open Google's consent page in a popup
 *   3. Popup redirects to /oauth-callback.html which posts the auth code back
 *   4. Exchange the auth code + code_verifier for an access token
 *   5. Fetch user profile info
 *
 * See docs/cloud-storage.md for the full flow diagram.
 */

import type { StoredTokens } from '../token-store';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';

/** Narrow scope: only files created/opened by HappyPaint. */
const SCOPE_DRIVE_FILE = 'https://www.googleapis.com/auth/drive.file';

const POPUP_WIDTH = 500;
const POPUP_HEIGHT = 700;
const POPUP_CHECK_INTERVAL_MS = 500;

const OAUTH_STORAGE_KEY = 'happypaint:oauth:result';

/**
 * Initiate the full Google OAuth PKCE flow.
 * Opens a popup, waits for auth, exchanges code, fetches user info.
 * Returns stored tokens ready for persistence.
 */
export async function initiateGoogleAuth(): Promise<StoredTokens> {
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
  if (!clientId) {
    throw new Error('Google Drive is not configured. Set VITE_GOOGLE_CLIENT_ID in your environment.');
  }

  const redirectUri = resolveRedirectUri();
  const codeVerifier = generateCodeVerifier();
  const codeChallenge = await generateCodeChallenge(codeVerifier);

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPE_DRIVE_FILE,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    prompt: 'consent',
    include_granted_scopes: 'true',
  });

  const popup = openAuthPopup(`${GOOGLE_AUTH_URL}?${params}`);
  const code = await waitForAuthCode(popup);
  const tokens = await exchangeCodeForTokens(code, codeVerifier, clientId, redirectUri);

  const userInfo = await fetchUserInfo(tokens.accessToken);
  tokens.userEmail = userInfo.email;
  tokens.userName = userInfo.name;
  tokens.userAvatar = userInfo.picture;

  return tokens;
}

// ── PKCE Cryptography ──────────────────────────────────────

function generateCodeVerifier(): string {
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  return base64urlEncode(array);
}

async function generateCodeChallenge(verifier: string): Promise<string> {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return base64urlEncode(new Uint8Array(digest));
}

function base64urlEncode(buffer: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < buffer.length; i++) {
    binary += String.fromCharCode(buffer[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// ── Popup Management ───────────────────────────────────────

export function resolveRedirectUri(): string {
  // ORIGIN-ROOT, never derived from the current path. `oauth-callback.html` is
  // a `public/` file, so it ships at the site root and only there — while the
  // app shell moved to /app/ in v0.165.0 (docs/landing-page-spec.md). Deriving
  // the URI from `location.pathname` therefore sent Google
  // `<origin>/app/oauth-callback.html`, which is neither registered on the
  // OAuth client (redirect_uri_mismatch, the popup's only symptom) nor a real
  // file (404) — Drive sign-in was broken from v0.165.0 until v0.171.4.
  // Root-relative also keeps ONE registered URI per origin, matching
  // docs/google-oauth-setup.md §2. Cost: a subpath deploy would need its own
  // value — production is a root deploy and `bun run deploy` is disabled
  // (CLAUDE.md), the same trade vite.config.ts already makes for the SW.
  return `${window.location.origin}/oauth-callback.html`;
}

function openAuthPopup(url: string): Window {
  const left = window.screenX + (window.outerWidth - POPUP_WIDTH) / 2;
  const top = window.screenY + (window.outerHeight - POPUP_HEIGHT) / 2;
  const featuresStr = `width=${POPUP_WIDTH},height=${POPUP_HEIGHT},left=${left},top=${top},menubar=no,toolbar=no,status=no,resizable=yes`;

  const popup = window.open(url, 'happypaint-google-auth', featuresStr);
  if (!popup) {
    throw new Error('Popup blocked by the browser. Please allow popups for this site and try again.');
  }
  return popup;
}

function waitForAuthCode(popup: Window): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    let settled = false;

    // Clear any stale OAuth result from a previous attempt
    try {
      localStorage.removeItem(OAUTH_STORAGE_KEY);
    } catch {
      /* ignore */
    }

    // Strategy 1: postMessage (works when COOP allows window.opener)
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === 'happypaint-oauth-callback' && event.data.code) {
        settled = true;
        cleanup();
        resolve(event.data.code);
      } else if (event.data?.type === 'happypaint-oauth-error') {
        settled = true;
        cleanup();
        reject(new Error(event.data.error || 'OAuth authentication failed'));
      }
    };

    // Strategy 2: localStorage 'storage' event (COOP-proof fallback)
    const onStorage = (event: StorageEvent) => {
      if (event.key !== OAUTH_STORAGE_KEY || !event.newValue) return;
      try {
        const data = JSON.parse(event.newValue);
        if (data.type === 'happypaint-oauth-callback' && data.code) {
          settled = true;
          cleanup();
          resolve(data.code);
        } else if (data.type === 'happypaint-oauth-error') {
          settled = true;
          cleanup();
          reject(new Error(data.error || 'OAuth authentication failed'));
        }
      } catch {
        /* malformed data, ignore */
      }
    };

    // Poll: localStorage (COOP-proof safety net) + popup.closed (cancellation).
    const checkTimer = window.setInterval(() => {
      if (settled) return;
      try {
        const stored = localStorage.getItem(OAUTH_STORAGE_KEY);
        if (stored) {
          const data = JSON.parse(stored);
          if (data.type === 'happypaint-oauth-callback' && data.code) {
            settled = true;
            cleanup();
            resolve(data.code);
            return;
          } else if (data.type === 'happypaint-oauth-error') {
            settled = true;
            cleanup();
            reject(new Error(data.error || 'OAuth authentication failed'));
            return;
          }
        }
      } catch {
        /* ignore */
      }
      try {
        if (popup.closed) {
          settled = true;
          cleanup();
          reject(new Error('Authentication cancelled — popup was closed.'));
        }
      } catch {
        // COOP blocks popup.closed — we rely on localStorage above
      }
    }, POPUP_CHECK_INTERVAL_MS);

    function cleanup() {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('storage', onStorage);
      window.clearInterval(checkTimer);
      try {
        localStorage.removeItem(OAUTH_STORAGE_KEY);
      } catch {
        /* ignore */
      }
    }

    window.addEventListener('message', onMessage);
    window.addEventListener('storage', onStorage);
  });
}

// ── Token Exchange ─────────────────────────────────────────

async function exchangeCodeForTokens(
  code: string,
  codeVerifier: string,
  clientId: string,
  redirectUri: string,
): Promise<StoredTokens> {
  const body: Record<string, string> = {
    code,
    client_id: clientId,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
    code_verifier: codeVerifier,
  };

  // Google requires client_secret for "Web application" client types, even with
  // PKCE. This is safe in a SPA — Google's security relies on redirect-URI /
  // origin restrictions, not the secret.
  const clientSecret = import.meta.env.VITE_GOOGLE_CLIENT_SECRET;
  if (clientSecret) {
    body.client_secret = clientSecret;
  }

  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error_description: 'Token exchange failed' }));
    throw new Error(error.error_description || `Token exchange failed (${response.status})`);
  }

  const data = await response.json();
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token, // Usually undefined for PKCE public clients
    expiresAt: Date.now() + data.expires_in * 1000,
    scope: data.scope,
    tokenType: data.token_type,
  };
}

// ── User Info ──────────────────────────────────────────────

async function fetchUserInfo(accessToken: string): Promise<{ email?: string; name?: string; picture?: string }> {
  try {
    const response = await fetch(GOOGLE_USERINFO_URL, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) return {};
    return await response.json();
  } catch {
    // Non-critical — user info is nice to have
    return {};
  }
}
