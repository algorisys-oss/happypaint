import { type Component, Show } from 'solid-js';
import Lock from 'lucide-solid/icons/lock';
import { dismissLockedPrompt, FEATURES, lockedPrompt, lockedPromptText, type FeatureId } from '../../state/features';
import { openLicence } from './licence-dialog';
import './locked-prompt.css';

/**
 * LockedPrompt — what a licensed feature says when it is used without a
 * licence (`requireFeature`, state/features.ts): a short toast with a button
 * that opens the Licence dialog. Non-modal, and it goes away by itself.
 * Mounted once in the app shell.
 */
const LockedPrompt: Component = () => (
  <Show when={lockedPrompt()}>
    {(id) => (
      <div class="locked-prompt" role="status" aria-live="polite" data-testid="locked-prompt">
        <Lock size={14} />
        <span>{lockedPromptText() ?? `${id() === 'layers' ? 'More layers' : FEATURES[id() as FeatureId].label} needs a happypaint licence.`}</span>
        <button
          type="button"
          class="button button--primary locked-prompt__go"
          data-testid="locked-prompt-licence"
          onClick={() => {
            dismissLockedPrompt();
            openLicence();
          }}
        >
          Enter licence
        </button>
        <button type="button" class="button button--ghost locked-prompt__close" aria-label="Dismiss" onClick={dismissLockedPrompt}>
          ×
        </button>
      </div>
    )}
  </Show>
);

export default LockedPrompt;
