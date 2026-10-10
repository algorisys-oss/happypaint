import { type Component, createSignal, For, Show } from 'solid-js';
import type { LayerMeta, LookPatch } from '../../engine/paint-engine';
import { FULL_RANGE, type BlendIf, type BlendRange, type Knockout } from '../../engine/look-meta';
import type { VectorMaskSpec } from '../../engine/vector-mask';
import { commitLayerLook, setLayerLook } from '../../state/document-store';
import BlendIfBar from './blend-if-bar';

/**
 * LayerLookEditor — how a layer shows, beyond opacity and blend mode
 * (PSD parity 3e; Photoshop's Properties ▸ Masks and Blending Options):
 * the mask's Density and Feather, the vector mask's switches, Knockout, and
 * Blend If.
 * Every drag previews live and lands as one undo step.
 */

const CHANNELS = [
  { label: 'Gray', tint: '#fff' },
  { label: 'Red', tint: '#f00' },
  { label: 'Green', tint: '#0f0' },
  { label: 'Blue', tint: '#00f' },
] as const;

const fullBlendIf = (): BlendIf => CHANNELS.map(() => ({ src: [...FULL_RANGE] as BlendRange, dst: [...FULL_RANGE] as BlendRange }));

export const LayerLookEditor: Component<{ node: () => LayerMeta }> = (props) => {
  const [channel, setChannel] = createSignal(0);
  const [split, setSplit] = createSignal(false);
  let before: LookPatch | null = null;
  const id = () => props.node().id;
  const look = (): LookPatch => ({
    maskDensity: props.node().maskDensity ?? 1,
    maskFeather: props.node().maskFeather ?? 0,
    blendIf: props.node().blendIf ?? null,
    vectorMask: props.node().vectorMask ?? null,
    knockout: props.node().knockout ?? null,
  });
  const setKnockout = (next: Knockout | null) => {
    const was = JSON.parse(JSON.stringify(look())) as LookPatch;
    commitLayerLook(id(), was, { ...was, knockout: next });
  };
  /** One-click vector mask edits: each its own undo step. Both sides are
   *  deep copies: `look()` holds store proxies, which the commit's own
   *  re-emit would rewrite in place, leaving "before" equal to "after". */
  const setVectorMask = (next: VectorMaskSpec | null) => {
    const was = JSON.parse(JSON.stringify(look())) as LookPatch;
    commitLayerLook(id(), was, { ...was, vectorMask: next && (JSON.parse(JSON.stringify(next)) as VectorMaskSpec) });
  };
  const begin = () => {
    if (!before) before = JSON.parse(JSON.stringify(look())) as LookPatch;
  };
  const preview = (patch: LookPatch) => {
    begin();
    setLayerLook(id(), patch);
  };
  const commit = () => {
    if (!before) return;
    commitLayerLook(id(), before, look());
    before = null;
  };
  const blendIf = (): BlendIf => {
    const b = props.node().blendIf;
    const out = fullBlendIf();
    b?.forEach((r, i) => i < out.length && (out[i] = { src: [...r.src] as BlendRange, dst: [...r.dst] as BlendRange }));
    return out;
  };
  const setRange = (which: 'src' | 'dst', r: BlendRange) => {
    const next = blendIf();
    next[channel()] = { ...next[channel()], [which]: r };
    preview({ blendIf: next });
  };
  const edited = () => !!props.node().blendIf;

  return (
    <div class="layer-look">
      <Show when={props.node().hasMask}>
        <div class="layer-panel__adjust-heading">Mask</div>
        <label class="layer-panel__control" data-tip="How strongly the mask hides (Photoshop's Density)">
          Density
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round((props.node().maskDensity ?? 1) * 100)}
            onPointerDown={begin}
            onInput={(e) => preview({ maskDensity: Number(e.currentTarget.value) / 100 })}
            onChange={commit}
          />
          <span class="layer-look__num">{Math.round((props.node().maskDensity ?? 1) * 100)}%</span>
        </label>
        <label class="layer-panel__control" data-tip="Soften the mask's edges, without changing the mask (Photoshop's Feather)">
          Feather
          <input
            type="range"
            min={0}
            max={250}
            step={0.5}
            value={props.node().maskFeather ?? 0}
            onPointerDown={begin}
            onInput={(e) => preview({ maskFeather: Number(e.currentTarget.value) })}
            onChange={commit}
          />
          <span class="layer-look__num">{(props.node().maskFeather ?? 0).toFixed(1)} px</span>
        </label>
      </Show>

      <Show when={props.node().vectorMask}>
        {(vm) => (
          <>
            <div class="layer-panel__adjust-heading layer-look__bif-head">
              Vector mask
              <button
                class="layer-look__reset"
                data-tip="Remove the vector mask (the layer's pixels are untouched)"
                onClick={() => setVectorMask(null)}
              >
                Delete
              </button>
            </div>
            <div class="layer-look__row">
              <label class="layer-look__split" data-tip="Keep the paths but stop hiding with them (Photoshop's Shift-click)">
                <input
                  type="checkbox"
                  checked={!vm().disabled}
                  onChange={(e) => setVectorMask({ ...vm(), disabled: e.currentTarget.checked ? undefined : true })}
                />
                Apply
              </label>
              <label class="layer-look__split" data-tip="Show outside the paths instead of inside">
                <input
                  type="checkbox"
                  checked={!!vm().invert}
                  onChange={(e) => setVectorMask({ ...vm(), invert: e.currentTarget.checked ? true : undefined })}
                />
                Invert
              </label>
              <span class="layer-look__num">{vm().paths.length} {vm().paths.length === 1 ? 'path' : 'paths'}</span>
            </div>
          </>
        )}
      </Show>

      <label class="layer-panel__control" data-tip="Punch the layer's shape through what is under it: Shallow to below its group, Deep to the Background (Photoshop's Knockout). Lower the Fill (layer styles) to see the hole">
        Knockout
        <select
          aria-label="Knockout"
          value={props.node().knockout ?? 'none'}
          onChange={(e) => setKnockout(e.currentTarget.value === 'none' ? null : (e.currentTarget.value as Knockout))}
        >
          <option value="none">None</option>
          <option value="shallow">Shallow</option>
          <option value="deep">Deep</option>
        </select>
      </label>

      <div class="layer-panel__adjust-heading layer-look__bif-head">
        Blend If
        <Show when={edited()}>
          <button
            class="layer-look__reset"
            data-tip="Let every tone through again"
            onClick={() => {
              const was = look();
              commitLayerLook(id(), was, { ...was, blendIf: null });
            }}
          >
            Reset
          </button>
        </Show>
      </div>
      <div class="layer-look__row">
        <select aria-label="Blend If channel" value={String(channel())} onChange={(e) => setChannel(Number(e.currentTarget.value))}>
          <For each={CHANNELS}>{(c, i) => <option value={String(i())}>{c.label}</option>}</For>
        </select>
        <label class="layer-look__split" data-tip="Pull a slider's two halves apart for a soft transition (or Alt-drag)">
          <input type="checkbox" checked={split()} onChange={(e) => setSplit(e.currentTarget.checked)} />
          Split
        </label>
      </div>
      <BlendIfBar
        label="This Layer"
        value={blendIf()[channel()].src}
        tint={CHANNELS[channel()].tint}
        split={split()}
        onBegin={begin}
        onInput={(r) => setRange('src', r)}
        onCommit={commit}
      />
      <BlendIfBar
        label="Underlying Layer"
        value={blendIf()[channel()].dst}
        tint={CHANNELS[channel()].tint}
        split={split()}
        onBegin={begin}
        onInput={(r) => setRange('dst', r)}
        onCommit={commit}
      />
    </div>
  );
};
