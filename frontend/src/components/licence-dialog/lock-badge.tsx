import { type Component, Show } from 'solid-js';
import Lock from 'lucide-solid/icons/lock';
import { featureLocked, type FeatureId } from '../../state/features';
import './locked-prompt.css';

/**
 * A small lock on a control whose feature needs a licence (state/features.ts).
 * Shown only while it is locked; the control still works — using it shows
 * the prompt with the way to enter a licence.
 */
export const LockBadge: Component<{ feature: FeatureId; inline?: boolean }> = (props) => (
  <Show when={featureLocked(props.feature)}>
    <span class="lock-badge" classList={{ 'lock-badge--inline': !!props.inline }} aria-label="Needs a licence" data-testid={`lock-${props.feature}`}>
      <Lock size={9} />
    </span>
  </Show>
);
