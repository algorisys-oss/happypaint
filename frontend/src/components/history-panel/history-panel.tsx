import { type Component, createEffect, For, on, Show } from 'solid-js';
import { goToHistoryStep, historyState } from '../../state/history-store';
import { adjustmentsState } from '../../state/adjustments-store';
import { toggleHistoryPanel } from '../../state/ui-store';
import { createDockableWindow } from '../dock/dockable-window';
import './history-panel.css';

/**
 * Undo History — Krita's and Photoshop's history docker (docs/pro-workspace-
 * spec.md, phase 3). Every kept undo step by name, oldest at the top; the
 * current state is highlighted and the steps after it (the redo branch) are
 * dimmed. Click a row to go back — or forward — to that point; each step it
 * passes is one ordinary undo or redo, so Ctrl+Z / Ctrl+Y still walk the same
 * list. A new edit after going back drops the dimmed rows, as redo always did.
 *
 * The names come from the engine (`History.labels`); a step pushed without a
 * name shows as "Edit".
 */

const shell = createDockableWindow({
  id: 'history',
  label: 'Undo History',
  posKey: 'happypaint:history-panel-pos',
  defaultPos: () => ({ x: Math.max(16, (typeof window !== 'undefined' ? window.innerWidth : 1280) - 560), y: 140 }),
  close: () => toggleHistoryPanel(false),
});
export const historyDrag = shell.drag;
export const setHistoryPanelEl = shell.setEl;

export const HistoryPanelBody: Component<{ docked?: boolean }> = (props) => {
  let list: HTMLOListElement | undefined;
  const done = () => historyState.labels.undo;
  const undone = () => historyState.labels.redo;
  /** Going back is off while an adjustment panel owns undo (history-store). */
  const blocked = () => adjustmentsState.activeKind !== null;

  // Keep the current row in view as steps are added or walked.
  createEffect(
    on(
      () => [done().length, undone().length] as const,
      () => queueMicrotask(() => list?.querySelector('.is-current')?.scrollIntoView({ block: 'nearest' })),
    ),
  );

  const Row: Component<{ index: number; label: string; state: 'done' | 'current' | 'undone'; start?: boolean }> = (row) => (
    <li>
      <button
        type="button"
        class="history__row"
        classList={{
          'is-current': row.state === 'current',
          'is-undone': row.state === 'undone',
          'history__row--start': !!row.start,
        }}
        data-testid={`history-row-${row.index}`}
        aria-current={row.state === 'current' ? 'step' : undefined}
        disabled={blocked()}
        onClick={() => goToHistoryStep(row.index)}
      >
        {row.label}
      </button>
    </li>
  );

  return (
    <>
      <shell.Title docked={props.docked} />
      <div class="history__body" data-testid="history-body">
        <Show when={blocked()}>
          <p class="history__note">Close the adjustment to go back in history.</p>
        </Show>
        <ol class="history__list" ref={list} aria-label="Undo steps, oldest first">
          {/* Row 0 is the state before every kept step. When older steps were
              dropped for the step limit or memory, it is not the blank canvas. */}
          <Row
            index={0}
            start
            label={historyState.stats.steps && historyState.stats.memoryLimited ? 'Oldest kept state' : 'Start'}
            state={done().length === 0 ? 'current' : 'done'}
          />
          <For each={done()}>
            {(label, i) => <Row index={i() + 1} label={label} state={i() === done().length - 1 ? 'current' : 'done'} />}
          </For>
          <For each={undone()}>{(label, i) => <Row index={done().length + i() + 1} label={label} state="undone" />}</For>
        </ol>
        <p class="history__foot" data-testid="history-count">
          {done().length} {done().length === 1 ? 'step' : 'steps'}
          <Show when={undone().length}> · {undone().length} to redo</Show>
        </p>
      </div>
    </>
  );
};

const HistoryPanel: Component = () => (
  <shell.Window>
    <HistoryPanelBody />
  </shell.Window>
);

export default HistoryPanel;
