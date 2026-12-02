import type { PathGradient, PathSpec } from '../engine/stroke/bezier-path';
import { linearStops } from '../engine/vector/gradient';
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
 * Pure: the caller hands in data URLs for the pixels (see `paint-canvas`).
 */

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
  | (SvgBase & { kind: 'vector'; specs: PathSpec[] })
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
 * One path object as an SVG `<path>` (fill under stroke, as drawn), or ''.
 * `defineGradient` puts a gradient into the file's `<defs>` and returns its
 * id; without it a gradient fill goes out as its first colour.
 */
export function pathElement(spec: PathSpec, defineGradient?: (g: PathGradient) => string): string {
  const d = subpathsToSvgD(spec.subpaths);
  if (!d) return '';
  const a: string[] = [`d="${d}"`];
  const closed = spec.subpaths.some((s) => s.closed && s.anchors.length >= 3);
  if (spec.fill && spec.fill.opacity > 0 && closed) {
    const g = spec.fill.gradient;
    a.push(g && defineGradient ? `fill="url(#${defineGradient(g)})"` : `fill="${hexColor(spec.fill.color)}"`, 'fill-rule="evenodd"');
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

/**
 * The whole SVG document. Layers are listed bottom to top in `nodes` (paint
 * order), like the engine's layer list.
 */
export function buildSvg(doc: { width: number; height: number; nodes: SvgNode[] }): string {
  const defs: string[] = [];
  let maskN = 0;
  let layerN = 0;
  let gradN = 0;
  const defineGradient = (g: PathGradient): string => {
    const id = `gradient${++gradN}`;
    defs.push(gradientElement(id, g));
    return id;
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
        return wrap(n, () => n.specs.map((sp) => pathElement(sp, defineGradient)).join(''));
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
