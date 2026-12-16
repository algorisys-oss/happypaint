import { type Component, For, Show } from 'solid-js';
import { documentState, transformFields, transformSetFields } from '../../state/document-store';
import { toolState } from '../../state/tool-store';
import { flashNotice } from '../../state/ui-store';
import { activeDpi, guidesState } from '../../state/guides-store';
import { UNIT_SPOKEN, unitDecimals, unitFactor, unitSize } from '../../state/guide-lines';
import { REF_GRID, refPointName, setTransformRef, transformRef } from '../../state/transform-ref-store';
import { evaluateNumericExpression } from '../../utils/eval-expr';
import type { TransformFields } from '../canvas/transform-numeric';
import './transform-fields.css';

/**
 * transform-fields — the typed X / Y / W / H / angle of the Move tool's live
 * box, shared by the Transform & Align panel and the Pro workspace's options
 * bar (docs/pro-workspace-spec.md, phase 2). The maths is
 * `canvas/transform-numeric.ts`.
 *
 * Fields take arithmetic (`utils/eval-expr.ts`): `*2`, `/3`, `50%`, `120+16`,
 * `(4+1)*8`. `%` and a leading `*` or `/` work on the field's current value.
 */

export const TRANSFORM_FIELDS: { key: keyof TransformFields; label: string; tip: string; unit: string }[] = [
  { key: 'x', label: 'X', tip: 'Horizontal position of the reference point', unit: 'length' },
  { key: 'y', label: 'Y', tip: 'Vertical position of the reference point', unit: 'length' },
  { key: 'w', label: 'W', tip: 'Width', unit: 'length' },
  { key: 'h', label: 'H', tip: 'Height', unit: 'length' },
  { key: 'angle', label: '∠', tip: 'Rotation in degrees, about the box centre', unit: '°' },
];

/** Up to two decimals, no trailing zeros; blank when there is no box. */
export const fmtField = (v: number | undefined): string => (v === undefined ? '' : String(Number(v.toFixed(2))));

/** Lengths show in the ruler units (View ▸ Units; mm / pt: v0.252.0). */
const isLength = (key: keyof TransformFields) => key !== 'angle';
const pxPer = () => unitSize(guidesState.units, activeDpi());
/** A field's value as shown: px → the ruler unit. */
const shown = (key: keyof TransformFields, px: number | undefined): string => {
  if (px === undefined || !isLength(key)) return fmtField(px);
  const v = px / pxPer();
  return String(Number(v.toFixed(Math.max(2, unitDecimals(guidesState.units) + 1))));
};
/** The unit a field shows. */
export const fieldUnit = (f: (typeof TRANSFORM_FIELDS)[number]): string => (f.unit === 'length' ? guidesState.units : f.unit);

/** Distort and Warp move corners freely: there is no affine box to type into. */
export const transformFieldsBusy = (): boolean => documentState.distortMode || documentState.warpMode;

/** Focusing a field opens the box, so it shows the numbers being edited. */
export function openTransformBox(): void {
  if (transformFields() || transformFieldsBusy()) return;
  if (!transformSetFields({}, toolState.transformUniform)) {
    flashNotice('Choose a visible, unlocked layer to transform');
  }
}

/**
 * Apply what was typed into one field (an expression, evaluated against the
 * field's current value), then show what took — clamped, or the old value
 * when the text was not a number.
 */
export function commitTransformField(key: keyof TransformFields, input: HTMLInputElement): void {
  const current = transformFields()?.[key];
  if (!isLength(key)) {
    const v = evaluateNumericExpression(input.value, current ?? 0);
    if (v !== null) transformSetFields({ [key]: v }, toolState.transformUniform);
    input.value = fmtField(transformFields()?.[key]);
    return;
  }
  // Typed in the ruler unit; a number may name its own (`10mm`, `2in`).
  const k = pxPer();
  const units = guidesState.units;
  const v = evaluateNumericExpression(input.value, (current ?? 0) / k, (u) => unitFactor(u, units, activeDpi()));
  if (v !== null) transformSetFields({ [key]: v * k }, toolState.transformUniform);
  input.value = shown(key, transformFields()?.[key]);
}

/** One field. `compact` drops the unit (the options bar is short on room). */
export const TransformFieldInput: Component<{
  field: (typeof TRANSFORM_FIELDS)[number];
  class: string;
  compact?: boolean;
}> = (props) => (
  <label class={props.class} data-tip={`${props.field.tip}${isLength(props.field.key) ? `, in ${guidesState.units} (View ▸ Units) · type 10mm, 2in, 12pt to use another` : ''} · arithmetic works: *2, 50%, 120+16`}>
    <span class="transform-field__name">{props.field.label}</span>
    <input
      type="text"
      inputmode="decimal"
      autocomplete="off"
      spellcheck={false}
      data-testid={`transform-${props.field.key}${props.compact ? '-bar' : ''}`}
      value={shown(props.field.key, transformFields()?.[props.field.key])}
      placeholder="—"
      disabled={transformFieldsBusy()}
      aria-label={props.field.key === 'angle' ? 'Rotation angle, in degrees' : `${props.field.label}, in ${UNIT_SPOKEN[guidesState.units]}`}
      onFocus={openTransformBox}
      onKeyDown={(e) => {
        // Digits and operators are tool shortcuts on the canvas; Enter must
        // commit the field, not apply the whole transform.
        e.stopPropagation();
        if (e.key === 'Enter') commitTransformField(props.field.key, e.currentTarget);
        else if (e.key === 'Escape') {
          e.currentTarget.value = shown(props.field.key, transformFields()?.[props.field.key]);
          e.currentTarget.blur();
        }
      }}
      onChange={(e) => commitTransformField(props.field.key, e.currentTarget)}
    />
    <Show when={!props.compact}>
      <span class="transform-field__unit">{fieldUnit(props.field)}</span>
    </Show>
  </label>
);

/**
 * The 3×3 reference-point grid: which point of the box X / Y measure, and
 * which stays put when W / H change (centre = grow evenly on every side).
 */
export const RefPointPicker: Component<{ testId: string }> = (props) => (
  <div class="ref-point" role="radiogroup" aria-label="Reference point" data-testid={props.testId}>
    <For each={REF_GRID}>
      {(p) => {
        const on = () => transformRef().fx === p.fx && transformRef().fy === p.fy;
        return (
          <button
            type="button"
            role="radio"
            class="ref-point__dot"
            classList={{ 'is-on': on() }}
            aria-checked={on()}
            aria-label={`Reference point: ${refPointName(p)}`}
            data-tip={`X / Y measure the ${refPointName(p).toLowerCase()}; resizing keeps it in place`}
            onClick={() => setTransformRef(p)}
          />
        );
      }}
    </For>
  </div>
);

/** Pro's options-bar row for the Move tool: reference point, X Y W H ∠. Apply
 *  and Cancel are not repeated here: the Move tool's own group, next to this
 *  row, already ends with them. */
export const TransformFieldsBar: Component = () => (
  <div class="transform-bar" role="group" aria-label="Transform values">
    <RefPointPicker testId="ref-point-bar" />
    <For each={TRANSFORM_FIELDS}>{(f) => <TransformFieldInput field={f} class="transform-bar__field" compact />}</For>
  </div>
);
