import type { LayerStyles } from '../engine/styles/layer-styles';
import { psdToStyles } from './psd-effects';

/**
 * Photoshop style libraries (.asl) → our saved styles. Import only: an .asl
 * writer is possible, but Photoshop is the only judge of one and can't be run
 * here, so none ships until it can be checked.
 *
 * The file is a thin wrapper round the same effects descriptor a PSD layer
 * carries, so the descriptor reading and writing is ag-psd's, and the effect
 * mapping is psd-effects.ts. The wrapper (checked against Photoshop-made
 * .asl files):
 *
 *   u16 2 · "8BSL" · u16 3 · u32 patternsLength · patterns… · u32 styleCount
 *   per style: u32 length (incl. padding to 4) ·
 *     descriptor v16 class 'null' { 'Nm  ': name, Idnt: uuid } ·
 *     descriptor v16 class 'Styl' { documentMode, Lefx: effects, blendOptions }
 *
 * The patterns block is skipped (our Pattern Overlay uses built-in tiles), so
 * pattern-based effects come in without their pattern, as from a PSD.
 * ag-psd is loaded lazily, as for PSD files.
 */

export const ASL_EXT = '.asl';

export interface NamedStyle {
  name: string;
  styles: LayerStyles;
}

/** The styles in a Photoshop .asl file. Styles with no effect we can draw are
 *  left out. Throws on a file that isn't an .asl. */
export async function readAsl(buffer: ArrayBuffer): Promise<NamedStyle[]> {
  const R = await import('ag-psd/dist/psdReader');
  const D = await import('ag-psd/dist/descriptor');
  const r = R.createReader(buffer);
  const version = R.readUint16(r);
  const sig = R.readSignature(r);
  if (sig !== '8BSL' || version !== 2) throw new Error('Not a Photoshop style library (.asl)');
  R.readUint16(r); // patterns version
  R.skipBytes(r, R.readUint32(r)); // the patterns
  const count = R.readUint32(r);
  const out: NamedStyle[] = [];
  for (let i = 0; i < count; i++) {
    const length = R.readUint32(r);
    const start = r.offset;
    try {
      const head = D.readVersionAndDescriptor(r, true) as Record<string, unknown>;
      const body = D.readVersionAndDescriptor(r, true) as Record<string, unknown>;
      const fx = body.Lefx ? D.parseEffects(body.Lefx as never, false) : undefined;
      const styles = psdToStyles(fx, fillOpacityOf(body.blendOptions), { width: 1, height: 1 });
      const name = typeof head['Nm  '] === 'string' && head['Nm  '].trim() ? head['Nm  '].trim() : `Style ${i + 1}`;
      if (styles) out.push({ name, styles });
    } catch {
      // One unreadable style shouldn't cost the rest of the library.
    }
    r.offset = start + length;
  }
  return out;
}

/** Photoshop's Fill Opacity in a style's blend options, when it's there. */
function fillOpacityOf(blend: unknown): number | undefined {
  if (!blend || typeof blend !== 'object') return undefined;
  const b = blend as Record<string, unknown>;
  const v = (b.fillOpacity ?? b.FlOp) as { value?: number } | number | undefined;
  const n = typeof v === 'number' ? v : v?.value;
  return typeof n === 'number' && Number.isFinite(n) ? n / 100 : undefined;
}
