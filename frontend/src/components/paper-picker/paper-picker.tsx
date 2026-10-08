import { type Component, createSignal, For, onCleanup, onMount } from 'solid-js';
import { pickablePapers, type PaperPreset } from '../../utils/paper-presets';
import { paperSwatchUrl } from '../../utils/paper-swatch';

/**
 * PaperPicker — the document paper as a grid of swatches (v0.197.0): each
 * paper lit on its own sheet colour with a wash across one corner. Used by New
 * document and Document properties. Swatches render one per frame after mount,
 * so opening the dialog never stalls on ~11 procedural patches.
 */
const PaperPicker: Component<{
  /** Selected preset id. */
  value: string;
  onPick(preset: PaperPreset): void;
}> = (props) => {
  const [urls, setUrls] = createSignal<Record<string, string>>({});
  onMount(() => {
    let raf = 0;
    const queue = pickablePapers(props.value).map((p) => p);
    const next = () => {
      const p = queue.shift();
      if (!p) return;
      const url = paperSwatchUrl(p);
      setUrls((u) => ({ ...u, [p.id]: url }));
      raf = requestAnimationFrame(next);
    };
    raf = requestAnimationFrame(next);
    onCleanup(() => cancelAnimationFrame(raf));
  });
  return (
    <div class="paper-picker" role="radiogroup" aria-label="Paper">
      <For each={pickablePapers(props.value)}>
        {(p) => (
          <button
            type="button"
            role="radio"
            aria-checked={props.value === p.id}
            class="paper-picker__item"
            classList={{ 'paper-picker__item--on': props.value === p.id }}
            data-tip={p.hint}
            onClick={() => props.onPick(p)}
          >
            <span class="paper-picker__swatch" style={{ 'background-color': p.tint ?? '#ffffff' }}>
              {urls()[p.id] ? <img src={urls()[p.id]} alt="" draggable={false} /> : null}
            </span>
            <span class="paper-picker__label">{p.label}</span>
          </button>
        )}
      </For>
    </div>
  );
};

export default PaperPicker;
