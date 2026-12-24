/**
 * save-file — Save and Save As for files the user keeps on their own disk.
 *
 * Three backends, picked at call time:
 *  - **desktop (Tauri)**: the native Save dialog via two app commands
 *    (`desktop/src-tauri/src/lib.rs`). The webview has no File System Access,
 *    so without these the desktop build could only download.
 *  - **File System Access** (Chromium): `showSaveFilePicker`.
 *  - **download** (Firefox, Safari): an `<a download>` — the browser decides
 *    where it lands, and there is nothing to write back to later.
 *
 * Every file the app hands the user goes through here — documents, and every
 * export (images, PDF/SVG/PSD, animation, brushes, palettes, recordings). An
 * `<a download>` anywhere else bypasses the dialog and drops the file in
 * Downloads; `save-file.test.ts` fails if one appears.
 *
 * Exports use `saveRendered`: the dialog opens first, then the file is made.
 * Chromium lets `showSaveFilePicker` open only shortly after the click that
 * asked for it, and a large render can outlast that; a cancel also costs no
 * rendering.
 *
 * Save As always asks. Save writes straight back to the file the user last
 * chose for `key` (a document id), asking only the first time — remembered for
 * this session only: a stored FileSystemFileHandle needs its permission
 * re-granted after a reload, and the desktop's picked path lives in the app
 * process, so a reload would start over either way.
 */

export interface SaveFormat {
  /** Shown in the dialog's file-type list, e.g. "HappyPaint document". */
  description: string;
  mime: string;
  /** With the dot: ".happypaint". */
  ext: string;
}

export type SaveOutcome =
  /** Written to a file the user chose; `name` is that file's name. */
  | { kind: 'saved'; name: string }
  /** Handed to the browser's downloads — no file to write back to.
   *  `fallback`: a Save dialog exists here but failed, so the user did not get
   *  to choose; worth telling them where the file went. */
  | { kind: 'downloaded'; name: string; fallback?: true }
  | { kind: 'cancelled' };

interface Target {
  name: string;
  write(blob: Blob): Promise<void>;
}

type Invoke = (cmd: string, args?: unknown, options?: { headers: Record<string, string> }) => Promise<unknown>;
type SavePicker = (o: unknown) => Promise<FileSystemFileHandle>;

const remembered = new Map<string, Target>();

const tauriInvoke = (): Invoke | undefined =>
  (globalThis as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__?.core?.invoke;

const savePicker = (): SavePicker | undefined =>
  (globalThis as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;

const isAbort = (e: unknown) => (e as DOMException)?.name === 'AbortError';

/** Ask the user where to save. null = cancelled; throws when no dialog works. */
async function pickTarget(filename: string, format: SaveFormat): Promise<Target | null> {
  const invoke = tauriInvoke();
  if (invoke) {
    const picked = (await invoke('pick_save_path', {
      suggestedName: filename,
      description: format.description,
      extension: format.ext,
    })) as { id: number; name: string } | null;
    if (!picked) return null;
    return {
      name: picked.name,
      write: async (blob) => {
        await invoke('write_save_target', new Uint8Array(await blob.arrayBuffer()), {
          headers: { 'x-save-target': String(picked.id) },
        });
      },
    };
  }
  const picker = savePicker();
  if (!picker) throw new Error('no save dialog');
  try {
    const handle = await picker({
      suggestedName: filename,
      types: [{ description: format.description, accept: { [format.mime]: [format.ext] } }],
    });
    return {
      name: handle.name,
      write: async (blob) => {
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
      },
    };
  } catch (e) {
    if (isAbort(e)) return null;
    throw e;
  }
}

function download(blob: Blob, filename: string, fallback = false): SaveOutcome {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return fallback ? { kind: 'downloaded', name: filename, fallback: true } : { kind: 'downloaded', name: filename };
}

/** Where a file will go: a picked target, the browser's downloads (no dialog
 *  here at all), or downloads because the dialog failed. null = cancelled. */
type Choice = Target | 'download' | 'fallback' | null;

async function choose(filename: string, format: SaveFormat): Promise<Choice> {
  if (!savePicker() && !tauriInvoke()) return 'download';
  try {
    return await pickTarget(filename, format);
  } catch (e) {
    console.warn('[save] save dialog failed, downloading instead:', e);
    return 'fallback';
  }
}

async function writeTo(choice: Target | 'download' | 'fallback', blob: Blob, filename: string): Promise<SaveOutcome> {
  if (choice === 'download') return download(blob, filename);
  if (choice === 'fallback') return download(blob, filename, true);
  try {
    await choice.write(blob);
    return { kind: 'saved', name: choice.name };
  } catch (e) {
    console.warn('[save] could not write the chosen file, downloading instead:', e);
    return download(blob, filename, true);
  }
}

/**
 * Ask where to save `blob`, then write it. With a `key`, the chosen file
 * becomes that key's target for later `saveFile` calls.
 *
 * Any failure other than the user cancelling falls back to a download, so the
 * work always ends up somewhere.
 */
export async function saveFileAs(
  blob: Blob,
  filename: string,
  format: SaveFormat,
  key?: string,
): Promise<SaveOutcome> {
  const choice = await choose(filename, format);
  if (!choice) return { kind: 'cancelled' };
  const out = await writeTo(choice, blob, filename);
  if (key && out.kind === 'saved' && typeof choice === 'object') remembered.set(key, choice);
  return out;
}

/** A file the user has chosen but that is not written yet. */
export interface PendingSave {
  /** Write the finished file to where the user chose (or download it). */
  write(blob: Blob): Promise<SaveOutcome>;
}

/**
 * Step one of an export: ask where to save. null = cancelled. Call it before
 * any slow work, then `write` once the file is made.
 */
export async function askWhereToSave(filename: string, format: SaveFormat): Promise<PendingSave | null> {
  const choice = await choose(filename, format);
  return choice && { write: (blob) => writeTo(choice, blob, filename) };
}

/**
 * Export: ask where to save first, then `render` the file and write it there.
 * Cancelling the dialog never calls `render`. A `render` that gives nothing
 * (e.g. the drawing could not be read) writes nothing and reads as cancelled;
 * one that throws propagates, for the caller to report.
 */
export async function saveRendered(
  filename: string,
  format: SaveFormat,
  render: () => Blob | null | undefined | Promise<Blob | null | undefined>,
): Promise<SaveOutcome> {
  const pending = await askWhereToSave(filename, format);
  if (!pending) return { kind: 'cancelled' };
  const blob = await render();
  if (!blob) return { kind: 'cancelled' };
  return pending.write(blob);
}

/**
 * Write `blob` back to the file `key` was last saved to, without asking; the
 * first time (or if that file can no longer be written) this is Save As.
 */
export async function saveFile(blob: Blob, filename: string, format: SaveFormat, key: string): Promise<SaveOutcome> {
  const target = remembered.get(key);
  if (target) {
    try {
      await target.write(blob);
      return { kind: 'saved', name: target.name };
    } catch (e) {
      console.warn('[save] could not write the saved file, asking again:', e);
      remembered.delete(key);
    }
  }
  return saveFileAs(blob, filename, format, key);
}

/**
 * Save (or, `asNew`, Save As) a file that is slow to make: ask where first —
 * only when there is no file to write back to — then `render` and write it.
 * The dialog used to wait for the file: a big 16-bit drawing took minutes
 * before it appeared (artist report 2026-12-24), and in Chromium a dialog
 * opened that long after the click is refused. Cancelling never renders.
 * `render` giving nothing writes nothing and reads as cancelled.
 */
export async function saveFileRendered(
  filename: string,
  format: SaveFormat,
  key: string,
  asNew: boolean,
  render: () => Promise<Blob | null | undefined>,
): Promise<SaveOutcome> {
  const known = asNew ? undefined : remembered.get(key);
  const choice = known ?? (await choose(filename, format));
  if (!choice) return { kind: 'cancelled' };
  const blob = await render();
  if (!blob) return { kind: 'cancelled' };
  if (known) {
    try {
      await known.write(blob);
      return { kind: 'saved', name: known.name };
    } catch (e) {
      // The file went away (moved, read-only, drive gone): ask again.
      console.warn('[save] could not write the saved file, asking again:', e);
      remembered.delete(key);
      return saveFileAs(blob, filename, format, key);
    }
  }
  const out = await writeTo(choice, blob, filename);
  if (out.kind === 'saved' && typeof choice === 'object') remembered.set(key, choice);
  return out;
}

/**
 * What to tell the user about where a file went, or null when there is
 * nothing to add (saved where they chose, cancelled, or a plain browser
 * download they expect). A fallback download is the one case worth a word:
 * they were not asked, so they would not know where to look.
 */
export function fallbackNote(out: SaveOutcome): string | null {
  return out.kind === 'downloaded' && out.fallback
    ? `Couldn't open the Save dialog — ${out.name} was saved to your Downloads folder instead.`
    : null;
}
