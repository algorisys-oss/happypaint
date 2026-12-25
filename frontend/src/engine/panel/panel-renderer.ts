/**
 * panel-renderer — the GPU half of manga panels (docs/manga-spec.md P6).
 *
 * A panel's clip mask is **derived, never stored**: it is rebuilt from the
 * outline whenever the spec changes, the document is resized, or the GL context
 * is restored. That is what keeps group-mask persistence, history and UI out of
 * P6's scope entirely — only the recipe travels in the file.
 *
 * Deliberately thin. Deciding what a panel looks like is
 * `panelMaskCoverage` in `panel-geometry.ts`, which is pure and tested; this
 * only caches the upload, because there is no headless GL here and code that
 * cannot be tested should be as small as it can be.
 */

import { rasterizeContoursCoverage } from '../selection/selection';
import { panelMaskCoverage } from './panel-geometry';
import type { PanelSpec } from './panel-meta';

interface Cached {
  texture: WebGLTexture;
  /** What the cache entry was built from — the invalidation key. */
  key: string;
  width: number;
  height: number;
}

/** Everything about a panel that changes its mask, as a comparable string. */
function maskKey(spec: PanelSpec, width: number, height: number): string {
  const pts = spec.outline.map((p) => `${p.x},${p.y}`).join(' ');
  return `${width}x${height}|${spec.gutter ?? 0}|${pts}`;
}

export class PanelRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly cache = new Map<string, Cached>();

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
  }

  /** True when any panel mask is live — lets the compositor skip the callback. */
  get active(): boolean {
    return this.cache.size > 0;
  }

  /**
   * The mask for a panel group, built on demand and cached until its outline,
   * gutter or the document size changes. Null when the panel has no interior —
   * a frame thinner than its own gutter — which the compositor reads as "do not
   * clip", the same as having no panel at all.
   */
  get(groupId: string, spec: PanelSpec | undefined, width: number, height: number): WebGLTexture | null {
    if (!spec || spec.outline.length < 3) {
      this.release(groupId);
      return null;
    }
    const key = maskKey(spec, width, height);
    const hit = this.cache.get(groupId);
    if (hit && hit.key === key) return hit.texture;

    const cov = panelMaskCoverage(spec.outline, spec.gutter ?? 0, width, height, rasterizeContoursCoverage);
    if (!cov) {
      this.release(groupId);
      return null;
    }

    const gl = this.gl;
    // One channel (v0.256.4): coverage is one byte per pixel and the mask is
    // sampled through `.r`, so an R8 texture holds it exactly at an eighth of
    // the RGBA16F the document's colour format would take (a page of six
    // panels: 6 × 15 MB → 6 × 1.9 MB at 1200 × 1600). That pays for the
    // panels' own border layers.
    //
    // A frame edited with the Panel or Move tool changes its mask on every
    // move: the texture is re-filled in place, not freed and made again — the
    // allocation churn iPadOS answers by dropping the context (v0.253.4).
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (hit && hit.width === width && hit.height === height) {
      gl.bindTexture(gl.TEXTURE_2D, hit.texture);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RED, gl.UNSIGNED_BYTE, cov);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      hit.key = key;
      return hit.texture;
    }
    this.release(groupId);
    const texture = gl.createTexture();
    if (!texture) {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      return null;
    }
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, width, height, 0, gl.RED, gl.UNSIGNED_BYTE, cov);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);

    this.cache.set(groupId, { texture, key, width, height });
    return texture;
  }

  /** Drop one panel's mask (group deleted, or its panel removed). */
  release(groupId: string): void {
    const hit = this.cache.get(groupId);
    if (!hit) return;
    this.gl.deleteTexture(hit.texture);
    this.cache.delete(groupId);
  }

  /**
   * Drop masks built for a different document size. `get` would rebuild them
   * anyway on the next frame — this just frees the stale textures rather than
   * holding a page's worth of them until each group happens to be drawn.
   */
  prune(width: number, height: number): void {
    for (const [id, c] of this.cache) {
      if (c.width !== width || c.height !== height) this.release(id);
    }
  }

  /** Context lost: the textures are gone, so forget them without deleting. */
  forgetAll(): void {
    this.cache.clear();
  }

  dispose(): void {
    for (const id of [...this.cache.keys()]) this.release(id);
  }
}
