import { type Component, Show } from 'solid-js';
import { MESH_MAX, SPREAD_MAX, SPREAD_MIN } from '../../engine/vector/color-field';
import type { PathColorField } from '../../engine/stroke/bezier-path';
import { documentState, findLayerMeta } from '../../state/document-store';
import { toolState } from '../../state/tool-store';
import { fieldPointIndex, gradientEditTarget, liveVectorSelection, vectorSelectionActions } from '../../state/vector-selection-store';
import './vector-style-bar.css';

/** The one selected shape's freeform gradient or mesh (Select Shape), or null. */
export function selectedField(): PathColorField | null {
  if (toolState.tool !== 'vselect') return null;
  const id = documentState.activeLayerId;
  const paths = id ? findLayerMeta(id)?.paths : undefined;
  if (!id || !paths) return null;
  const sel = liveVectorSelection(id, paths.length);
  return sel.length === 1 ? (paths[sel[0]].fill?.field ?? null) : null;
}

/** Are the selected shape's colour points showing on the canvas? */
const editing = (): boolean => {
  const t = gradientEditTarget();
  return !!t && t.layerId === documentState.activeLayerId && !!selectedField();
};

/**
 * The controls for a freeform gradient or a gradient mesh (v0.268.0), shown
 * beside the Fill picker (Select Shape's bar, and the Properties panel):
 * Points (show the colour points on the canvas to drag, pick and recolour
 * them), a mesh's Rows and Columns, a freeform point's Spread.
 */
export const FieldFillControls: Component<{ testPrefix: string }> = (props) => {
  const f = selectedField;
  const picked = () => {
    const k = fieldPointIndex();
    const field = f();
    return field && editing() && k >= 0 && k < field.points.length ? field.points[k] : null;
  };
  const num = (label: string, testid: string, tip: string, value: () => number, put: (v: number) => void, min: number, max: number, step: number, disabled?: () => boolean) => (
    <label class="art-opts__row field-fill__num" data-tip={tip}>
      <span>{label}</span>
      <input
        class="toolbar__value toolbar__value--edit vector-style__width"
        type="number"
        inputmode="decimal"
        min={min}
        max={max}
        step={step}
        data-testid={testid}
        aria-label={label}
        disabled={disabled?.()}
        value={value()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        onChange={(e) => {
          const v = Number(e.currentTarget.value);
          if (Number.isFinite(v)) put(Math.min(max, Math.max(min, v)));
          e.currentTarget.value = String(value());
        }}
      />
    </label>
  );
  return (
    <Show when={f()}>
      {(field) => (
        <span class="field-fill" data-testid={`${props.testPrefix}-field`}>
          <button
            class="button"
            classList={{ 'is-active': editing() }}
            data-testid={`${props.testPrefix}-field-points`}
            aria-pressed={editing()}
            data-tip={
              field().kind === 'mesh'
                ? 'Show the mesh points: drag one to bend the mesh, tap one to pick it, then choose its colour in the Colour panel. Esc to finish'
                : 'Show the colour points: drag one to move it, tap one to pick it and choose its colour, tap the shape to add a point in the current colour, Delete removes the picked one. Esc to finish'
            }
            onClick={() => vectorSelectionActions()?.toggleGradient()}
          >
            Points
          </button>
          <Show when={field().kind === 'mesh'}>
            {num('Rows', `${props.testPrefix}-mesh-rows`, 'Mesh rows (1–12): the colours are kept as the grid gets finer or coarser', () => field().rows ?? 1, (v) => vectorSelectionActions()?.setMeshSize(Math.round(v), field().cols ?? 1), 1, MESH_MAX, 1)}
            {num('Columns', `${props.testPrefix}-mesh-cols`, 'Mesh columns (1–12)', () => field().cols ?? 1, (v) => vectorSelectionActions()?.setMeshSize(field().rows ?? 1, Math.round(v)), 1, MESH_MAX, 1)}
          </Show>
          <Show when={field().kind === 'freeform'}>
            {num('Spread', `${props.testPrefix}-field-spread`, 'How far the picked point\u2019s colour reaches (0.25–4; 1 is even with the others). Pick a point with Points first', () => picked()?.spread ?? 1, (v) => vectorSelectionActions()?.setFieldSpread(v), SPREAD_MIN, SPREAD_MAX, 0.25, () => !picked())}
          </Show>
        </span>
      )}
    </Show>
  );
};
