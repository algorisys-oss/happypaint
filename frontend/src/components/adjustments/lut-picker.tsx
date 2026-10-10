import { type Component, createSignal, Show } from 'solid-js';
import { lutFormatOf, LUT_MAX_SIZE } from '../../engine/adjustments/lut3d';
import { parsedLut, type AdjustmentParams } from '../../engine/adjustments/adjustment-renderer';

/**
 * LutPicker — Color Lookup's control: load a `.cube` or `.3dl` table, see
 * which one is applied. Shared by the Adjust panel and the adjustment layer's
 * Properties. A file that doesn't parse is reported and changes nothing.
 */

/** Read a LUT file into Color Lookup's `lut` param, or an error to show. */
export async function readLutFile(file: File): Promise<NonNullable<AdjustmentParams['lut']> | string> {
  const format = lutFormatOf(file.name);
  if (!format) return 'Choose a .cube or .3dl file.';
  if (file.size > 64 * 1024 * 1024) return 'That file is too large for a colour table.';
  const lut = { format, name: file.name, text: await file.text() };
  if (!parsedLut(lut)) return `Couldn't read ${file.name} as a 3D colour table (up to ${LUT_MAX_SIZE}³).`;
  return lut;
}

const LutPicker: Component<{
  value: () => AdjustmentParams['lut'];
  onLoad: (lut: NonNullable<AdjustmentParams['lut']>) => void;
}> = (props) => {
  let input!: HTMLInputElement;
  const [error, setError] = createSignal('');
  const size = () => {
    const v = props.value();
    return v ? parsedLut(v)?.size : undefined;
  };
  return (
    <div class="lut-picker">
      <div class="adj-row adj-row--type">
        <span class="adj-row__label">3D LUT</span>
        <span class="lut-picker__name" title={props.value()?.name}>
          {props.value()?.name.split(/[\\/]/).pop() ?? 'None loaded'}
          <Show when={size()}>{(n) => <span class="lut-picker__size"> · {n()}³</span>}</Show>
        </span>
      </div>
      <button class="button lut-picker__load" onClick={() => input.click()}>
        Load LUT…
      </button>
      <input
        ref={input}
        type="file"
        accept=".cube,.3dl"
        hidden
        onChange={async (e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (!file) return;
          const r = await readLutFile(file);
          if (typeof r === 'string') setError(r);
          else {
            setError('');
            props.onLoad(r);
          }
        }}
      />
      <Show when={error()}>
        <p class="adj-hint lut-picker__error" role="alert">{error()}</p>
      </Show>
    </div>
  );
};

export default LutPicker;
