import type { Component } from 'solid-js';
import { createSignal, onMount, onCleanup, Show, For } from 'solid-js';
import Cloud from 'lucide-solid/icons/cloud';
import FileText from 'lucide-solid/icons/file-text';
import Trash2 from 'lucide-solid/icons/trash-2';
import Loader from 'lucide-solid/icons/loader';
import AlertCircle from 'lucide-solid/icons/circle-alert';
import LogOut from 'lucide-solid/icons/log-out';
import X from 'lucide-solid/icons/x';
import { cloudStorageManager } from '../../storage/cloud';
import type { AuthState, CloudFileInfo } from '../../storage/cloud';
import { pushEscape } from '../../utils/escape-stack';
import './cloud-storage-dialog.css';

/**
 * CloudStorageDialog — one combined Save / Open dialog for cloud providers
 * (Google Drive today). Provider-agnostic: it talks only to cloudStorageManager
 * and trades opaque `.happypaint` Blobs.
 *
 * Save is only offered when `getDocumentBlob` is supplied (the editor); the
 * gallery passes none, so the dialog opens straight into Open mode.
 */

export interface CloudStorageDialogProps {
  initialMode: 'save' | 'load';
  onClose: () => void;
  /** Produce the current document as a `.happypaint` Blob + default file name. */
  getDocumentBlob?: () => Promise<{ blob: Blob; name: string } | null>;
  /** Handle a downloaded `.happypaint` Blob (import to IndexedDB / open). */
  onOpenBlob: (blob: Blob, name: string) => void | Promise<void>;
}

const CloudStorageDialog: Component<CloudStorageDialogProps> = (props) => {
  const canSave = !!props.getDocumentBlob;
  const [mode, setMode] = createSignal<'save' | 'load'>(canSave ? props.initialMode : 'load');

  const [authState, setAuthState] = createSignal<AuthState>(cloudStorageManager.getAuthState());
  const [files, setFiles] = createSignal<CloudFileInfo[]>([]);
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal('');
  const [searchQuery, setSearchQuery] = createSignal('');
  const [selectedId, setSelectedId] = createSignal<string | null>(null);
  const [saveName, setSaveName] = createSignal('');
  const [saving, setSaving] = createSignal(false);
  const [signingIn, setSigningIn] = createSignal(false);
  const [nextPageToken, setNextPageToken] = createSignal<string | undefined>();
  const [confirmDeleteId, setConfirmDeleteId] = createSignal<string | null>(null);

  let searchTimer: number | undefined;

  onMount(() => onCleanup(pushEscape(() => (confirmDeleteId() ? setConfirmDeleteId(null) : props.onClose()))));

  // On open: sync auth, prefill name, load file list if signed in, subscribe.
  onMount(() => {
    setSaveName('untitled');
    void (async () => {
      const def = await props.getDocumentBlob?.();
      if (def?.name) setSaveName(def.name);
    })();

    if (authState().isAuthenticated) void loadFiles();

    const provider = cloudStorageManager.getActiveProvider();
    if (provider) {
      const unsub = provider.onAuthStateChange((s) => {
        setAuthState(s);
        if (s.isAuthenticated) void loadFiles();
        else setFiles([]);
      });
      onCleanup(unsub);
    }
  });

  async function loadFiles(pageToken?: string) {
    setLoading(true);
    setError('');
    try {
      const result = await cloudStorageManager.list({
        query: searchQuery() || undefined,
        pageToken,
        pageSize: 50,
      });
      setFiles((prev) => (pageToken ? [...prev, ...result.files] : result.files));
      setNextPageToken(result.nextPageToken);
    } catch (e) {
      setError((e as Error).message || 'Failed to load files');
    } finally {
      setLoading(false);
    }
  }

  async function handleSignIn() {
    setSigningIn(true);
    setError('');
    try {
      if (!cloudStorageManager.getActiveProvider()) {
        await cloudStorageManager.setActiveProvider('google-drive');
      }
      await cloudStorageManager.signIn();
      setAuthState(cloudStorageManager.getAuthState());
      void loadFiles();
    } catch (e) {
      setError((e as Error).message || 'Sign-in failed');
    } finally {
      setSigningIn(false);
    }
  }

  async function handleSignOut() {
    try {
      await cloudStorageManager.signOut();
      setAuthState({ isAuthenticated: false });
      setFiles([]);
    } catch (e) {
      setError((e as Error).message || 'Sign-out failed');
    }
  }

  async function handleSave() {
    if (!props.getDocumentBlob || !saveName().trim()) return;
    setSaving(true);
    setError('');
    try {
      const doc = await props.getDocumentBlob();
      if (!doc) throw new Error('Nothing to save.');

      // Overwrite if a file with the same name (or the selected one) exists.
      let overwriteId = selectedId() || undefined;
      const trimmed = saveName().trim();
      if (!overwriteId) {
        const match = files().find((f) => f.name === trimmed);
        if (match) overwriteId = match.id;
      }

      await cloudStorageManager.save(doc.blob, { fileName: trimmed, overwriteFileId: overwriteId });
      props.onClose();
    } catch (e) {
      setError((e as Error).message || 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  async function handleOpen() {
    const id = selectedId();
    if (!id) return;
    const file = files().find((f) => f.id === id);
    setLoading(true);
    setError('');
    try {
      const blob = await cloudStorageManager.load(id);
      await props.onOpenBlob(blob, file?.name || 'Imported');
      props.onClose();
    } catch (e) {
      setError((e as Error).message || 'Open failed');
      setLoading(false);
    }
  }

  async function handleDelete(id: string) {
    setError('');
    try {
      await cloudStorageManager.delete(id);
      setFiles((prev) => prev.filter((f) => f.id !== id));
      if (selectedId() === id) setSelectedId(null);
      setConfirmDeleteId(null);
    } catch (e) {
      setError((e as Error).message || 'Delete failed');
    }
  }

  function onSearchInput(e: Event) {
    setSearchQuery((e.target as HTMLInputElement).value);
    clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => void loadFiles(), 400);
  }

  const fmtDate = (iso?: string) => {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    } catch {
      return '';
    }
  };
  const fmtSize = (bytes?: number) => {
    if (!bytes) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const overwrites = () => selectedId() || files().some((f) => f.name === saveName().trim());

  return (
    <div class="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div class="dialog cloud-dialog" role="dialog" aria-label="Cloud storage">
        <div class="cloud__head">
          <h2 class="dialog__title">
            <Cloud size={18} /> Google Drive
          </h2>
          <button class="cloud__close button" onClick={props.onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <Show when={error()}>
          <div class="cloud__error">
            <AlertCircle size={15} /> {error()}
          </div>
        </Show>

        {/* Signed out */}
        <Show when={!authState().isAuthenticated}>
          <div class="cloud__signin">
            <div class="cloud__signin-icon">
              <Cloud size={30} />
            </div>
            <p>
              Sign in with Google to save and open drawings from your Drive. HappyPaint only ever
              touches files you create or open with it (<code>drive.file</code> scope), in a
              “HappyPaint” folder.
            </p>
            <button class="button button--primary" onClick={handleSignIn} disabled={signingIn()}>
              <Show when={signingIn()} fallback={<Cloud size={15} />}>
                <Loader size={15} class="cloud__spin" />
              </Show>
              {signingIn() ? 'Connecting…' : 'Sign in with Google'}
            </button>
          </div>
        </Show>

        {/* Signed in */}
        <Show when={authState().isAuthenticated}>
          <div class="cloud__auth">
            <Show
              when={authState().userAvatar}
              fallback={
                <div class="cloud__avatar cloud__avatar--ph">
                  {(authState().userName || authState().userEmail || '?')[0].toUpperCase()}
                </div>
              }
            >
              <img class="cloud__avatar" src={authState().userAvatar} alt="" referrerpolicy="no-referrer" />
            </Show>
            <div class="cloud__user">
              <Show when={authState().userName}>
                <span class="cloud__user-name">{authState().userName}</span>
              </Show>
              <Show when={authState().userEmail}>
                <span class="cloud__user-email">{authState().userEmail}</span>
              </Show>
            </div>
            <button class="button cloud__signout" onClick={handleSignOut}>
              <LogOut size={13} /> Sign out
            </button>
          </div>

          <Show when={canSave}>
            <div class="cloud__tabs">
              <button class="button" classList={{ 'is-active': mode() === 'save' }} onClick={() => setMode('save')}>
                Save
              </button>
              <button class="button" classList={{ 'is-active': mode() === 'load' }} onClick={() => setMode('load')}>
                Open
              </button>
            </div>
          </Show>

          <input
            class="cloud__search"
            type="text"
            placeholder="Search drawings…"
            value={searchQuery()}
            onInput={onSearchInput}
          />

          <div class="cloud__list">
            <Show when={loading() && files().length === 0}>
              <div class="cloud__empty">
                <Loader size={20} class="cloud__spin" /> Loading…
              </div>
            </Show>
            <Show when={!loading() && files().length === 0}>
              <div class="cloud__empty">
                <Show when={searchQuery()} fallback="No drawings saved yet.">
                  No drawings matching “{searchQuery()}”.
                </Show>
              </div>
            </Show>

            <For each={files()}>
              {(file) => (
                <div
                  class="cloud__item"
                  classList={{ 'is-selected': selectedId() === file.id }}
                  onClick={() => {
                    setSelectedId(file.id);
                    if (mode() === 'save') setSaveName(file.name);
                  }}
                  onDblClick={() => {
                    if (mode() === 'load') {
                      setSelectedId(file.id);
                      void handleOpen();
                    }
                  }}
                >
                  <FileText size={17} class="cloud__item-icon" />
                  <div class="cloud__item-info">
                    <div class="cloud__item-name">{file.name}</div>
                    <div class="cloud__item-meta">
                      {fmtDate(file.updatedAt)}
                      <Show when={file.size}> · {fmtSize(file.size)}</Show>
                    </div>
                  </div>
                  <button
                    class="cloud__item-del"
                    title="Delete"
                    aria-label={`Delete ${file.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setConfirmDeleteId(file.id);
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              )}
            </For>

            <Show when={nextPageToken()}>
              <button class="button cloud__more" onClick={() => void loadFiles(nextPageToken())}>
                Load more…
              </button>
            </Show>
          </div>

          <Show when={confirmDeleteId()}>
            <div class="cloud__confirm">
              <span>Delete this file from Drive permanently?</span>
              <div class="cloud__confirm-actions">
                <button class="button" onClick={() => setConfirmDeleteId(null)}>
                  Cancel
                </button>
                <button class="button button--danger" onClick={() => void handleDelete(confirmDeleteId()!)}>
                  Delete
                </button>
              </div>
            </div>
          </Show>

          <div class="dialog__actions cloud__actions">
            <Show when={mode() === 'save' && canSave}>
              <input
                class="cloud__name"
                type="text"
                placeholder="File name"
                value={saveName()}
                onInput={(e) => setSaveName(e.currentTarget.value)}
                onKeyDown={(e) => e.key === 'Enter' && void handleSave()}
              />
              <button class="button" onClick={props.onClose}>
                Cancel
              </button>
              <button class="button button--primary" onClick={() => void handleSave()} disabled={saving() || !saveName().trim()}>
                <Show when={saving()}>
                  <Loader size={14} class="cloud__spin" />
                </Show>
                {overwrites() ? 'Overwrite' : 'Save'}
              </button>
            </Show>
            <Show when={mode() === 'load'}>
              <button class="button" onClick={props.onClose}>
                Cancel
              </button>
              <button class="button button--primary" onClick={() => void handleOpen()} disabled={!selectedId() || loading()}>
                Open
              </button>
            </Show>
          </div>
        </Show>
      </div>
    </div>
  );
};

export default CloudStorageDialog;
