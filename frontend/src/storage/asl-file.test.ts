import { describe, expect, test } from 'bun:test';
import { defaultEffect, type BevelEffect, type LayerStyles, type ShadowEffect } from '../engine/styles/layer-styles';
import { stylesToPsd } from './psd-effects';
import { readAsl } from './asl-file';

/**
 * .asl import. The framing below is the one Photoshop writes (checked against
 * Photoshop-made libraries from Krita's test data, which aren't ours to
 * commit); the effect descriptors are written by ag-psd's own descriptor
 * writer, the same code that writes them into PSDs.
 */
async function aslOf(styles: { name: string; styles: LayerStyles }[], patterns = new Uint8Array(0)): Promise<ArrayBuffer> {
  const W = await import('ag-psd/dist/psdWriter');
  const D = await import('ag-psd/dist/descriptor');
  const w = W.createWriter();
  W.writeUint16(w, 2);
  W.writeSignature(w, '8BSL');
  W.writeUint16(w, 3);
  W.writeUint32(w, patterns.length);
  W.writeBytes(w, patterns);
  W.writeUint32(w, styles.length);
  for (const s of styles) {
    W.writeSection(w, 4, () => {
      D.writeVersionAndDescriptor(w, '', 'null', { 'Nm  ': s.name, Idnt: 'x' });
      D.writeVersionAndDescriptor(w, '', 'Styl', { Lefx: D.serializeEffects(stylesToPsd(s.styles)!, false, true) });
    }, true);
  }
  return W.getWriterBuffer(w);
}

describe('.asl import', () => {
  test('every style comes in by name, with its effects and settings', async () => {
    const outline: LayerStyles = { fillOpacity: 1, effects: [{ ...defaultEffect('stroke'), size: 5, color: '#123456' }] };
    const fancy: LayerStyles = {
      fillOpacity: 1,
      effects: [
        { ...(defaultEffect('bevel') as BevelEffect), size: 7, useGlobalLight: false, angle: 60 },
        { ...(defaultEffect('drop-shadow') as ShadowEffect), distance: 9, useGlobalLight: false, angle: 135 },
        { ...(defaultEffect('drop-shadow') as ShadowEffect), distance: 20, useGlobalLight: false, angle: 135 },
      ],
    };
    // A patterns block in front must be skipped, not misread.
    const lib = await readAsl(await aslOf([{ name: 'Outline', styles: outline }, { name: 'Fancy', styles: fancy }], new Uint8Array(37)));
    expect(lib.map((s) => s.name)).toEqual(['Outline', 'Fancy']);
    expect(lib[0].styles.effects[0]).toMatchObject({ kind: 'stroke', size: 5, color: '#123456' });
    expect(lib[1].styles.effects.map((e) => e.kind)).toEqual(['bevel', 'drop-shadow', 'drop-shadow']);
    expect((lib[1].styles.effects[2] as ShadowEffect).distance).toBe(20);
  });

  test("a file that isn't a style library is refused", async () => {
    await expect(readAsl(new Uint8Array(16).buffer)).rejects.toThrow('Not a Photoshop style library');
  });
});
