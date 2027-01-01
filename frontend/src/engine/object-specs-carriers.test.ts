import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * "Every carrier of `texts` carries `paths` too" — pinned as a source-level
 * test, the same way `save-safety.test.ts` and `document-identity.test.ts` pin
 * their invariants.
 *
 * The bug: `paths` shipped with the Pen tool in v0.123.0 and was never added to
 * the five places that already handled `texts` — `duplicateLayer`, `mergeDown`,
 * `resizeCanvas`, `scaleImage` and `storage/recording-file.ts`. So duplicating a
 * path layer returned a paint layer wearing its pixels; merging into one left
 * `paths` set over the overwritten pixels, and the next re-rasterize wiped the
 * merge; resize and scale left every anchor at its old coordinates, so the path
 * snapped back the moment it was edited.
 *
 * A behavioural test of the engine sites needs WebGL, and a line-anchored test
 * rots — `paint-engine.ts` moved these functions by up to 113 lines in three
 * days. What actually regressed is a rule about the *code*: an operation that
 * names one spec field must go through `object-specs.ts`, which names them all.
 * That is what this asserts, so a sixth carrier — or a third object kind —
 * cannot quietly repeat it.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const read = (rel: string) => readFileSync(join(import.meta.dir, '..', rel), 'utf8');

/** Body of a top-level method/function, from its signature to the matching brace. */
function methodBody(src: string, name: string): string {
  const start = src.search(new RegExp(`^  (?:private |async )*${name}\\(`, 'm'));
  expect(start).toBeGreaterThan(-1);
  const end = src.indexOf('\n  }\n', start);
  expect(end).toBeGreaterThan(start);
  return src.slice(start, end);
}

describe('object-spec carriers', () => {
  const engine = read('engine/paint-engine.ts');

  /**
   * The four layer operations that reframe, copy or destroy a layer's identity.
   * Each one used to name `texts` by hand; none may name it by hand again.
   */
  /** Duplicate copies a layer's properties through `copyLayerProps` /
   *  `copyGroupProps` (shared with pasting a copied layer, round 21), so its
   *  body is read together with theirs. */
  const bodyOf = (name: string) =>
    name === 'duplicateLayer'
      ? methodBody(engine, 'duplicateLayer') + methodBody(engine, 'copyLayerProps') + methodBody(engine, 'copyGroupProps')
      : methodBody(engine, name);

  for (const name of ['duplicateLayer', 'mergeDown', 'resizeCanvas', 'scaleImage']) {
    test(`${name} goes through object-specs instead of naming a field by hand`, () => {
      const body = bodyOf(name);
      // `.texts` / `.paths` / `texts:` are how the old hand-written copies read.
      const handWritten = body.match(/\b(?:layer|lower|upper|source|copy|s|t|n)\.(?:texts|paths)\b|\b(?:texts|paths):/g);
      expect(handWritten ?? []).toEqual([]);
      expect(body).toMatch(/ObjectSpecs\(/);
    });
  }

  /**
   * The general form of the bug. `duplicateLayer` builds its copy by naming
   * fields one at a time, so it drops whatever nobody remembered — and it had
   * dropped three whole groups at once: the object specs, the adjustment recipe
   * (an adjustment layer owns no pixels, so a copy without it is blank), the
   * mask, and the animation metadata (`duplicateFrames` reset every copy's hold
   * to one column). Each was invisible until an artist hit it.
   *
   * `layerMeta` is the canonical "what a layer is" list — it is what the UI is
   * told about a layer. Anything in it that a duplicate could differ on has to
   * be handled, so this pins the two lists against each other.
   */
  test('duplicateLayer carries every field that defines a layer', () => {
    const body = bodyOf('duplicateLayer');
    const handled: Record<string, RegExp> = {
      visible: /copy\.visible =/,
      opacity: /copy\.opacity =/,
      blendMode: /copy\.blendMode =/,
      clipped: /copy\.clipped =/,
      locked: /copy\.locked =/,
      alphaLock: /copy\.alphaLock =/,
      metallic: /copy\.metallic =/,
      inheritAlpha: /copy\.inheritAlpha =/,
      // Grouped carriers — each covers a field set, which is the point of them.
      texts: /setObjectSpecs\(copy,/,
      paths: /setObjectSpecs\(copy,/,
      vectorTree: /setObjectSpecs\(copy,/,
      // Read off the paths and the tree, so it follows them.
      shapeMotion: /setObjectSpecs\(copy,/,
      // Derived from the texts (and this device's fonts), so it follows them.
      missingFont: /setObjectSpecs\(copy,/,
      adjustmentKind: /copy\.adjustmentKind =/,
      adjustmentParams: /copy\.adjustmentParams =/,
      filters: /copy\.filters =/,
      styles: /copy\.styles =/,
      hasMask: /materializeMask\(copy,/,
      maskActive: /copy\.maskActive =/,
      maskEnabled: /copy\.maskEnabled =/,
      holdFrames: /animMetaOf\(source\)/,
      animStart: /animMetaOf\(source\)/,
      animRole: /animMetaOf\(source\)/,
      animMotion: /animMetaOf\(source\)/,
      colorLabel: /labelMetaOf\(source\)/,
      // Groups duplicate too since v0.179.0, so the group-only fields are no
      // longer out of scope — they ride the same one-place carriers.
      animTrack: /Object\.assign\(copy, animMetaOf\(source\), panelMetaOf/,
      children: /groupCopy\.children = source\.children\.map\(/,
      panel: /panelMetaOf\(source\)/,
      collapsed: /labelMetaOf\(source\)/,
    };

    // The list `layerMeta` publishes — everything the rest of the app is told a
    // layer has. Read from the source so a new field cannot be added silently.
    const metaBody = engine.slice(engine.indexOf('const meta = '), engine.indexOf('return this.doc.layers.map(meta)'));
    const fields = [...metaBody.matchAll(/^\s{6}(\w+):/gm)].map((m) => m[1]).filter((f) => f !== 'id' && f !== 'name' && f !== 'kind');

    expect(fields.length).toBeGreaterThan(10);
    const unhandled = fields.filter((f) => !handled[f] || !handled[f].test(body));
    expect(unhandled).toEqual([]);
  });

  test('pasting a copied layer or group uses the same property carriers (round 21)', () => {
    const body = methodBody(engine, 'pasteNode');
    expect(body).toMatch(/this\.copyLayerProps\(layer, c\.props\)/);
    expect(body).toMatch(/this\.copyGroupProps\(group, c\.props\)/);
    expect(body).toMatch(/layer\.maskActive = /);
    expect(body).toMatch(/layer\.maskEnabled = /);
    // And the copy keeps the specs detached from the source layer.
    expect(methodBody(engine, 'copyNode')).toMatch(/setObjectSpecs\(props, cloneObjectSpecs\(node\)\)/);
  });

  test('every object-spec helper the engine imports actually exists', () => {
    // Guards the rename that would otherwise leave the assertion above passing
    // against a helper that no longer means what it did.
    const imported = engine.match(/import \{([^}]*)\} from '\.\/object-specs'/);
    expect(imported).not.toBeNull();
    const module = read('engine/object-specs.ts');
    for (const sym of imported![1].split(',').map((s) => s.trim()).filter(Boolean)) {
      expect(module).toContain(`export function ${sym}`);
    }
  });
});

describe('recording-file carries every object-spec field', () => {
  /**
   * The recording container hand-writes its node fields in three places (the
   * manifest type, the writer, the reader). It carried `texts` in all three and
   * `paths` in none, so a replay of a Pen-tool document lost its paths.
   */
  const rec = read('storage/recording-file.ts');

  test('texts and paths appear the same number of times', () => {
    const texts = rec.match(/\btexts\b/g)?.length ?? 0;
    const paths = rec.match(/\bpaths\b/g)?.length ?? 0;
    expect(texts).toBeGreaterThan(0);
    expect(paths).toBe(texts);
  });

  test('both the writer and the reader copy paths', () => {
    // `toNode` (write) and `toLayer` (read) — a field in one and not the other
    // round-trips to nothing, which is exactly how this class of bug hides.
    expect(rec.match(/texts: n\.texts, paths: n\.paths,/g)?.length).toBe(2);
  });
});

/**
 * The other half of the same rule: a field that *defines* a layer must also be
 * **persisted**. `maskEnabled` is the one that got away — the layer panel has a
 * "Disable mask" toggle, it is undoable, the compositor honours it at four
 * sites and `layerMeta` publishes it, yet it appeared in none of the five
 * storage types, none of the three serializers and not the loader. Disabling a
 * mask and reopening the document silently re-enabled it (fixed v0.173.8).
 *
 * `layerMeta` is the same canonical list used above, for the same reason: it is
 * what the app is told a layer has, so a genuinely new layer property lands
 * there and immediately fails this test until it is stored.
 */
describe('serializeLayer persists every field that defines a layer', () => {
  const engine = read('engine/paint-engine.ts');

  /** Published fields that deliberately are NOT stored, each with its reason. */
  const exempt: Record<string, string> = {
    hasMask: 'derived from maskTexture; persisted as the presence of maskTiles/maskPng',
    shapeMotion: 'read off paths and vectorTree, which are stored with their motion',
    missingFont: 'derived on open from the texts\' fonts and what this device has (R5); never stored',
    maskActive: 'transient editing state (which of layer/mask you are painting), reset on open',
    animTrack: 'groups only — this is the layer branch; the group branch spreads animMetaOf',
    children: 'groups only, by definition',
    panel: 'groups only — the group branches spread panelMetaOf (see panel-carriers.test.ts)',
    collapsed: 'groups only — the group branches spread labelMetaOf (see label-carriers.test.ts)',
  };

  test('every published field is written, or exempt with a reason', () => {
    const body = methodBody(engine, 'serializeLayer');
    const metaBody = engine.slice(engine.indexOf('const meta = '), engine.indexOf('return this.doc.layers.map(meta)'));
    const fields = [...metaBody.matchAll(/^\s{6}(\w+):/gm)]
      .map((m) => m[1])
      .filter((f) => f !== 'id' && f !== 'name' && f !== 'kind');

    expect(fields.length).toBeGreaterThan(10);
    const missing = fields.filter((f) => {
      if (exempt[f]) return false;
      // Written directly, or carried by the animation-meta spread.
      if (new RegExp(`\\b${f}\\b`).test(body)) return false;
      if (['holdFrames', 'animStart', 'animRole', 'animMotion'].includes(f)) return !/animMetaOf\(layer\)/.test(body);
      // Carried by the organisational spread (engine/label-meta.ts).
      return !['colorLabel'].includes(f) || !/labelMetaOf\(layer\)/.test(body);
    });
    expect(missing).toEqual([]);
  });

  test('the exemption list only names fields that actually exist', () => {
    // Stops an exemption outliving the field it excused, which would silently
    // widen the hole this test exists to close.
    const metaBody = engine.slice(engine.indexOf('const meta = '), engine.indexOf('return this.doc.layers.map(meta)'));
    const fields = new Set([...metaBody.matchAll(/^\s{6}(\w+):/gm)].map((m) => m[1]));
    for (const name of Object.keys(exempt)) expect(fields.has(name)).toBe(true);
  });

  test('a disabled mask is stored, and the loader reads it back', () => {
    // Both ends: a writer without a reader round-trips to nothing, which is
    // exactly how this class of bug hides.
    expect(methodBody(engine, 'serializeLayer')).toMatch(/maskEnabled: layer\.maskEnabled/);
    expect(engine).toMatch(/layer\.maskEnabled = s\.maskEnabled/);
  });
});

/**
 * Two more carriers from the same audit, both fixed in v0.173.9.
 *
 * The document-open path built its layers without `id`, so every layer was
 * minted a fresh UUID on open even though ids are stable in storage and
 * `InitialNode.id` documents itself as "preserved on load when present". The
 * visible cost was that the saved workspace's `activeLayerId` could never match
 * again, so that restore silently never fired.
 *
 * The recording container carried a hand-written subset of `FileLayerData` and
 * dropped masks, `metallic`, impasto relief and every animation field — so a
 * replay of a session that began from a masked or metallic document rendered
 * nothing like it. Its *group* branch dropped the animation fields too, the
 * exact bug `animation-meta.ts` was written to prevent.
 */
describe('document open preserves layer ids', () => {
  test('decodeStoredNode carries the stored id through to the engine', () => {
    const editor = read('storage/decode-stored-node.ts');
    const common = editor.slice(editor.indexOf('const common = {'), editor.indexOf('if (n.children)'));
    expect(common).toMatch(/\bid: n\.id\b/);
  });
});

describe('the recording container round-trips a whole layer', () => {
  const recFile = read('storage/recording-file.ts');
  const writer = recFile.slice(recFile.indexOf('export async function encodeRecording'), recFile.indexOf('export async function decodeRecording'));
  const reader = recFile.slice(recFile.indexOf('export async function decodeRecording'));

  /** Fields whose absence changes how a replayed layer LOOKS. */
  const mustRoundTrip = ['metallic', 'maskEnabled', 'mask', 'height'];

  for (const field of mustRoundTrip) {
    test(`${field} is both written and read back`, () => {
      // A field in the writer but not the reader round-trips to nothing, which
      // is exactly how this class of bug hides.
      expect(writer).toMatch(new RegExp(`\\b${field}\\b`));
      expect(reader).toMatch(new RegExp(`\\b${field}\\b`));
    });
  }

  test('animation metadata rides the one-place spread on BOTH node kinds', () => {
    // Four call sites: group + layer, in the writer and in the reader. A group
    // is what a TRACK is, so hand-copying the layer branch alone loses the
    // exposure sheet — the original animation-meta bug, one container over.
    expect(recFile.match(/animMetaOf\(n\)/g)?.length).toBe(4);
    expect(writer.match(/animMetaOf\(n\)/g)?.length).toBe(2);
    expect(reader.match(/animMetaOf\(n\)/g)?.length).toBe(2);
  });

  test('the replay bridge carries them into the engine too', () => {
    // The container can be perfect and still lose everything at the last hop.
    const replay = read('storage/recording-replay.ts');
    expect(replay).toMatch(/metallic: n\.metallic/);
    expect(replay).toMatch(/maskEnabled: n\.maskEnabled/);
    expect(replay.match(/animMetaOf\(n\)/g)?.length).toBe(2);
  });
});
