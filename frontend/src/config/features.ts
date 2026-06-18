/**
 * Centralized feature flags.
 *
 * Disable a feature by setting the corresponding env var to 'false' in your
 * `.env` (or build environment). Cloud storage additionally requires
 * `VITE_GOOGLE_CLIENT_ID` to be set for the Google Drive provider to work —
 * without it the UI shows a "not configured" message instead of signing in.
 */
export const features = {
  /**
   * Master toggle for all cloud storage providers (Google Drive, …).
   * Defaults to true; the provider still no-ops without a client ID.
   */
  enableCloudStorage: import.meta.env.VITE_ENABLE_CLOUD_STORAGE !== 'false',

  /**
   * Enable Google Drive as a cloud storage provider.
   * Requires VITE_GOOGLE_CLIENT_ID for actual functionality.
   */
  enableGoogleDrive: import.meta.env.VITE_ENABLE_GOOGLE_DRIVE !== 'false',
};
