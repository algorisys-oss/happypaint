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
  /** Handed to the browser's downloads — no file to write back to. */
  | { kind: 'downloaded'; name: string }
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

function download(blob: Blob, filename: string): SaveOutcome {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return { kind: 'downloaded', name: filename };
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
  let target: Target | null;
  try {
    target = await pickTarget(filename, format);
    if (!target) return { kind: 'cancelled' };
    await target.write(blob);
  } catch (e) {
    if (savePicker() || tauriInvoke()) console.warn('[save] dialog save failed, downloading instead:', e);
    return download(blob, filename);
  }
  if (key) remembered.set(key, target);
  return { kind: 'saved', name: target.name };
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
