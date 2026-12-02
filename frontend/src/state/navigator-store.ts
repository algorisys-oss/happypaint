/**
 * navigator-store — the door between the Navigator panel and the canvas
 * (docs/pro-workspace-spec.md, phase 3). The panel needs a small picture of
 * the whole document; only the mounted canvas's engine can draw one, so the
 * canvas registers a thumbnailer here and the panel asks through it. No pixels
 * live in a store: the panel draws them straight onto its own <canvas>.
 */

/** Straight-alpha RGBA rows, `width`×`height`, or null (no engine / lost context). */
export type Thumbnailer = (width: number, height: number) => Promise<Uint8ClampedArray | null>;

let thumbnailer: Thumbnailer | null = null;

export function registerThumbnailer(fn: Thumbnailer | null): void {
  thumbnailer = fn;
}

export function requestNavigatorThumbnail(width: number, height: number): Promise<Uint8ClampedArray | null> {
  return thumbnailer ? thumbnailer(width, height) : Promise.resolve(null);
}
