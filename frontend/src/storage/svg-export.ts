import { hasWidths, widthStrokeAsFill } from '../engine/vector/stroke-width';
import { shadowOf, withoutShadow, type ShadowEffect } from '../engine/vector/effects';
import { anyArt, anyHeads, hasAppearance, paintsOf } from '../engine/vector/appearance';
import { paintGroups } from '../engine/vector/arrowheads';
import { jumpedShapes } from '../engine/vector/connector-jumps';
import { geometryOf } from '../engine/vector/live-corners';
import { affinePathSpec, type Affine, type PathGradient, type PathPattern, type PathSpec } from '../engine/stroke/bezier-path';
import { clipInfo, flattenIds, hasGroups, type VectorNode } from '../engine/vector/vector-tree';
import { clipLookup, isolatesShape, vectorSpecBounds, withoutShapeLook } from '../engine/vector/vector-paths';
import { invertAffine, linearStops } from '../engine/vector/gradient';
import { hasPattern, patternArt } from '../engine/vector/pattern-fill';
import { fieldImage, hasField } from '../engine/vector/color-field';
import { geometryBox } from '../engine/vector/selection-transform';
import { DEFAULT_CAP, DEFAULT_JOIN, DEFAULT_MITER_LIMIT, isPlainStroke, subpathsToSvgD } from '../engine/vector/vector-paths';

/**
 * svg-export — the drawing as an SVG file (docs/pro-vector-roadmap.md, I/O).
 *
 * Vector layers drawn only with fills and plain strokes go out as real
 * `<path>`s: the same commands the canvas draws (`subpathsToSvgD`), with fill,
 * the even-odd rule, stroke width, caps, joins, miter limit and dashes — so
 * Illustrator and Inkscape open them as editable shapes. Every other layer
 * (paint, text, a vector layer with brush strokes, a baked fill) goes out as
 * its pixels: a PNG `<image>` at its own bounds, so the file still looks like
 * the drawing. Groups, opacity, blend modes (CSS `mix-blend-mode`), hidden
 * layers and layer masks (an SVG luminance `<mask>`) carry over. Each layer
 * and group is an Inkscape layer, so they open as layers there.
 *
 * Symbols (v0.228.7) go out as `<symbol>`s in `<defs>`, one per symbol, and
 * each instance as a `<use>` with its placement — Illustrator and Inkscape
 * open them as symbols. An instance goes out as plain paths instead when it
 * would not draw the same as a `<use>`: its parts were edited away from the
 * symbol, it is stretched unevenly (SVG would stretch its stroke too), or its
 * parts are not next to each other in the stacking order.
 *
 * Pure: the caller hands in data URLs for the pixels (see `paint-canvas`).
 */

/** Rotation, uniform scale and mirroring only: stroke widths scale evenly. */
function isSimilarity(t: Affine): boolean {
  const sx = t.a * t.a + t.b * t.b;
  const sy = t.c * t.c + t.d * t.d;
  return sx > 1e-12 && Math.abs(sx - sy) < 1e-9 * Math.max(1, sx) && Math.abs(t.a * t.c + t.b * t.d) < 1e-9 * Math.max(1, sx);
}

/** Two masters the same to within float noise (rounded JSON). */
function sameMaster(a: readonly PathSpec[], b: readonly PathSpec[]): boolean {
  const norm = (v: readonly PathSpec[]) =>
    JSON.stringify(v.map((p) => ({ ...p, symbol: undefined, id: undefined })), (_k, x) => (typeof x === 'number' ? Math.round(x * 1e4) / 1e4 : x));
  return norm(a) === norm(b);
}

interface SvgBase {
  name: string;
  visible: boolean;
  opacity: number;
  blendMode?: string;
  /** Full-canvas grayscale mask as a PNG data URL (white shows). */
  maskHref?: string;
}
export type SvgNode =
  | (SvgBase & { kind: 'group'; children: SvgNode[] })
  | (SvgBase & { kind: 'vector'; specs: PathSpec[]; tree?: VectorNode[] })
  | (SvgBase & { kind: 'image'; x: number; y: number; width: number; height: number; href: string })
  /** A layer with nothing SVG can show (an adjustment layer, an empty layer). */
  | (SvgBase & { kind: 'empty' });

/** Our blend modes that CSS `mix-blend-mode` has under the same meaning. */
const CSS_BLEND: Record<string, string> = {
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  darken: 'darken',
  lighten: 'lighten',
  'color-dodge': 'color-dodge',
  'color-burn': 'color-burn',
  'hard-light': 'hard-light',
  'soft-light': 'soft-light',
  difference: 'difference',
  exclusion: 'exclusion',
  hue: 'hue',
  saturation: 'saturation',
  color: 'color',
  luminosity: 'luminosity',
};

/** XML-escape text for an attribute or element body. */
export function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/** `#rrggbb` from straight sRGB 0..1. */
export function hexColor(c: readonly [number, number, number]): string {
  return '#' + c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');
}

const num = (v: number) => String(Number(v.toFixed(3)));
const num6 = (v: number) => String(Number(v.toFixed(6)));

/** Can this vector layer go out as real paths? Only fills and plain strokes
 *  can: a brush stroke is texture, which only its pixels carry. */
export function exportsAsPaths(specs: readonly PathSpec[]): boolean {
  return specs.every((s) => !s.stroke || isPlainStroke(s.stroke));
}

/**
 * A gradient as an SVG `<linearGradient>` / `<radialGradient>`: drawn in user
 * space with our transform as its gradientTransform, so it matches exactly
 * (linear (0,0)→(1,0), radial the unit circle — `PathGradient`).
 */
export function gradientElement(id: string, g: PathGradient): string {
  const m = g.transform;
  const head =
    g.kind === 'linear'
      ? `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="1" y2="0"`
      : `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1"${g.focal ? ` fx="${num6(g.focal.x)}" fy="${num6(g.focal.y)}"` : ''}`;
  const spread = g.spread && g.spread !== 'pad' ? ` spreadMethod="${g.spread}"` : '';
  // Full precision for the matrix: its scale is the gradient's length.
  const mat = [m.a, m.b, m.c, m.d, m.e, m.f].map((v) => String(Number(v.toFixed(6)))).join(' ');
  const stops = linearStops(g.stops)
    .map((st) => `<stop offset="${num(st.offset)}" stop-color="${hexColor(st.color)}"${st.opacity < 1 ? ` stop-opacity="${num(st.opacity)}"` : ''}/>`)
    .join('');
  return `${head}${spread} gradientTransform="matrix(${mat})">${stops}</${g.kind === 'linear' ? 'linearGradient' : 'radialGradient'}>`;
}

/**
 * Puts a gradient into the file's `<defs>` and returns its id. Its optional
 * `pattern` does the same for a pattern fill (v0.266.0); riding on this
 * callback, it reaches every nested part that can take a gradient.
 */
export type DefineGradient = ((g: PathGradient) => string) & {
  pattern?: (p: PathPattern, color: readonly number[]) => string;
  /** A freeform gradient or mesh fill (v0.268.0) over the shape's box. */
  field?: (spec: PathSpec) => string | null;
};

/** Longest side, in pixels, of the image a colour field is exported as. */
const FIELD_EXPORT_MAX = 2048;

/**
 * A freeform gradient or mesh as an SVG `<pattern>` holding one image of
 * the field over the shape's box (v0.268.0). SVG 2's mesh gradients never
 * reached the browsers, so this is the form every viewer draws; the path's
 * own outline cuts it. Null when there is no canvas to make the image.
 */
export function fieldPatternElement(id: string, spec: PathSpec): string | null {
  const f = spec.fill;
  const box = geometryBox([spec]);
  if (!hasField(f) || !box || box.width <= 0 || box.height <= 0 || typeof document === 'undefined') return null;
  const k = Math.min(1, FIELD_EXPORT_MAX / Math.max(box.width, box.height));
  const w = Math.max(1, Math.round(box.width * k));
  const h = Math.max(1, Math.round(box.height * k));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const img = fieldImage(f.field, box, w, h, [f.color[0], f.color[1], f.color[2], 1]);
  const data = ctx.createImageData(w, h);
  for (let i = 0; i < img.length; i++) data.data[i] = Math.round(Math.max(0, Math.min(1, img[i])) * 255);
  ctx.putImageData(data, 0, 0);
  const href = canvas.toDataURL('image/png');
  const [x, y, bw, bh] = [box.x, box.y, box.width, box.height].map(num6);
  return `<pattern id="${id}" patternUnits="userSpaceOnUse" x="${x}" y="${y}" width="${bw}" height="${bh}"><image href="${href}" x="${x}" y="${y}" width="${bw}" height="${bh}" preserveAspectRatio="none"/></pattern>`;
}

/**
 * A pattern fill as an SVG `<pattern>` (v0.266.0): one cell in user space,
 * our transform as its patternTransform, the tile's shapes inside it. SVG
 * clips each tile to its cell, as we draw it.
 */
export function patternElement(id: string, p: PathPattern, color: readonly number[], defineGradient?: DefineGradient): string {
  const m = p.transform;
  const mat = [m.a, m.b, m.c, m.d, m.e, m.f].map(num6).join(' ');
  const body = patternArt(p, color)
    .map((s) => pathElement(s, defineGradient))
    .join('');
  return `<pattern id="${id}" inkscape:label="${escapeXml(p.name)}" patternUnits="userSpaceOnUse" x="0" y="0" width="${num6(p.w)}" height="${num6(p.h)}" patternTransform="matrix(${mat})">${body}</pattern>`;
}

/**
 * One path object as an SVG `<path>` (fill under stroke, as drawn), or ''.
 * `defineGradient` puts a gradient into the file's `<defs>` and returns its
 * id; without it a gradient fill goes out as its first colour (and a
 * pattern fill, without its `pattern`, likewise).
 */
export function pathElement(spec: PathSpec, defineGradient?: DefineGradient, defineFilter?: DefineFilter): string {
  // The shape's own opacity and blend mode (v0.260.0): a group around it, so
  // its parts fade and blend as one.
  if (isolatesShape(spec)) {
    const inner = pathElement(withoutShapeLook(spec), defineGradient, defineFilter);
    if (!inner) return '';
    const a: string[] = [];
    if (spec.opacity !== undefined && spec.opacity < 1) a.push(`opacity="${num(Math.max(0, spec.opacity))}"`);
    const blend = spec.blend ? CSS_BLEND[spec.blend] : undefined;
    if (blend) a.push(`style="mix-blend-mode:${blend}"`);
    return a.length ? `<g ${a.join(' ')}>${inner}</g>` : inner;
  }
  // A drop shadow (v0.251.0): the shape in a group with an feDropShadow
  // filter. Without `defineFilter` (no <defs> to put it in) it is left out.
  const sh = shadowOf(spec);
  if (sh || spec.effects?.some((e) => e.kind === 'shadow')) {
    const inner = pathElement(withoutShadow(spec), defineGradient);
    if (!inner || !sh || !defineFilter) return inner;
    const b = vectorSpecBounds(spec);
    return b ? `<g filter="url(#${defineFilter(sh, b)})">${inner}</g>` : inner;
  }
  // An appearance stack (v0.250.0): one element per paint, bottom first, in
  // a group so the shape stays one object in an editor.
  // Arrowheads (v0.254.0) likewise: the line cut back, then the heads filled.
  // A brush stroke (v0.265.0): its art shapes.
  if (hasAppearance(spec) || anyHeads(spec) || anyArt(spec)) {
    // A translucent line and its heads as one group (`paintGroups`), so
    // their overlap does not show darker.
    const inner = paintGroups(paintsOf(spec))
      .map((g) => ('part' in g ? pathElement(g.part, defineGradient) : `<g opacity="${num(g.opacity)}">${g.group.map((p) => pathElement(p, defineGradient)).join('')}</g>`))
      .join('');
    return inner ? `<g>${inner}</g>` : '';
  }
  // A width profile (v0.248.0) goes out as its outline, filled: SVG strokes
  // are one width.
  if (hasWidths(spec.stroke)) {
    const under = spec.fill ? pathElement({ ...spec, stroke: undefined }, defineGradient) : '';
    const band = widthStrokeAsFill(spec);
    return under + (band ? pathElement(band) : '');
  }
  // Live corners go out as the rounded outline (SVG has no per-corner radius).
  const geom = geometryOf(spec);
  const d = subpathsToSvgD(geom);
  if (!d) return '';
  const a: string[] = [`d="${d}"`];
  const closed = geom.some((s) => s.closed && s.anchors.length >= 3);
  if (spec.fill && spec.fill.opacity > 0 && closed) {
    const g = spec.fill.gradient;
    const f = spec.fill;
    const fid = hasField(f) ? (defineGradient?.field?.(spec) ?? null) : null;
    const paint = fid ? `url(#${fid})` : hasPattern(f) && defineGradient?.pattern ? `url(#${defineGradient.pattern(f.pattern, f.color)})` : g && defineGradient ? `url(#${defineGradient(g)})` : hexColor(f.color);
    a.push(`fill="${paint}"`, `fill-rule="${spec.fillRule ?? 'evenodd'}"`);
    if (spec.fill.opacity < 1) a.push(`fill-opacity="${num(spec.fill.opacity)}"`);
  } else a.push('fill="none"');
  const s = spec.stroke;
  if (s && isPlainStroke(s) && s.size > 0 && s.opacity > 0) {
    a.push(`stroke="${hexColor(s.color)}"`, `stroke-width="${num(s.size)}"`);
    if (s.opacity < 1) a.push(`stroke-opacity="${num(s.opacity)}"`);
    a.push(`stroke-linecap="${s.cap ?? DEFAULT_CAP}"`, `stroke-linejoin="${s.join ?? DEFAULT_JOIN}"`);
    const ml = s.miterLimit ?? DEFAULT_MITER_LIMIT;
    if ((s.join ?? DEFAULT_JOIN) === 'miter' && ml !== DEFAULT_MITER_LIMIT) a.push(`stroke-miterlimit="${num(ml)}"`);
    if (s.dash && s.dash.length && s.dash.some((v) => v > 0)) a.push(`stroke-dasharray="${s.dash.map(num).join(' ')}"`);
  }
  return `<path ${a.join(' ')}/>`;
}

/** Puts a drop-shadow filter covering `area` into `<defs>`; returns its id. */
export type DefineFilter = (sh: ShadowEffect, area: { x: number; y: number; width: number; height: number }) => string;

/** An `feDropShadow` filter (canvas shadowBlur b is a Gaussian of σ = b/2). */
export function shadowFilterElement(id: string, sh: ShadowEffect, area: { x: number; y: number; width: number; height: number }): string {
  return (
    `<filter id="${id}" filterUnits="userSpaceOnUse" x="${num(area.x)}" y="${num(area.y)}" width="${num(area.width)}" height="${num(area.height)}" color-interpolation-filters="sRGB">` +
    `<feDropShadow dx="${num(sh.dx)}" dy="${num(sh.dy)}" stdDeviation="${num(Math.max(0, sh.blur) / 2)}" flood-color="${hexColor(sh.color)}" flood-opacity="${num(sh.opacity)}"/></filter>`
  );
}

/**
 * The whole SVG document. Layers are listed bottom to top in `nodes` (paint
 * order), like the engine's layer list.
 */
export function buildSvg(doc: { width: number; height: number; nodes: SvgNode[] }): string {
  const defs: string[] = [];
  let maskN = 0;
  let layerN = 0;
  let gradN = 0;
  const defineGradient: DefineGradient = (g: PathGradient): string => {
    const id = `gradient${++gradN}`;
    defs.push(gradientElement(id, g));
    return id;
  };
  let patN = 0;
  defineGradient.pattern = (p, color) => {
    const id = `pattern${++patN}`;
    // Its gradients go into <defs> first (pushed while it is written).
    const el = patternElement(id, p, color, defineGradient);
    defs.push(el);
    return id;
  };
  let fieldN = 0;
  defineGradient.field = (spec) => {
    const id = `field${++fieldN}`;
    const el = fieldPatternElement(id, spec);
    if (!el) return null;
    defs.push(el);
    return id;
  };
  let filterN = 0;
  const defineFilter: DefineFilter = (sh, area) => {
    const id = `shadow${++filterN}`;
    defs.push(shadowFilterElement(id, sh, area));
    return id;
  };
  // Symbols: the <symbol> made for each symbol id, with the master it holds.
  const symbolDefs = new Map<string, { svgId: string; master: PathSpec[] }>();
  let symN = 0;
  /** The `<use>` for one instance (its parts, in order), or null for plain paths. */
  const useFor = (parts: PathSpec[]): string | null => {
    const link = parts[0].symbol!;
    const t = link.transform;
    if (!isSimilarity(t)) return null;
    const inv = invertAffine(t);
    if (!inv) return null;
    const master = parts.map((p) => affinePathSpec(JSON.parse(JSON.stringify(p)) as PathSpec, inv));
    let def = symbolDefs.get(link.id);
    if (!def) {
      const svgId = `symbol${++symN}`;
      defs.push(
        `<symbol id="${svgId}" inkscape:label="${escapeXml(link.name)}" overflow="visible">` +
          master.map((p) => pathElement(p, defineGradient)).join('') +
          `</symbol>`,
      );
      symbolDefs.set(link.id, (def = { svgId, master }));
    } else if (!sameMaster(def.master, master)) return null;
    return `<use href="#${def.svgId}" transform="matrix(${[t.a, t.b, t.c, t.d, t.e, t.f].map(num6).join(' ')})"/>`;
  };
  // Clipping masks: each clip path once, as a <clipPath> with its own rule.
  let clipN = 0;
  const clipDefs = new Map<PathSpec, string>();
  const clipRef = (c: PathSpec): string => {
    let id = clipDefs.get(c);
    if (!id) {
      id = `clip${++clipN}`;
      const d = /\sd="([^"]*)"/.exec(pathElement({ ...c, fill: { color: [0, 0, 0], opacity: 1 }, stroke: undefined }))?.[1] ?? '';
      defs.push(`<clipPath id="${id}" clipPathUnits="userSpaceOnUse"><path d="${d}" clip-rule="${c.fillRule ?? 'evenodd'}"/></clipPath>`);
      clipDefs.set(c, id);
    }
    return id;
  };
  /** A vector layer's objects: runs of one instance's parts become a `<use>`;
   *  with clipping masks, each clipped shape sits inside its clip paths. */
  const vectorBody = (specs: PathSpec[], tree?: VectorNode[]): string => {
    const clips = clipLookup(clipInfo(tree), specs);
    // Line jumps (v0.255.0): a connector that jumps is written as its jumped copy.
    const jumped = jumpedShapes(specs);
    if (clips || hasGroups(tree)) {
      // Groups as named <g>s (v0.240.0), so Illustrator / Inkscape — and our
      // own import — get the structure back; clipped shapes sit inside their
      // clip paths, and a clip path itself is not drawn.
      const byId = new Map(specs.map((p) => [p.id ?? '', p]));
      // `done`: clip paths an enclosing <g clip-path> already applies.
      const shapeEl = (spec: PathSpec, done: ReadonlySet<PathSpec> = new Set()): string => {
        if (clips?.skips(spec)) return '';
        let el = pathElement(jumped.get(spec) ?? spec, defineGradient, defineFilter);
        for (const c of [...(clips?.clipsOf(spec) ?? [])].reverse()) if (!done.has(c)) el = `<g clip-path="url(#${clipRef(c)})">${el}</g>`;
        return el;
      };
      const render = (nodes: readonly VectorNode[], done: ReadonlySet<PathSpec>): string =>
        nodes
          .map((n) => {
            if (n.kind === 'shape') {
              const spec = byId.get(n.id);
              return spec ? shapeEl(spec, done) : '';
            }
            const label = `inkscape:label="${escapeXml(n.group.name)}"`;
            const top = n.children[n.children.length - 1];
            const clip = n.group.clip && top?.kind === 'shape' ? byId.get(top.id) : undefined;
            // A clipping mask: one <g clip-path> around its members (as
            // Illustrator writes it), so an import gets one mask back.
            if (clip) return `<g ${label} clip-path="url(#${clipRef(clip)})">${render(n.children.slice(0, -1), new Set([...done, clip]))}</g>`;
            return `<g ${label}>${render(n.children, done)}</g>`;
          })
          .join('');
      // Shapes the tree does not name (none, normally) still go out, on top.
      const named = new Set(flattenIds(tree ?? []));
      return render(tree ?? [], new Set()) + specs.filter((p) => !p.id || !named.has(p.id)).map((p) => shapeEl(p)).join('');
    }
    const out: string[] = [];
    for (let i = 0; i < specs.length; ) {
      const link = specs[i].symbol;
      if (link) {
        let j = i;
        while (j < specs.length && specs[j].symbol?.id === link.id && specs[j].symbol?.instance === link.instance) j++;
        // The run must be the whole instance (no part elsewhere on the layer).
        const whole = !specs.some((p, k) => (k < i || k >= j) && p.symbol?.id === link.id && p.symbol?.instance === link.instance);
        const use = whole ? useFor(specs.slice(i, j)) : null;
        if (use) {
          out.push(use);
          i = j;
          continue;
        }
      }
      out.push(pathElement(jumped.get(specs[i]) ?? specs[i], defineGradient, defineFilter));
      i++;
    }
    return out.join('');
  };
  // `inner` is a thunk so a group is numbered before its children (ids in
  // document order).
  const wrap = (n: SvgBase, inner: () => string): string => {
    const a: string[] = [
      `id="layer${++layerN}"`,
      'inkscape:groupmode="layer"',
      `inkscape:label="${escapeXml(n.name)}"`,
    ];
    if (n.opacity < 1) a.push(`opacity="${num(Math.max(0, n.opacity))}"`);
    const style: string[] = [];
    if (!n.visible) style.push('display:none');
    const blend = n.blendMode ? CSS_BLEND[n.blendMode] : undefined;
    if (blend) style.push(`mix-blend-mode:${blend}`);
    if (style.length) a.push(`style="${style.join(';')}"`);
    if (n.maskHref) {
      const id = `mask${++maskN}`;
      defs.push(
        `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${doc.width}" height="${doc.height}">` +
          `<image x="0" y="0" width="${doc.width}" height="${doc.height}" href="${n.maskHref}"/></mask>`,
      );
      a.push(`mask="url(#${id})"`);
    }
    return `<g ${a.join(' ')}>${inner()}</g>`;
  };
  const node = (n: SvgNode): string => {
    switch (n.kind) {
      case 'group':
        return wrap(n, () => n.children.map(node).join(''));
      case 'vector':
        return wrap(n, () => vectorBody(n.specs, n.tree));
      case 'image':
        return wrap(n, () => `<image x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" href="${n.href}"/>`);
      default:
        return wrap(n, () => '');
    }
  };
  const body = doc.nodes.map(node).join('\n');
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" ` +
    `width="${doc.width}" height="${doc.height}" viewBox="0 0 ${doc.width} ${doc.height}">\n` +
    (defs.length ? `<defs>${defs.join('')}</defs>\n` : '') +
    body +
    `\n</svg>\n`
  );
}
