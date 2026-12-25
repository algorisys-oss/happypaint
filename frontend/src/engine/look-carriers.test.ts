import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOOK_META_FIELDS, lookMetaOf, type LookNodeMeta } from './look-meta';

/**
 * Mask density / feather and Blend If (PSD parity 3e) ride every carrier a
 * layer passes through — IndexedDB, `.happypaint`, recordings, duplicate,
 * import, the editor's load. Same structural rule as label-carriers: every
 * LAYER branch that spreads `labelMetaOf` spreads `lookMetaOf` too. A group
 * branch (it spreads `panelMetaOf` within a few lines) is exempt — groups
 * carry no mask. Run with `bun run test`.
 */

const src = (rel: string) => readFileSync(join(import.meta.dir, '..', rel), 'utf8');
const FILES = [
  'engine/paint-engine.ts',
  'storage/happypaint-file.ts',
  'storage/import-document.ts',
  'storage/recording-file.ts',
  'storage/recording-replay.ts',
  'storage/decode-stored-node.ts',
];

describe('every layer carrier spreads lookMetaOf', () => {
  for (const file of FILES) {
    test(file, () => {
      const lines = src(file).split('\n');
      let layerBranches = 0;
      lines.forEach((line, i) => {
        if (!line.includes('labelMetaOf(') || line.includes('import ')) return;
        const near = lines.slice(Math.max(0, i - 3), i + 1).join('\n');
        // A group branch spreads panelMetaOf nearby; a shared branch (both
        // kinds, editor.tsx) spreads both and must carry lookMetaOf as well.
        if (near.includes('panelMetaOf(') && !line.includes('lookMetaOf(')) return;
        layerBranches++;
        expect(`${file}:${i + 1} ${line.trim()}`).toContain('lookMetaOf(');
      });
      expect(layerBranches).toBeGreaterThan(0);
    });
  }

  test('stored → file copies each look field', () => {
    const s = src('storage/stored-to-file.ts');
    for (const f of LOOK_META_FIELDS) expect(s).toContain(`out.${f} = node.${f}`);
  });

  test('restore puts them back on the engine layer', () => {
    expect(src('engine/paint-engine.ts')).toContain('Object.assign(layer, lookMetaOf(s));');
  });
});

describe('Merge Down bakes a layer as it shows (v0.202.0)', () => {
  test('both branches go through drawWithLayerLook, at document resolution', () => {
    const engine = src('engine/paint-engine.ts');
    const merge = engine.slice(engine.indexOf('  mergeDown(id: string): void {'), engine.indexOf('destroyLayer(this.gl, upper);'));
    expect(merge.match(/drawWithLayerLook\(lower\.framebuffer/g)?.length).toBe(2);
    expect(merge).not.toContain('drawTextureOnto(');
    const comp = src('engine/compositor.ts');
    const look = comp.slice(comp.indexOf('drawWithLayerLook(framebuffer'), comp.indexOf('drawTextureOnto(\n'));
    expect(look).toContain('this.ensureScratches(doc);');
    expect(look).toContain('this.currentSS = 1;');
  });
});

describe('lookMetaOf', () => {
  test('neutral values stay absent (an untouched document serializes as before)', () => {
    expect(lookMetaOf({})).toEqual({});
    expect(lookMetaOf({ maskDensity: 1, maskFeather: 0, blendIf: [{ src: [0, 0, 255, 255], dst: [0, 0, 255, 255] }] })).toEqual({});
  });

  test('set values come through; blendIf and the vector mask are deep copies', () => {
    const n: LookNodeMeta = {
      maskDensity: 0.5,
      maskFeather: 4,
      blendIf: [{ src: [0, 0, 200, 240], dst: [0, 0, 255, 255] }],
      vectorMask: { paths: [{ op: 'combine', rule: 'non-zero', knots: [[1, 2, 3, 4, 5, 6]] }] },
      knockout: 'deep',
      panelBorder: true,
    };
    const out = lookMetaOf(n);
    expect(out).toEqual(n);
    out.blendIf![0].src[2] = 1;
    out.vectorMask!.paths[0].knots[0][0] = 99;
    expect(n.blendIf![0].src[2]).toBe(200);
    expect(n.vectorMask!.paths[0].knots[0][0]).toBe(1);
    expect(Object.keys(out).sort()).toEqual([...LOOK_META_FIELDS].sort());
  });
});
