import type { Component } from 'solid-js';
import { Show } from 'solid-js';
import { useRegisterSW } from 'virtual:pwa-register/solid';

/**
 * PwaUpdate — surfaces a "New version available" toast when a fresh build has
 * been deployed. The service worker is registered in `prompt` mode (see
 * vite.config), so a new SW installs in the background but does NOT take over
 * until the user accepts — assets never swap mid-stroke. "Reload" activates the
 * waiting SW and reloads into the new version; "Later" dismisses (the update is
 * still applied on the next natural load). Registration lives here (not the
 * injected script) so we own these callbacks.
 */
const PwaUpdate: Component = () => {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  return (
    <Show when={needRefresh()}>
      <div class="pwa-toast" role="alert" aria-live="assertive">
        <span class="pwa-toast__msg">New version available</span>
        <button
          class="button button--primary pwa-toast__btn"
          onClick={() => void updateServiceWorker(true)}
        >
          Reload
        </button>
        <button
          class="button button--ghost pwa-toast__btn"
          onClick={() => setNeedRefresh(false)}
        >
          Later
        </button>
      </div>
    </Show>
  );
};

export default PwaUpdate;
