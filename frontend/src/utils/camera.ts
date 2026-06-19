/**
 * camera — tiny capability check, kept separate from the (lazy-loaded) camera
 * dialog so callers can gate a button without pulling the component + its CSS
 * into their chunk.
 */

/**
 * True when camera capture is usable here: the MediaDevices API exists and we
 * are in a secure context (https or localhost — getUserMedia is blocked
 * otherwise).
 */
export function isCameraAvailable(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices?.getUserMedia &&
    (window.isSecureContext || location.hostname === 'localhost')
  );
}
