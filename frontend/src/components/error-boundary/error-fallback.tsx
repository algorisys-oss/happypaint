import type { Component } from 'solid-js';
import { Show, createSignal } from 'solid-js';
import { isGraphicsLost } from '../../engine/renderer/gl-utils';
import { buildReport, copyText, graphicsBlocked, logHealth } from '../../utils/diagnostics';

/**
 * ErrorFallback — the recovery screen shown by the app-shell <ErrorBoundary>
 * when a route/component throws while rendering, instead of a blank white page.
 * Reassures that work autosaves, offers Reload (reliable) and Try again (re-runs
 * the failed render), and reveals the error/stack on demand for bug reports.
 */
export const ErrorFallback: Component<{ err: unknown; reset: () => void }> = (props) => {
  const [details, setDetails] = createSignal(false);
  const [copied, setCopied] = createSignal<'idle' | 'ok' | 'fail'>('idle');
  // v0.252.14: a fresh context born lost means the browser has switched
  // WebGL off until it restarts — Reload and Try again cannot help then.
  const blocked = isGraphicsLost(props.err) && graphicsBlocked();
  // Into the health log, so a report made after the reload still has it.
  logHealth(
    isGraphicsLost(props.err) ? 'graphics-unavailable' : 'error',
    `${props.err instanceof Error ? `${props.err.name}: ${props.err.message}` : String(props.err)}${blocked ? ' [new contexts born lost]' : ''}`,
  );
  const copyReport = async () => setCopied((await copyText(buildReport(props.err))) ? 'ok' : 'fail');
  const message = () => (props.err instanceof Error ? props.err.message : String(props.err));
  const stack = () => (props.err instanceof Error ? props.err.stack ?? '' : '');

  return (
    <div class="error-screen" role="alert">
      <div class="error-screen__card">
        <Show
          when={isGraphicsLost(props.err)}
          fallback={
            <>
              <h1 class="error-screen__title">Something went wrong</h1>
              <p class="error-screen__body">
                The app hit an unexpected error. Your work is autosaved, so reloading should
                bring your drawing back where you left it.
              </p>
            </>
          }
        >
          {/* v0.241.11: the device reset WebGL (iPad under memory pressure). */}
          {/* v0.252.7: not only low memory — it happened on a 13" iPad Pro too. */}
          <Show
            when={blocked}
            fallback={
              <>
                <h1 class="error-screen__title">The graphics were reset</h1>
                <p class="error-screen__body">
                  The browser stopped this page's graphics. It happens most on iPad, when
                  memory runs low or too many pages use graphics at once. Your work is
                  autosaved. Reload to open your drawing again. If it keeps happening, close
                  other tabs, and use Copy report to send us the details.
                </p>
              </>
            }
          >
            <h1 class="error-screen__title" data-testid="graphics-blocked">The browser has turned graphics off</h1>
            <p class="error-screen__body">
              After a graphics reset, Safari (and every browser on iPad) can keep graphics
              off for all pages until it restarts, so reloading will not help. Your work is
              autosaved. Close the browser fully — on iPad, swipe it away in the app
              switcher — then open HappyPaint again. If that does not help, restart the
              device. Copy report first if you want to send us the details.
            </p>
          </Show>
        </Show>
        <div class="error-screen__actions">
          <button class={blocked ? 'button' : 'button button--primary'} onClick={() => location.reload()}>
            {blocked ? 'Reload anyway' : 'Reload app'}
          </button>
          <Show when={!blocked}>
            <button class="button" onClick={() => props.reset()}>
              Try again
            </button>
          </Show>
          {/* v0.241.13: version, device, GPU, the error and recent problems —
              to paste into a bug report. Nothing is sent anywhere. */}
          <button class="button" data-testid="copy-report" onClick={() => void copyReport()}>
            {copied() === 'ok' ? 'Report copied' : copied() === 'fail' ? 'Could not copy — see details' : 'Copy report'}
          </button>
        </div>
        <button class="error-screen__toggle" onClick={() => setDetails((v) => !v)}>
          {details() ? 'Hide' : 'Show'} technical details
        </button>
        <Show when={details()}>
          <pre class="error-screen__details">{[message(), stack()].filter(Boolean).join('\n\n')}</pre>
        </Show>
      </div>
    </div>
  );
};

export default ErrorFallback;
