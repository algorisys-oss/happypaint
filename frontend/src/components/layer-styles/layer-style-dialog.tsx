import { type Component, createSignal, For, type JSX, Match, onCleanup, onMount, Show, Switch } from 'solid-js';
import {
  cloneStyles,
  defaultEffect,
  EFFECT_KINDS,
  EFFECT_LABELS,
  effectOf,
  type EffectByKind,
  type EffectKind,
  type LayerEffect,
  type LayerStyles,
} from '../../engine/styles/layer-styles';
import { cancelLayerStylePreview, findLayerMeta, previewLayerStyles, setLayerStyles } from '../../state/document-store';
import { closeLayerStyle, layerStyleOpen, type StylePage } from '../../state/layer-style-store';
import { pushEscape } from '../../utils/escape-stack';
import GradientStops from '../adjustments/gradient-stops';
import './layer-style-dialog.css';

/**
 * Layer Style — Photoshop's Blending Options dialog (artist rounds 12 and 26):
 * a list of effects with checkboxes on the left, the picked one's settings on
 * the right. Every change previews live on the canvas without history; OK
 * commits one undo step, Cancel (or Escape) puts the layer back as it was.
 * The backdrop is clear, not dimmed, so the art stays readable while you tune.
 */

const EMPTY: LayerStyles = { fillOpacity: 1, effects: [] };

/** `key` only forces a fresh dialog per open (the Show is keyed on it). */
const LayerStyleDialog: Component<{ key: string }> = () => {
  const target = layerStyleOpen()!;
  const layerId = target.layerId;
  const original = cloneStyles(findLayerMeta(layerId)?.styles);
  const [draft, setDraft] = createSignal<LayerStyles>(cloneStyles(original) ?? cloneStyles(EMPTY)!);
  const [page, setPage] = createSignal<StylePage>(target.page);
  const layerName = findLayerMeta(layerId)?.name ?? 'Layer';

  const push = (next: LayerStyles) => {
    setDraft(next);
    previewLayerStyles(layerId, next);
  };

  /** Settings of one kind, creating its defaults the first time it's touched. */
  const effect = <K extends EffectKind>(kind: K): EffectByKind[K] =>
    effectOf(draft(), kind) ?? (defaultEffect(kind) as EffectByKind[K]);

  /** Replace (or add) one effect, keeping the dialog order. */
  const putEffect = (e: LayerEffect) => {
    const rest = draft().effects.filter((x) => x.kind !== e.kind);
    const effects = [...rest, e].sort((a, b) => EFFECT_KINDS.indexOf(a.kind) - EFFECT_KINDS.indexOf(b.kind));
    push({ ...draft(), effects });
  };
  const update = <K extends EffectKind>(kind: K, patch: Partial<EffectByKind[K]>) =>
    putEffect({ ...effect(kind), ...patch, enabled: true } as LayerEffect);
  const isOn = (kind: EffectKind) => !!effectOf(draft(), kind)?.enabled;
  const toggle = (kind: EffectKind) => putEffect({ ...effect(kind), enabled: !isOn(kind) } as LayerEffect);

  const cancel = () => {
    cancelLayerStylePreview(layerId);
    closeLayerStyle();
  };
  const ok = () => {
    const d = draft();
    if (JSON.stringify(d) === JSON.stringify(original ?? EMPTY)) cancelLayerStylePreview(layerId);
    else setLayerStyles(layerId, d);
    closeLayerStyle();
  };
  onMount(() => onCleanup(pushEscape(cancel)));

  return (
    <div class="layer-style-backdrop" onPointerDown={(e) => e.target === e.currentTarget && ok()}>
      <div class="layer-style" role="dialog" aria-label={`Layer style — ${layerName}`}>
        <header class="layer-style__head">
          <h2 class="layer-style__title">Layer Style</h2>
          <span class="layer-style__layer" title={layerName}>{layerName}</span>
        </header>
        <div class="layer-style__body">
          <nav class="layer-style__list" aria-label="Effects">
            <button
              class="layer-style__item"
              classList={{ 'is-active': page() === 'blending' }}
              onClick={() => setPage('blending')}
            >
              <span class="layer-style__item-name">Blending Options</span>
            </button>
            <For each={EFFECT_KINDS}>
              {(kind) => (
                <div class="layer-style__item" classList={{ 'is-active': page() === kind }}>
                  <input
                    type="checkbox"
                    checked={isOn(kind)}
                    aria-label={`${EFFECT_LABELS[kind]} on`}
                    onChange={() => toggle(kind)}
                  />
                  <button
                    class="layer-style__item-name"
                    onClick={() => {
                      // Photoshop: clicking the name opens its page AND switches
                      // it on the first time, so you see what you're editing.
                      if (!effectOf(draft(), kind)) toggle(kind);
                      setPage(kind);
                    }}
                  >
                    {EFFECT_LABELS[kind]}
                  </button>
                </div>
              )}
            </For>
          </nav>
          <section class="layer-style__page">
            <Switch>
              <Match when={page() === 'blending'}>
                <h3 class="layer-style__page-title">Blending Options</h3>
                <Slider
                  label="Fill opacity"
                  hint="Fades the layer's own pixels but not its effects: at 0% only the stroke, glow and shadow show."
                  min={0} max={100} unit="%"
                  value={Math.round(draft().fillOpacity * 100)}
                  onInput={(v) => push({ ...draft(), fillOpacity: v / 100 })}
                />
                <p class="layer-style__note">
                  The layer's Opacity and blend mode (in the Layers panel) apply to the
                  layer and its effects together.
                </p>
              </Match>
              <Match when={page() === 'stroke'}>
                <h3 class="layer-style__page-title">Stroke</h3>
                <Slider label="Size" min={1} max={100} unit="px" value={effect('stroke').size} onInput={(v) => update('stroke', { size: v })} />
                <Choice
                  label="Position"
                  value={effect('stroke').position}
                  options={[['outside', 'Outside'], ['inside', 'Inside'], ['center', 'Center']]}
                  onChange={(v) => update('stroke', { position: v as 'outside' | 'inside' | 'center' })}
                />
                <Common kind="stroke" effect={effect('stroke')} update={(p) => update('stroke', p)} />
              </Match>
              <Match when={page() === 'drop-shadow' || page() === 'inner-shadow'}>
                {(() => {
                  const k = () => page() as 'drop-shadow' | 'inner-shadow';
                  return (
                    <>
                      <h3 class="layer-style__page-title">{EFFECT_LABELS[k()]}</h3>
                      <Common kind={k()} effect={effect(k())} update={(p) => update(k(), p)} />
                      <Slider label="Angle" min={0} max={360} unit="°" value={Math.round(effect(k()).angle)} onInput={(v) => update(k(), { angle: v })} />
                      <Slider label="Distance" min={0} max={100} unit="px" value={effect(k()).distance} onInput={(v) => update(k(), { distance: v })} />
                      <Slider
                        label={k() === 'drop-shadow' ? 'Spread' : 'Choke'}
                        min={0} max={100} unit="%"
                        value={Math.round(effect(k()).spread * 100)}
                        onInput={(v) => update(k(), { spread: v / 100 })}
                      />
                      <Slider label="Size" min={0} max={100} unit="px" value={effect(k()).size} onInput={(v) => update(k(), { size: v })} />
                    </>
                  );
                })()}
              </Match>
              <Match when={page() === 'outer-glow' || page() === 'inner-glow'}>
                {(() => {
                  const k = () => page() as 'outer-glow' | 'inner-glow';
                  return (
                    <>
                      <h3 class="layer-style__page-title">{EFFECT_LABELS[k()]}</h3>
                      <Common kind={k()} effect={effect(k())} update={(p) => update(k(), p)} />
                      <Slider
                        label={k() === 'outer-glow' ? 'Spread' : 'Choke'}
                        min={0} max={100} unit="%"
                        value={Math.round(effect(k()).spread * 100)}
                        onInput={(v) => update(k(), { spread: v / 100 })}
                      />
                      <Slider label="Size" min={0} max={150} unit="px" value={effect(k()).size} onInput={(v) => update(k(), { size: v })} />
                    </>
                  );
                })()}
              </Match>
              <Match when={page() === 'color-overlay'}>
                <h3 class="layer-style__page-title">Color Overlay</h3>
                <Common kind="color-overlay" effect={effect('color-overlay')} update={(p) => update('color-overlay', p)} />
              </Match>
              <Match when={page() === 'gradient-overlay'}>
                <h3 class="layer-style__page-title">Gradient Overlay</h3>
                <Slider
                  label="Opacity" min={0} max={100} unit="%"
                  value={Math.round(effect('gradient-overlay').opacity * 100)}
                  onInput={(v) => update('gradient-overlay', { opacity: v / 100 })}
                />
                <div class="layer-style__field">
                  <span class="layer-style__label">Gradient</span>
                  <GradientStops
                    stops={effect('gradient-overlay').stops.map((s) => ({ pos: s.pos, color: s.color }))}
                    onPreview={(stops) => update('gradient-overlay', { stops: stops.map((s) => ({ ...s, opacity: 1 })) })}
                    onCommit={(stops) => update('gradient-overlay', { stops: stops.map((s) => ({ ...s, opacity: 1 })) })}
                  />
                </div>
                <Choice
                  label="Style"
                  value={effect('gradient-overlay').shape}
                  options={[['linear', 'Linear'], ['radial', 'Radial'], ['angle', 'Angle'], ['reflected', 'Reflected'], ['diamond', 'Diamond']]}
                  onChange={(v) => update('gradient-overlay', { shape: v as EffectByKind['gradient-overlay']['shape'] })}
                />
                <label class="layer-style__check">
                  <input
                    type="checkbox"
                    checked={effect('gradient-overlay').reverse}
                    onChange={(e) => update('gradient-overlay', { reverse: e.currentTarget.checked })}
                  />
                  Reverse
                </label>
                <Slider label="Angle" min={0} max={360} unit="°" value={Math.round(effect('gradient-overlay').angle)} onInput={(v) => update('gradient-overlay', { angle: v })} />
                <Slider
                  label="Scale" min={10} max={150} unit="%"
                  value={Math.round(effect('gradient-overlay').scale * 100)}
                  onInput={(v) => update('gradient-overlay', { scale: v / 100 })}
                />
                <p class="layer-style__note">The gradient spans the whole canvas.</p>
              </Match>
            </Switch>
          </section>
        </div>
        <div class="dialog__actions">
          <button class="button" onClick={cancel}>Cancel</button>
          <button class="button button--primary" onClick={ok}>OK</button>
        </div>
      </div>
    </div>
  );
};

/** Colour + opacity, shared by every effect but the gradient overlay. */
const Common: Component<{
  kind: EffectKind;
  effect: LayerEffect;
  update: (patch: { color?: string; opacity?: number }) => void;
}> = (props) => (
  <>
    <label class="layer-style__field layer-style__field--row">
      <span class="layer-style__label">Color</span>
      <input
        type="color"
        value={props.effect.color}
        aria-label={`${EFFECT_LABELS[props.kind]} colour`}
        onInput={(e) => props.update({ color: e.currentTarget.value })}
      />
    </label>
    <Slider
      label="Opacity" min={0} max={100} unit="%"
      value={Math.round(props.effect.opacity * 100)}
      onInput={(v) => props.update({ opacity: v / 100 })}
    />
  </>
);

const Slider: Component<{
  label: string;
  min: number;
  max: number;
  unit: string;
  value: number;
  hint?: string;
  onInput: (v: number) => void;
}> = (props) => {
  const set = (raw: string) => {
    const v = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(v)) props.onInput(Math.min(props.max, Math.max(props.min, v)));
  };
  return (
    <label class="layer-style__field layer-style__field--row" title={props.hint}>
      <span class="layer-style__label">{props.label}</span>
      <input type="range" min={props.min} max={props.max} value={props.value} onInput={(e) => set(e.currentTarget.value)} />
      <span class="layer-style__num">
        <input
          type="number"
          min={props.min}
          max={props.max}
          value={props.value}
          aria-label={props.label}
          onInput={(e) => set(e.currentTarget.value)}
        />
        {props.unit}
      </span>
    </label>
  );
};

const Choice: Component<{
  label: string;
  value: string;
  options: Array<[string, string]>;
  onChange: (v: string) => void;
}> = (props): JSX.Element => (
  <label class="layer-style__field layer-style__field--row">
    <span class="layer-style__label">{props.label}</span>
    <select value={props.value} onChange={(e) => props.onChange(e.currentTarget.value)}>
      <For each={props.options}>{([v, l]) => <option value={v}>{l}</option>}</For>
    </select>
  </label>
);

/** Mounted by the editor; renders nothing until a layer's styles are opened. */
const LayerStyleHost: Component = () => (
  <Show when={layerStyleOpen()} keyed>
    {(open) => <LayerStyleDialog key={open.layerId} />}
  </Show>
);

export default LayerStyleHost;
