import { type Component, createSignal, For, type JSX, Match, onCleanup, onMount, Show, Switch } from 'solid-js';
import {
  cloneStyles,
  CONTOUR_IDS,
  CONTOUR_LABELS,
  contourValue,
  type BevelEffect,
  EFFECT_BLEND_LABELS,
  EFFECT_BLEND_MODES,
  type EffectBlend,
  type ContourId,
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
import { PATTERNS, type PatternId } from '../../utils/patterns';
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
  /** Change Bevel's Contour or Texture sub-settings (switches the bevel on). */
  const setSub = <K extends 'contour' | 'texture'>(key: K, patch: Partial<BevelEffect[K]>) =>
    update('bevel', { [key]: { ...effect('bevel')[key], ...patch } } as Partial<BevelEffect>);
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
                <>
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
                <Show when={kind === 'bevel'}>
                  <For each={[['bevel-contour', 'Contour', 'contour'], ['bevel-texture', 'Texture', 'texture']] as const}>
                    {([sub, label, key]) => (
                      <div class="layer-style__item layer-style__item--sub" classList={{ 'is-active': page() === sub }}>
                        <input
                          type="checkbox"
                          checked={isOn('bevel') && effect('bevel')[key].on}
                          aria-label={`${label} on`}
                          onChange={(e) => setSub(key, { on: e.currentTarget.checked })}
                        />
                        <button
                          class="layer-style__item-name"
                          onClick={() => {
                            if (!(isOn('bevel') && effect('bevel')[key].on)) setSub(key, { on: true });
                            setPage(sub);
                          }}
                        >
                          {label}
                        </button>
                      </div>
                    )}
                  </For>
                </Show>
                </>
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
              <Match when={page() === 'bevel'}>
                <h3 class="layer-style__page-title">Bevel &amp; Emboss</h3>
                <Choice
                  label="Style"
                  value={effect('bevel').style}
                  options={[['inner', 'Inner Bevel'], ['outer', 'Outer Bevel'], ['emboss', 'Emboss'], ['pillow', 'Pillow Emboss']]}
                  onChange={(v) => update('bevel', { style: v as BevelEffect['style'] })}
                />
                <Slider label="Depth" min={1} max={1000} unit="%" value={Math.round(effect('bevel').depth * 100)} onInput={(v) => update('bevel', { depth: v / 100 })} />
                <Choice
                  label="Direction"
                  value={effect('bevel').direction}
                  options={[['up', 'Up'], ['down', 'Down']]}
                  onChange={(v) => update('bevel', { direction: v as 'up' | 'down' })}
                />
                <Slider label="Size" min={1} max={100} unit="px" value={effect('bevel').size} onInput={(v) => update('bevel', { size: v })} />
                <Slider label="Soften" min={0} max={16} unit="px" value={effect('bevel').soften} onInput={(v) => update('bevel', { soften: v })} />
                <Slider label="Angle" min={0} max={360} unit="°" value={Math.round(effect('bevel').angle)} onInput={(v) => update('bevel', { angle: v })} />
                <Slider label="Altitude" min={0} max={90} unit="°" value={Math.round(effect('bevel').altitude)} onInput={(v) => update('bevel', { altitude: v })} />
                <BlendChoice label="Highlight" value={effect('bevel').highlightMode} onChange={(m) => update('bevel', { highlightMode: m })} />
                <ColorRow label="Color" aria="Highlight colour" value={effect('bevel').highlightColor} onInput={(c) => update('bevel', { highlightColor: c })} />
                <Slider label="Opacity" min={0} max={100} unit="%" value={Math.round(effect('bevel').highlightOpacity * 100)} onInput={(v) => update('bevel', { highlightOpacity: v / 100 })} />
                <BlendChoice label="Shadow" value={effect('bevel').shadowMode} onChange={(m) => update('bevel', { shadowMode: m })} />
                <ColorRow label="Color" aria="Shadow colour" value={effect('bevel').shadowColor} onInput={(c) => update('bevel', { shadowColor: c })} />
                <Slider label="Opacity" min={0} max={100} unit="%" value={Math.round(effect('bevel').shadowOpacity * 100)} onInput={(v) => update('bevel', { shadowOpacity: v / 100 })} />
                <p class="layer-style__note">Contour shapes the slope; Texture presses a pattern into the surface (both under Bevel &amp; Emboss in the list).</p>
              </Match>
              <Match when={page() === 'bevel-contour'}>
                <h3 class="layer-style__page-title">Contour</h3>
                <ContourPicker value={effect('bevel').contour.shape} onPick={(id) => setSub('contour', { on: true, shape: id })} />
                <p class="layer-style__note">The slope's profile from its foot (left) to its top (right). Off, the bevel is a smooth rounded slope.</p>
              </Match>
              <Match when={page() === 'bevel-texture'}>
                <h3 class="layer-style__page-title">Texture</h3>
                <Choice
                  label="Pattern"
                  value={effect('bevel').texture.pattern}
                  options={PATTERNS.map((p) => [p.id, p.label] as [string, string])}
                  onChange={(v) => setSub('texture', { pattern: v as PatternId })}
                />
                <Slider label="Scale" min={25} max={1000} unit="%" value={Math.round(effect('bevel').texture.scale * 100)} onInput={(v) => setSub('texture', { scale: v / 100 })} />
                <Slider label="Depth" min={0} max={100} unit="%" value={Math.round(effect('bevel').texture.depth * 100)} onInput={(v) => setSub('texture', { depth: v / 100 })} />
                <label class="layer-style__check">
                  <input
                    type="checkbox"
                    checked={effect('bevel').texture.invert}
                    onChange={(e) => setSub('texture', { invert: e.currentTarget.checked })}
                  />
                  Invert
                </label>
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
              <Match when={page() === 'satin'}>
                <h3 class="layer-style__page-title">Satin</h3>
                <Common kind="satin" effect={effect('satin')} update={(p) => update('satin', p)} />
                <Slider label="Angle" min={0} max={360} unit="°" value={Math.round(effect('satin').angle)} onInput={(v) => update('satin', { angle: v })} />
                <Slider label="Distance" min={0} max={100} unit="px" value={effect('satin').distance} onInput={(v) => update('satin', { distance: v })} />
                <Slider label="Size" min={0} max={100} unit="px" value={effect('satin').size} onInput={(v) => update('satin', { size: v })} />
                <div class="layer-style__field">
                  <span class="layer-style__label">Contour</span>
                  <ContourPicker value={effect('satin').contour} onPick={(id) => update('satin', { contour: id })} />
                </div>
                <label class="layer-style__check">
                  <input type="checkbox" checked={effect('satin').invert} onChange={(e) => update('satin', { invert: e.currentTarget.checked })} />
                  Invert
                </label>
              </Match>
              <Match when={page() === 'pattern-overlay'}>
                <h3 class="layer-style__page-title">Pattern Overlay</h3>
                <BlendChoice value={effect('pattern-overlay').blendMode} onChange={(m) => update('pattern-overlay', { blendMode: m })} />
                <Slider
                  label="Opacity" min={0} max={100} unit="%"
                  value={Math.round(effect('pattern-overlay').opacity * 100)}
                  onInput={(v) => update('pattern-overlay', { opacity: v / 100 })}
                />
                <Choice
                  label="Pattern"
                  value={effect('pattern-overlay').pattern}
                  options={PATTERNS.map((p) => [p.id, p.label] as [string, string])}
                  onChange={(v) => update('pattern-overlay', { pattern: v as PatternId })}
                />
                <ColorRow label="Color A" value={effect('pattern-overlay').color} onInput={(c) => update('pattern-overlay', { color: c })} />
                <ColorRow label="Color B" value={effect('pattern-overlay').colorB} onInput={(c) => update('pattern-overlay', { colorB: c })} />
                <Slider
                  label="Scale" min={25} max={1000} unit="%"
                  value={Math.round(effect('pattern-overlay').scale * 100)}
                  onInput={(v) => update('pattern-overlay', { scale: v / 100 })}
                />
                <p class="layer-style__note">The pattern is fixed to the canvas, so it stays put when the layer moves.</p>
              </Match>
              <Match when={page() === 'color-overlay'}>
                <h3 class="layer-style__page-title">Color Overlay</h3>
                <Common kind="color-overlay" effect={effect('color-overlay')} update={(p) => update('color-overlay', p)} />
              </Match>
              <Match when={page() === 'gradient-overlay'}>
                <h3 class="layer-style__page-title">Gradient Overlay</h3>
                <BlendChoice value={effect('gradient-overlay').blendMode} onChange={(m) => update('gradient-overlay', { blendMode: m })} />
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
  update: (patch: { color?: string; opacity?: number; blendMode?: EffectBlend }) => void;
}> = (props) => (
  <>
    <BlendChoice value={props.effect.blendMode} onChange={(m) => props.update({ blendMode: m })} />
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

/** An effect's blend mode (Photoshop's per-effect Blend Mode). */
const BlendChoice: Component<{ label?: string; value: EffectBlend; onChange: (m: EffectBlend) => void }> = (props) => (
  <Choice
    label={props.label ?? 'Blend'}
    value={props.value}
    options={EFFECT_BLEND_MODES.map((m) => [m, EFFECT_BLEND_LABELS[m]] as [string, string])}
    onChange={(v) => props.onChange(v as EffectBlend)}
  />
);

const ColorRow: Component<{ label: string; value: string; aria?: string; onInput: (hex: string) => void }> = (props) => (
  <label class="layer-style__field layer-style__field--row">
    <span class="layer-style__label">{props.label}</span>
    <input type="color" value={props.value} aria-label={props.aria ?? `${props.label} colour`} onInput={(e) => props.onInput(e.currentTarget.value)} />
  </label>
);

/** The contour presets as little curves (Bevel's Contour, Satin). */
const ContourPicker: Component<{ value: ContourId; onPick: (id: ContourId) => void }> = (props) => (
  <div class="layer-style__contours" role="radiogroup" aria-label="Contour">
    <For each={CONTOUR_IDS}>
      {(id) => (
        <button
          class="layer-style__contour"
          classList={{ 'is-active': props.value === id }}
          role="radio"
          aria-checked={props.value === id}
          title={CONTOUR_LABELS[id]}
          onClick={() => props.onPick(id)}
        >
          <svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
            <polyline points={contourPoints(id)} />
          </svg>
          <span>{CONTOUR_LABELS[id]}</span>
        </button>
      )}
    </For>
  </div>
);

/** A contour's curve as SVG points in a 40×40 box (4 px margin). */
function contourPoints(id: ContourId): string {
  const pts: string[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    pts.push(`${(4 + t * 32).toFixed(1)},${(36 - contourValue(id, t) * 32).toFixed(1)}`);
  }
  return pts.join(' ');
}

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
