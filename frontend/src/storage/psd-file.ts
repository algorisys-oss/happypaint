/**
 * psd-file — shared PSD constants and the guide mapping. Reading and writing
 * PSD / PSB files is `storage/psd/` (our own container code, phase 2 of
 * docs/psd-parity-spec.md).
 */

export const PSD_MIME = 'image/vnd.adobe.photoshop';
export const PSD_EXT = '.psd';

/** A Photoshop guide: horizontal at y = location, or vertical at x. */
export interface PsdGuide {
  location: number;
  direction: 'horizontal' | 'vertical';
}

/** Our guides (a point + an angle in radians) → Photoshop's. Only horizontal
 *  and vertical ones exist there; angled guides are left out. */
export function guidesToPsd(lines: { x: number; y: number; angle: number }[]): PsdGuide[] {
  const out: PsdGuide[] = [];
  for (const g of lines) {
    const a = ((g.angle % Math.PI) + Math.PI) % Math.PI;
    if (Math.abs(a) < 1e-6 || Math.abs(a - Math.PI) < 1e-6) out.push({ location: g.y, direction: 'horizontal' });
    else if (Math.abs(a - Math.PI / 2) < 1e-6) out.push({ location: g.x, direction: 'vertical' });
  }
  return out;
}

/** Photoshop's guides → ours (horizontal = angle 0, vertical = angle π/2). */
export function guidesFromPsd(guides: PsdGuide[] | undefined): { id: string; x: number; y: number; angle: number }[] {
  return (guides ?? []).map((g) =>
    g.direction === 'horizontal'
      ? { id: crypto.randomUUID(), x: 0, y: g.location, angle: 0 }
      : { id: crypto.randomUUID(), x: g.location, y: 0, angle: Math.PI / 2 },
  );
}
