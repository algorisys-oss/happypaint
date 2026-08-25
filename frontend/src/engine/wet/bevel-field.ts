/**
 * bevel-field — derive an impasto height field from a layer's own ALPHA, rather than from
 * brush dabs. This is Photoshop's Bevel & Emboss: whatever is painted on the layer gets a
 * rounded, lit edge, without anyone painting the relief by hand.
 *
 * The renderer half already exists. `HeightRenderer` keeps a doc-sized R channel of paint
 * height per layer and `Compositor.shadedLayerTex` lights it (with `layer.metallic` for the
 * glint). What was missing was a way to *derive* a field: every existing path fills it from
 * `HeightDab`s, so relief could only come from a brush.
 *
 * The shape is a height field, not geometry:
 *
 *     alpha mask → distance transform → dome profile → blur → upload
 *
 * so the bevel follows whatever was painted, at any size — a blob becomes a dome, a stroke
 * becomes a tube, lettering becomes embossed lettering.
 *
 * Ported from yappy's `utils/inflate.ts`, where the same three functions drive its Inflate
 * effect and carry their own tests. Kept free of WebGL and of the engine so they can be
 * tested directly rather than through a framebuffer readback.
 *
 * See `docs/graphics/01-rendering-and-compositing.md` for the relief pass this feeds.
 */

/** How the derived relief is shaped. */
export interface BevelOptions {
    /** Dome height as a multiple of the painted region's inscribed radius. 0 = off. */
    depth: number;
    /** 0..1 extra smoothing of the form — rounder and softer, at the cost of fine relief. */
    softness: number;
    /** Alpha at or above which a pixel counts as painted, 0..255. */
    threshold: number;
}

export const DEFAULT_BEVEL: BevelOptions = { depth: 0.6, softness: 0.25, threshold: 8 };

/**
 * Chamfer distance transform: for every set pixel of `mask`, the distance to the nearest
 * clear pixel, in pixels. Two sequential passes (forward then backward) over four neighbours
 * each — the standard 1 / √2 chamfer, a few percent off true Euclidean along diagonals,
 * which a blurred height field swallows whole.
 *
 * Pixels outside the buffer count as clear, so paint running off the edge of the canvas
 * falls to zero height there rather than rising as if it continued.
 */
export function distanceTransform(mask: Uint8Array, w: number, h: number): Float32Array {
    const d = new Float32Array(w * h);
    const FAR = w + h;
    for (let i = 0; i < w * h; i++) d[i] = mask[i] ? FAR : 0;

    const D1 = 1;
    const D2 = Math.SQRT2;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const i = y * w + x;
            if (d[i] === 0) continue;
            let best = d[i];
            best = x > 0 ? Math.min(best, d[i - 1] + D1) : Math.min(best, D1);
            best = y > 0 ? Math.min(best, d[i - w] + D1) : Math.min(best, D1);
            if (x > 0 && y > 0) best = Math.min(best, d[i - w - 1] + D2);
            if (x < w - 1 && y > 0) best = Math.min(best, d[i - w + 1] + D2);
            d[i] = best;
        }
    }
    for (let y = h - 1; y >= 0; y--) {
        for (let x = w - 1; x >= 0; x--) {
            const i = y * w + x;
            if (d[i] === 0) continue;
            let best = d[i];
            best = x < w - 1 ? Math.min(best, d[i + 1] + D1) : Math.min(best, D1);
            best = y < h - 1 ? Math.min(best, d[i + w] + D1) : Math.min(best, D1);
            if (x < w - 1 && y < h - 1) best = Math.min(best, d[i + w + 1] + D2);
            if (x > 0 && y < h - 1) best = Math.min(best, d[i + w - 1] + D2);
            d[i] = best;
        }
    }
    return d;
}

/**
 * Distance → height, through a dome: `h = R·√(1 − (1 − t)²)`, `t = d / dmax`.
 *
 * Zero at the edge and highest along the painted region's spine, with the tangent vertical
 * at the rim — which is what makes the edge read as curving away rather than as a chamfer.
 * `R` scales with the deepest distance found, so the relief is proportional to what was
 * painted rather than to an absolute number of pixels: a small dab and a big one both look
 * like themselves.
 */
export function heightField(dist: Float32Array, depth: number): Float32Array {
    let dmax = 0;
    for (let i = 0; i < dist.length; i++) if (dist[i] > dmax) dmax = dist[i];
    const out = new Float32Array(dist.length);
    if (dmax <= 0) return out;
    const R = dmax * depth;
    for (let i = 0; i < dist.length; i++) {
        const t = Math.min(1, dist[i] / dmax);
        const u = 1 - t;
        out[i] = R * Math.sqrt(Math.max(0, 1 - u * u));
    }
    return out;
}

/**
 * Separable box blur, run `passes` times — three passes approximate a Gaussian closely
 * enough for a field nothing looks at directly.
 *
 * Not cosmetic. A distance transform creases along the painted region's medial axis, and the
 * relief pass differentiates this field to get a normal: differentiating a crease gives a
 * hard ridge, and the first working version of this effect drew a starburst out of every
 * blob. Blurring costs nothing here because the silhouette comes from the alpha, not from
 * the field.
 */
export function blurField(
    src: Float32Array,
    w: number,
    h: number,
    radius: number,
    passes = 3,
): Float32Array {
    const r = Math.max(0, Math.round(radius));
    if (r === 0 || passes <= 0) return src;
    const n = 2 * r + 1;
    let cur = src;
    const tmp = new Float32Array(w * h);
    const out = new Float32Array(w * h);
    const cx = (x: number) => (x < 0 ? 0 : x > w - 1 ? w - 1 : x);
    const cy = (y: number) => (y < 0 ? 0 : y > h - 1 ? h - 1 : y);

    for (let p = 0; p < passes; p++) {
        for (let y = 0; y < h; y++) {
            const row = y * w;
            let acc = 0;
            for (let k = -r; k <= r; k++) acc += cur[row + cx(k)];
            for (let x = 0; x < w; x++) {
                tmp[row + x] = acc / n;
                acc += cur[row + cx(x + r + 1)] - cur[row + cx(x - r)];
            }
        }
        for (let x = 0; x < w; x++) {
            let acc = 0;
            for (let k = -r; k <= r; k++) acc += tmp[cy(k) * w + x];
            for (let y = 0; y < h; y++) {
                out[y * w + x] = acc / n;
                acc += tmp[cy(y + r + 1) * w + x] - tmp[cy(y - r) * w + x];
            }
        }
        // Copy rather than alias `out`: the next pass overwrites it in place while still
        // reading `cur`, and sharing the two silently squares the blur.
        cur = out.slice();
    }
    return cur;
}

/** Alpha channel of an RGBA readback → a hard in/out mask.
 *
 *  Hard on purpose: an antialiased edge left as a gradient reads as a ring of half-height
 *  and flattens the very rim, which is the part the bevel is for. */
export function alphaMask(
    pixels: Uint8Array | Float32Array,
    w: number,
    h: number,
    threshold: number,
): { mask: Uint8Array; any: boolean } {
    const mask = new Uint8Array(w * h);
    // A float colour buffer carries 0..1; an 8-bit one carries 0..255.
    const scale = pixels instanceof Float32Array ? 255 : 1;
    let any = false;
    for (let i = 0; i < w * h; i++) {
        if (pixels[i * 4 + 3] * scale >= threshold) {
            mask[i] = 1;
            any = true;
        }
    }
    return { mask, any };
}

/**
 * The whole derivation: painted alpha in, height field out. Returns null when the layer is
 * empty, so the caller can leave the existing field alone rather than flattening it.
 */
export function bevelFieldFromAlpha(
    pixels: Uint8Array | Float32Array,
    w: number,
    h: number,
    opts: BevelOptions,
): Float32Array | null {
    if (!(w > 0) || !(h > 0) || !(opts.depth > 0)) return null;
    const { mask, any } = alphaMask(pixels, w, h, opts.threshold);
    if (!any) return null;
    const dist = distanceTransform(mask, w, h);
    const field = heightField(dist, opts.depth);
    // Radius scales with the canvas so the softness slider means the same thing on a phone
    // sketch and on a print-size document.
    const radius = Math.max(1, Math.round(Math.min(w, h) * 0.01 * (1 + opts.softness * 6)));
    return blurField(field, w, h, radius);
}
