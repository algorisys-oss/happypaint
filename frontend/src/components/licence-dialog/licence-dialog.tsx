import type { Component } from 'solid-js';
import { createEffect, createSignal, Match, onCleanup, Show, Switch } from 'solid-js';
import X from 'lucide-solid/icons/x';
import Brush from 'lucide-solid/icons/brush';
import Wifi from 'lucide-solid/icons/wifi';
import WifiOff from 'lucide-solid/icons/wifi-off';
import BadgeCheck from 'lucide-solid/icons/badge-check';
import RefreshCw from 'lucide-solid/icons/refresh-cw';
import { pushEscape } from '../../utils/escape-stack';
import { isOnline } from '../../utils/online-status';
import { flashNotice } from '../../state/ui-store';
import { formatKey, KEY_PLACEHOLDER, maskKey } from '../../licence/licence';
import {
  activateLicence,
  clearLicenceError,
  currentLicenceStatus,
  licenceState,
  recheckLicence,
  removeLicence,
} from '../../state/licence-store';
import './licence-dialog.css';

/**
 * LicenceDialog — activate HappyPaint with the email used at purchase and the
 * licence key from the receipt, and see the licence's state afterwards. The
 * header shows whether the device is online: activation and "Check now" need
 * the internet; an activated licence keeps working offline
 * (state/licence-store.ts).
 *
 * Mounted once in the app shell (like AboutDialog), opened from the gallery
 * footer, Help ▸ Licence, the command palette and the About dialog.
 */

const [open, setOpen] = createSignal(false);
/** Reactive: is the Licence dialog open? */
export const isLicenceOpen = open;
export function openLicence(): void {
  setOpen(true);
}
export function closeLicence(): void {
  setOpen(false);
}

const dateFmt = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

const LicenceDialog: Component = () => {
  const [email, setEmail] = createSignal('');
  const [key, setKey] = createSignal('');
  const [confirmRemove, setConfirmRemove] = createSignal(false);

  createEffect(() => {
    if (!open()) return;
    onCleanup(pushEscape(() => closeLicence()));
    // Opening is a good moment to confirm a stored licence (no-op when not due
    // or offline).
    void recheckLicence();
    onCleanup(() => {
      setConfirmRemove(false);
      clearLicenceError();
    });
  });

  const status = currentLicenceStatus;
  const showForm = () => {
    const k = status().kind;
    return k === 'none' || k === 'revoked';
  };

  const submit = async (e: Event) => {
    e.preventDefault();
    if (await activateLicence(email(), key())) {
      setKey('');
    }
  };

  return (
    <Show when={open()}>
      <div class="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && closeLicence()}>
        <div class="dialog dialog--licence" role="dialog" aria-modal="true" aria-label="HappyPaint licence">
          <header class="licence__head">
            <span class="licence__logo" aria-hidden="true">
              <Brush size={22} />
            </span>
            <span class="licence__brand">
              <span class="licence__name">HappyPaint</span>
              <span class="licence__tagline">Unleash your creativity</span>
            </span>
            <span
              class="licence__net"
              classList={{ 'licence__net--off': !isOnline() }}
              role="status"
              aria-live="polite"
              data-testid="licence-net"
            >
              <Show when={isOnline()} fallback={<WifiOff size={14} />}>
                <Wifi size={14} />
              </Show>
              {isOnline() ? 'Online' : 'Offline'}
            </span>
            <button class="licence__close" onClick={() => closeLicence()} aria-label="Close" data-tip="Close">
              <X size={18} />
            </button>
          </header>

          <hr class="licence__rule" />

          <Switch>
            <Match when={status().kind === 'active' || status().kind === 'lapsed'}>
              <section class="licence__status" data-testid="licence-status">
                <h2 class="licence__title">
                  <BadgeCheck size={20} class="licence__ok-icon" />
                  {status().kind === 'active' ? 'Licence active' : 'Licence needs a check'}
                </h2>
                <dl class="licence__facts">
                  <dt>Email</dt>
                  <dd>{licenceState.record?.email}</dd>
                  <dt>Licence key</dt>
                  <dd class="licence__mono">{maskKey(licenceState.record?.key ?? '')}</dd>
                  <dt>Activated</dt>
                  <dd>{dateFmt(licenceState.record?.activatedAt ?? 0)}</dd>
                  <dt>Last confirmed</dt>
                  <dd>{dateFmt(licenceState.record?.validatedAt ?? 0)}</dd>
                </dl>
                <Switch>
                  <Match when={status().kind === 'lapsed'}>
                    <p class="licence__warn">
                      Premium features are paused: this device has not reached the licence server for a while.
                      Connect to the internet and press Check now.
                    </p>
                  </Match>
                  <Match when={!isOnline()}>
                    <p class="licence__note">
                      Working offline. Your licence keeps working; connect within{' '}
                      {(status() as { daysLeft: number }).daysLeft} days so it can be confirmed.
                    </p>
                  </Match>
                </Switch>
                <Show when={licenceState.error}>
                  <p class="licence__error" role="alert">{licenceState.error}</p>
                </Show>
                <div class="licence__row">
                  <button
                    class="button"
                    disabled={!isOnline() || licenceState.busy}
                    onClick={() => void recheckLicence(true)}
                    data-tip={isOnline() ? 'Confirm the licence with the server now' : 'Connect to the internet to check'}
                  >
                    <RefreshCw size={14} classList={{ 'licence__spin': licenceState.busy }} />
                    Check now
                  </button>
                  <Show
                    when={confirmRemove()}
                    fallback={
                      <button class="button licence__remove" onClick={() => setConfirmRemove(true)}>
                        Remove from this device
                      </button>
                    }
                  >
                    <button
                      class="button button--danger"
                      disabled={licenceState.busy}
                      onClick={async () => {
                        const r = await removeLicence();
                        flashNotice(
                          r === 'released'
                            ? 'Licence removed. You can activate it on another device now.'
                            : 'Licence removed here, but the server could not be reached, so its seat is still in use. Write to support@algorisys.com to free it.',
                        );
                      }}
                    >
                      Yes, remove
                    </button>
                    <button class="button" onClick={() => setConfirmRemove(false)}>
                      Keep
                    </button>
                  </Show>
                </div>
              </section>
            </Match>

            <Match when={showForm()}>
              <form class="licence__form" onSubmit={submit} novalidate>
                <h2 class="licence__title">Activate your licence</h2>
                <Show when={status().kind === 'revoked'}>
                  <p class="licence__warn" role="alert">
                    {(status() as { message?: string }).message || 'This licence is no longer valid.'} Enter a
                    valid licence key to continue using premium features.
                  </p>
                </Show>
                <p class="licence__lead">
                  Enter your registered email address and the licence key received during purchase.
                </p>
                <label class="dialog__field licence__field">
                  Email address
                  <input
                    type="email"
                    name="email"
                    autocomplete="email"
                    placeholder="customer@example.com"
                    value={email()}
                    onInput={(e) => setEmail(e.currentTarget.value)}
                    disabled={licenceState.busy}
                  />
                </label>
                <label class="dialog__field licence__field">
                  Licence key
                  <input
                    type="text"
                    name="licence-key"
                    autocomplete="off"
                    autocapitalize="characters"
                    spellcheck={false}
                    class="licence__mono"
                    placeholder={KEY_PLACEHOLDER}
                    value={key()}
                    onInput={(e) => {
                      const f = formatKey(e.currentTarget.value);
                      setKey(f);
                      // Keep the field showing the formatted value (and the caret at the end).
                      if (e.currentTarget.value !== f) e.currentTarget.value = f;
                    }}
                    disabled={licenceState.busy}
                  />
                </label>
                <Show when={licenceState.error}>
                  <p class="licence__error" role="alert">{licenceState.error}</p>
                </Show>
                <button
                  type="submit"
                  class="licence__activate"
                  disabled={licenceState.busy || !isOnline()}
                >
                  {licenceState.busy ? 'Activating…' : 'Activate HappyPaint'}
                </button>
                <Show when={!isOnline()}>
                  <p class="licence__note licence__center">You are offline. Connect to the internet to activate.</p>
                </Show>
                <p class="licence__center licence__small">One-time purchase. Lifetime access.</p>
              </form>
            </Match>
          </Switch>

          <hr class="licence__rule" />
          <p class="licence__privacy">
            Activation sends only your email, licence key and a random ID for this device to the licence server. Your
            drawings never leave this device.
          </p>
        </div>
      </div>
    </Show>
  );
};

export default LicenceDialog;
