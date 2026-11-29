/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/solid" />

/** App version baked in by Vite `define` (from package.json). */
declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** Google OAuth 2.0 Web-application client ID (cloud storage). */
  readonly VITE_GOOGLE_CLIENT_ID?: string;
  /** Google OAuth client secret (Google requires it for Web client types, even with PKCE). */
  readonly VITE_GOOGLE_CLIENT_SECRET?: string;
  readonly VITE_ENABLE_CLOUD_STORAGE?: string;
  readonly VITE_ENABLE_GOOGLE_DRIVE?: string;
  /** Licence server base URL for the web build (licence/licence-api.ts), e.g.
   *  a staging server. Unset = the Algorisys server. The desktop app always
   *  uses the URL fixed in Rust. */
  readonly VITE_LICENCE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** Minimal types for `gifenc` (ships no .d.ts) — only the bits we use. */
declare module 'gifenc' {
  export function quantize(
    rgba: Uint8Array | Uint8ClampedArray,
    maxColors: number,
    opts?: { format?: string; oneBitAlpha?: boolean | number; clearAlpha?: boolean },
  ): number[][];
  export function applyPalette(
    rgba: Uint8Array | Uint8ClampedArray,
    palette: number[][],
    format?: string,
  ): Uint8Array;
  export interface GifEncoderInstance {
    writeFrame(
      index: Uint8Array,
      width: number,
      height: number,
      opts?: { palette?: number[][]; delay?: number; repeat?: number; transparent?: boolean },
    ): void;
    finish(): void;
    bytes(): Uint8Array;
    bytesView(): Uint8Array;
  }
  export function GIFEncoder(opts?: { auto?: boolean }): GifEncoderInstance;
}
