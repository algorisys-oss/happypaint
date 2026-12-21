/**
 * gpu-profile — what the graphics on this device can afford (v0.253.5).
 *
 * iPhone and iPad browsers all run WebGL in WebKit's GPU process on Metal,
 * which iOS kills when its memory spikes, taking every context with it until
 * the browser restarts. There, fixed costs that buy little are dropped.
 */

/** iPhone / iPad (every browser there is WebKit). iPadOS reports a Mac. */
export function isAppleMobile(ua: string, platform: string, maxTouchPoints: number): boolean {
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  return platform === 'MacIntel' && maxTouchPoints > 1;
}

/**
 * Multisampling on the page canvas. It only smooths the drawing's outer edge
 * while the view is rotated. On a 13" iPad it is a hidden 4-sample buffer of
 * ~90 MB (2064 × 2752 × 4 × 4 B), re-made on every resize — more than three
 * 1600×1200 layers. Off there; on elsewhere.
 */
export function wantsCanvasAntialias(nav: { userAgent: string; platform: string; maxTouchPoints: number } | undefined = typeof navigator === 'undefined' ? undefined : navigator): boolean {
  if (!nav) return true;
  return !isAppleMobile(nav.userAgent, nav.platform, nav.maxTouchPoints);
}

/**
 * Hold working memory once made (v0.253.5). The engine frees full-page
 * working textures after 10 s unused and packs idle layers into tiles, then
 * re-makes both on the next use: on a big desktop drawing that saves
 * hundreds of MB. In WebKit's GPU process each such cycle frees and
 * re-allocates 7–15 MB at once, and freed Metal memory comes back lazily —
 * the field losses came right after such pauses. On iPhone/iPad the engine
 * keeps what it made instead: a steady footprint, no churn.
 */
export const gpuProfile = {
  holdMemory: typeof navigator !== 'undefined' && isAppleMobile(navigator.userAgent, navigator.platform, navigator.maxTouchPoints),
};
