import type { FileLayerData } from '../paint-engine';

/**
 * recorder — the command-log backbone for recording & replay
 * (docs/recording-mode-spec.md, P1). A `Recorder` collects timestamped,
 * serializable engine commands; the engine pushes one per mutating operation.
 * Replay re-issues them via `PaintEngine.applyCommand`. Pixel data never enters
 * the log — only intents + input points — so recordings stay tiny vs video.
 */

/** One recorded operation: `op` names an engine method, `args` is its payload. */
export interface RecCommand {
  /** Milliseconds since record-start. */
  t: number;
  op: string;
  args: unknown;
}

/**
 * One entry on the *interaction track* — the parallel log of what the user did
 * in the UI, distinct from document-mutating commands. `pointer` = a cursor
 * sample in **document space** (drives the ghost cursor on replay); `ui` = a
 * discrete UI/menu action (drives the real stores on replay). Like commands,
 * these are pixel-free and tiny, so they ride along in the same recording.
 */
export interface RecInteraction {
  /** Milliseconds since record-start (same clock as commands). */
  t: number;
  kind: 'pointer' | 'ui';
  /** Document-space coords (kind: 'pointer'). */
  x?: number;
  y?: number;
  /** Pointer is pressed / drawing (kind: 'pointer'). */
  down?: boolean;
  /** Pointer device type, for cursor styling (kind: 'pointer'). */
  pt?: string;
  /** UI action id + payload (kind: 'ui'); replay dispatches it to the stores. */
  action?: string;
  payload?: unknown;
}

/** Starting document state a replay is rebuilt from (cropped PNGs per layer). */
export interface RecDocInit {
  width: number;
  height: number;
  /** Active layer at record-start, so the first ops target the right layer. */
  activeLayerId: string | null;
  layers: FileLayerData[];
}

/** A complete, serializable recording (structured-cloneable for IndexedDB). */
export interface Recording {
  version: 1;
  docInit: RecDocInit;
  commands: RecCommand[];
  /** Parallel UI/cursor track (optional — absent in pre-interaction recordings). */
  interactions?: RecInteraction[];
  durationMs: number;
}

export class Recorder {
  private commands: RecCommand[] = [];
  private interactions: RecInteraction[] = [];
  private readonly start: number;

  constructor(
    private readonly docInit: RecDocInit,
    private readonly now: () => number,
  ) {
    this.start = now();
  }

  push(op: string, args: unknown): void {
    this.commands.push({ t: this.now() - this.start, op, args });
  }

  /** Append an interaction-track entry (pointer sample or UI action). */
  pushInteraction(i: Omit<RecInteraction, 't'>): void {
    this.interactions.push({ t: this.now() - this.start, ...i });
  }

  get count(): number {
    return this.commands.length;
  }

  get durationMs(): number {
    return this.now() - this.start;
  }

  finish(): Recording {
    return {
      version: 1,
      docInit: this.docInit,
      commands: this.commands,
      interactions: this.interactions.length ? this.interactions : undefined,
      durationMs: this.durationMs,
    };
  }
}
