import type { PathSpec } from '../stroke/bezier-path';

/** What a shape is called in the Layers panel and the timeline. */
export function shapeLabel(spec: PathSpec | undefined): string {
  if (!spec) return 'Path';
  if (spec.symbol) return spec.symbol.name;
  if (spec.subpaths.length > 1) return 'Compound Path';
  return 'Path';
}
