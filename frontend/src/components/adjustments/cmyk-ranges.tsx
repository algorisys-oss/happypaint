import { type Component, createSignal, For } from 'solid-js';
import { SC_RANGES, type ScRange } from '../../engine/adjustments/adjustment-renderer';

/**
 * CmykRanges — Photoshop's Selective Color editor: pick a colour range, then
 * add or take away Cyan / Magenta / Yellow / Black in it (−100…100%). Which
 * range is showing is this editor's own state, never the layer's, so browsing
 * the ranges leaves a PSD layer untouched. Shared by the Adjust panel and the
 * adjustment layer's Properties: `onInput` previews, `onCommit` ends a gesture.
 */

const LABELS: Record<ScRange, string> = {
  reds: 'Reds', yellows: 'Yellows', greens: 'Greens', cyans: 'Cyans', blues: 'Blues',
  magentas: 'Magentas', whites: 'Whites', neutrals: 'Neutrals', blacks: 'Blacks',
};
const INKS = [
  { label: 'Cyan', track: 'linear-gradient(to right,#f00,#fff,#0ff)' },
  { label: 'Magenta', track: 'linear-gradient(to right,#0f0,#fff,#f0f)' },
  { label: 'Yellow', track: 'linear-gradient(to right,#00f,#fff,#ff0)' },
  { label: 'Black', track: 'linear-gradient(to right,#fff,#000)' },
] as const;

const CmykRanges: Component<{
  value: () => number[] | undefined;
  onInput: (v: number[]) => void;
  onCommit?: () => void;
}> = (props) => {
  const [range, setRange] = createSignal(0);
  const values = () => {
    const v = props.value() ?? [];
    return Array.from({ length: SC_RANGES.length * 4 }, (_, i) => v[i] ?? 0);
  };
  const edited = (r: number) => values().slice(r * 4, r * 4 + 4).some((x) => x !== 0);
  const set = (ink: number, pct: number) => {
    if (Number.isNaN(pct)) return;
    const next = values();
    next[range() * 4 + ink] = Math.max(-100, Math.min(100, Math.round(pct))) / 100;
    props.onInput(next);
  };
  return (
    <div class="cmyk-ranges">
      <label class="adj-row adj-row--type">
        <span class="adj-row__label">Colors</span>
        <select aria-label="Colour range" value={String(range())} onChange={(e) => setRange(Number(e.currentTarget.value))}>
          <For each={SC_RANGES}>
            {(r, i) => (
              <option value={String(i())}>
                {LABELS[r]}
                {edited(i()) ? ' •' : ''}
              </option>
            )}
          </For>
        </select>
      </label>
      <For each={INKS}>
        {(ink, i) => {
          const pct = () => Math.round(values()[range() * 4 + i()] * 100);
          return (
            <div class="adj-row">
              <span class="adj-row__label">{ink.label}</span>
              <input
                type="range"
                class="adj-row__range has-track"
                style={{ background: ink.track }}
                aria-label={`${ink.label}, ${LABELS[SC_RANGES[range()]]}`}
                min={-100}
                max={100}
                value={pct()}
                onInput={(e) => set(i(), Number(e.currentTarget.value))}
                onChange={() => props.onCommit?.()}
              />
              <input
                type="number"
                class="adj-row__num"
                min={-100}
                max={100}
                value={pct()}
                onInput={(e) => set(i(), Number(e.currentTarget.value))}
                onChange={() => props.onCommit?.()}
              />
            </div>
          );
        }}
      </For>
    </div>
  );
};

export default CmykRanges;
