import { A } from '@solidjs/router';
import { createResource, createSignal, Match, onCleanup, Show, Switch, type Component } from 'solid-js';
import { docOwnership } from '../../storage/doc-ownership';
import { getDocument, getDocumentMeta, putDocument } from '../../storage/document-db';
import { APP_VERSION } from '../../utils/app-version';
import { checkForUpdatesNow, updateCheckMessage } from '../pwa-update/check-updates';

/**
 * What the editor shows instead of a drawing this tab may not edit (review
 * F11): it is open in another tab, it just moved to another tab, or another
 * tab saved it while this one was editing (this tab's version was kept as a
 * conflict copy). See storage/doc-ownership.ts and storage/doc-revision.ts.
 */
export interface ElsewhereInfo {
  id: string;
  name: string;
  why: 'elsewhere' | 'moved' | 'conflict' | 'newer';
  /** For `conflict`: the gallery drawing that holds this tab's version. */
  copy?: { id: string; name: string };
  /** For `conflict`: the drawing was deleted elsewhere, not saved. */
  deleted?: boolean;
  /**
   * For `newer` (and a `conflict` it caused): the newer app version that saved
   * the drawing (R2). This version would drop what that one added, so it
   * doesn't open the drawing; updating, or a copy, are the ways on.
   */
  newer?: string;
}

type Phase = 'idle' | 'asking' | 'refused' | 'timeout' | 'copying' | 'copy-failed' | 'checking';

const DocElsewhere: Component<{
  info: ElsewhereInfo;
  /** Open this drawing here, from storage (this tab now owns it). */
  onOpenHere: () => void;
  /** Open another drawing (a copy). */
  onOpenDoc: (id: string) => void;
}> = (props) => {
  const [phase, setPhase] = createSignal<Phase>('idle');
  /**
   * For `newer`: the drawing's gallery thumbnail, which the newer version made
   * at its last save — current, and the one picture of it this version can
   * show without rendering what it doesn't know (R4 follow-up).
   */
  const [thumb] = createResource(
    () => (props.info.why === 'newer' ? props.info.id : null),
    async (id) => {
      const blob = (await getDocumentMeta(id).catch(() => null))?.thumbnail;
      return blob ? URL.createObjectURL(blob) : null;
    },
  );
  onCleanup(() => {
    const url = thumb();
    if (url) URL.revokeObjectURL(url);
  });
  const title = () => `“${props.info.name || 'Untitled'}”`;

  const editHere = async () => {
    setPhase('asking');
    const r = await docOwnership().requestHandover(props.info.id);
    if (r === 'handed') props.onOpenHere();
    else setPhase(r);
  };
  const takeOver = async () => {
    setPhase('asking');
    if (await docOwnership().takeOver(props.info.id)) props.onOpenHere();
    else setPhase('timeout');
  };
  const [updateNote, setUpdateNote] = createSignal<string | null>(null);
  const update = async () => {
    setPhase('checking');
    setUpdateNote('Checking for updates…');
    const r = await checkForUpdatesNow();
    setUpdateNote(updateCheckMessage(r) ?? 'Update found — follow the update card to install it.');
    setPhase('idle');
  };
  const openCopy = async () => {
    setPhase('copying');
    try {
      const stored = await getDocument(props.info.id);
      if (!stored) throw new Error('drawing is gone');
      const id = crypto.randomUUID();
      await putDocument(
        { ...stored.meta, id, name: `${stored.meta.name} copy`, createdWith: stored.meta.createdWith ?? null, updatedAt: Date.now(), projectId: null },
        { ...stored.data, id },
      );
      props.onOpenDoc(id);
    } catch (err) {
      console.error('[elsewhere] copy failed:', err);
      setPhase('copy-failed');
    }
  };

  return (
    <div class="editor editor--message">
      <div class="doc-elsewhere" role="alertdialog" aria-labelledby="doc-elsewhere-title">
        <Switch>
          <Match when={props.info.why === 'conflict'}>
            <h2 id="doc-elsewhere-title">
              {title()} was {props.info.deleted ? 'deleted' : props.info.newer ? `saved by a newer happypaint (v${props.info.newer})` : 'saved'}{' '}
              {props.info.newer ? 'meanwhile' : 'from another tab meanwhile'}
            </h2>
            <p>
              Nothing was overwritten. Your version from this tab is in the gallery as “{props.info.copy?.name}”.
            </p>
            <div class="doc-elsewhere__actions">
              <Show when={props.info.copy}>
                {(copy) => (
                  <button type="button" class="button button--primary" onClick={() => props.onOpenDoc(copy().id)}>
                    Open your version
                  </button>
                )}
              </Show>
              <Show when={!props.info.deleted}>
                <button type="button" class="button" onClick={() => props.onOpenHere()}>
                  Open the saved drawing
                </button>
              </Show>
              <A href="/" class="button">
                Back to gallery
              </A>
            </div>
          </Match>
          <Match when={props.info.why === 'newer'}>
            <h2 id="doc-elsewhere-title">{title()} was saved by a newer happypaint</h2>
            <p>
              It was last saved by version {props.info.newer}; this is version {APP_VERSION}. Opening it here could
              lose the parts this version doesn't know about, so it stays closed. Update happypaint to open it.
            </p>
            <Show when={thumb()}>
              {(url) => (
                <img class="doc-elsewhere__thumb" src={url()} alt={`${title()} as it was last saved`} data-testid="newer-thumbnail" />
              )}
            </Show>
            <Show when={updateNote()}>{(note) => <p class="doc-elsewhere__note">{note()}</p>}</Show>
            <Show when={phase() === 'copy-failed'}>
              <p class="doc-elsewhere__note">Couldn't make a copy. Try again in a moment.</p>
            </Show>
            <div class="doc-elsewhere__actions">
              <button
                type="button"
                class="button button--primary"
                disabled={phase() === 'checking' || phase() === 'copying'}
                onClick={() => void update()}
              >
                {phase() === 'checking' ? 'Checking…' : 'Update happypaint'}
              </button>
              <button
                type="button"
                class="button"
                disabled={phase() === 'checking' || phase() === 'copying'}
                onClick={() => void openCopy()}
                title="A new drawing to edit in this version. The original stays as it is; the copy may lose what the newer version added."
              >
                Open a copy anyway
              </button>
              <A href="/" class="button">
                Back to gallery
              </A>
            </div>
          </Match>
          <Match when>
            <h2 id="doc-elsewhere-title">
              {title()} is {props.info.why === 'moved' ? 'now open' : 'open'} in another tab
            </h2>
            <p>
              <Show
                when={props.info.why === 'moved'}
                fallback="A drawing is edited in one tab at a time, so two tabs never save over each other."
              >
                Your changes here were saved before it moved.
              </Show>
            </p>
            <Show when={phase() === 'refused'}>
              <p class="doc-elsewhere__note">
                The other tab couldn't save its changes, so it kept the drawing. Try again in a moment.
              </p>
            </Show>
            <Show when={phase() === 'timeout'}>
              <p class="doc-elsewhere__note">
                The other tab isn't answering — it may be asleep in the background. Taking over is safe: if
                that tab saves later, its version is kept as a separate drawing.
              </p>
            </Show>
            <Show when={phase() === 'copy-failed'}>
              <p class="doc-elsewhere__note">Couldn't make a copy. Try again in a moment.</p>
            </Show>
            <div class="doc-elsewhere__actions">
              <Show
                when={phase() === 'timeout'}
                fallback={
                  <button
                    type="button"
                    class="button button--primary"
                    disabled={phase() === 'asking' || phase() === 'copying'}
                    onClick={() => void editHere()}
                  >
                    {phase() === 'asking' ? 'Waiting for the other tab…' : 'Edit here instead'}
                  </button>
                }
              >
                <button type="button" class="button button--primary" onClick={() => void takeOver()}>
                  Take over
                </button>
              </Show>
              <button
                type="button"
                class="button"
                disabled={phase() === 'asking' || phase() === 'copying'}
                onClick={() => void openCopy()}
                title="A new drawing, from what was last saved"
              >
                Open a copy here
              </button>
              <A href="/" class="button">
                Back to gallery
              </A>
            </div>
          </Match>
        </Switch>
      </div>
    </div>
  );
};

export default DocElsewhere;
