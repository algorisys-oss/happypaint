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
  durationMs: number;
}

export class Recorder {
  private commands: RecCommand[] = [];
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
      durationMs: this.durationMs,
    };
  }
}
