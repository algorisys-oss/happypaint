import type { Component } from 'solid-js';
import { createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import X from 'lucide-solid/icons/x';
import Info from 'lucide-solid/icons/info';
import ExternalLink from 'lucide-solid/icons/external-link';
import AppLogo from '../app-logo/app-logo';
import { pushEscape } from '../../utils/escape-stack';
import { openWhatsNew } from '../whats-new-dialog/whats-new-dialog';
import { openLicence } from '../licence-dialog/licence-dialog';
import './about-dialog.css';

/**
 * AboutDialog — "About HappyPaint": version, authorship, the artists
 * who field-test the app, and the handful of links people go looking for when
 * they want to know what this thing is.
 *
 * Static content only: no network, no state to keep, nothing that can fail.
 * Mounted once in the app shell (like WhatsNewDialog) so it opens on every
 * route — the gallery footer and the editor's View menu both reach it.
 *
 * Ported from the sibling yappy app's about dialog; the people and company are
 * the same, only the product wording differs. No licence line while the source
 * is private — add it back (with the source link below) once it is public.
 */

const [open, setOpen] = createSignal(false);
/** Reactive: is the About dialog open? */
export const isAboutOpen = open;
export function openAbout(): void {
  setOpen(true);
}
export function closeAbout(): void {
  setOpen(false);
}

/**
 * The artists who put the app through real work — the paintings that find the
 * bugs the tests never do. Shown in the order given.
 */
const ARTISTS = [
  { name: 'Shriraj Naikwadi', handle: '@shrirajnaikwadi', href: 'https://www.instagram.com/shrirajnaikwadi' },
  { name: 'Anshika Shukla', handle: '@anshikashuklaarts', href: 'https://www.instagram.com/anshikashuklaarts/' },
];

/**
 * The app's own public pages — no tracking, no third parties. The public source
 * mirror (github.com/algorisys-oss/happypaint) is deliberately NOT listed yet:
 * the repository is still private, and a link to a 404 is worse than no link.
 * Add it here once the mirror is public.
 */
const LINKS = [
  { href: 'https://www.happypaint.art', label: 'happypaint.art' },
  { href: 'https://www.algorisys.com', label: 'algorisys.com' },
];

const AboutDialog: Component = () => {
  // Claim Escape only while actually showing — this component is mounted for
  // the whole app lifetime, so an unconditional push would park a dead closer
  // on the LIFO escape stack and swallow Escape app-wide (see whats-new-dialog).
  createEffect(() => {
    if (open()) onCleanup(pushEscape(() => closeAbout()));
  });

  return (
    <Show when={open()}>
      <div
        class="dialog-backdrop"
        onPointerDown={(e) => e.target === e.currentTarget && closeAbout()}
      >
        <div class="dialog dialog--about" role="dialog" aria-modal="true" aria-label="About HappyPaint">
          <header class="about__head">
            <Info size={18} class="about__head-icon" />
            <h2 class="dialog__title">About</h2>
            <button class="about__close" onClick={() => closeAbout()} aria-label="Close" data-tip="Close">
              <X size={18} />
            </button>
          </header>

          <div class="about__brand">
            <AppLogo size={28} />
            <span class="about__wordmark">
              <span class="about__wordmark-happy">Happy</span>
              <span class="about__wordmark-paint">Paint</span>
            </span>
            {/* Same affordance as the status bar: the version is the door to
                the release notes. */}
            <button
              class="about__version"
              data-tip="See what’s new in this version"
              onClick={() => {
                closeAbout();
                openWhatsNew();
              }}
            >
              v{__APP_VERSION__}
            </button>
          </div>

          <p class="about__tagline">
            A real painting app for artists — natural-media brushes, real pigment mixing, layers
            with blend modes, animation and pressure/tilt support. Free for personal use, and it
            runs entirely in your browser.
          </p>

          <dl class="about__facts">
            <dt>Developed by</dt>
            <dd>Rajesh Pillai</dd>

            <dt>Supported by</dt>
            <dd>Algorisys Technologies Pvt. Ltd.</dd>
          </dl>

          <section class="about__artists">
            <h3 class="about__section-title">Artwork &amp; testing</h3>
            <p class="about__note">
              The artists whose paintings put HappyPaint through real work — and turn up the bugs
              the tests never do.
            </p>
            <div class="about__artist-list">
              <For each={ARTISTS}>
                {(artist) => (
                  <a href={artist.href} target="_blank" rel="noopener noreferrer">
                    <span class="about__artist-name">{artist.name}</span>
                    <span class="about__artist-handle">{artist.handle}</span>
                  </a>
                )}
              </For>
            </div>
          </section>

          <div class="about__links">
            <For each={LINKS}>
              {(link) => (
                <a href={link.href} target="_blank" rel="noopener noreferrer">
                  {link.label}
                  <ExternalLink size={13} />
                </a>
              )}
            </For>
          </div>

          <p class="about__privacy">
            Your paintings are stored in this browser and are never uploaded. Nothing here needs an
            account.
          </p>

          <div class="dialog__actions">
            <button
              class="button"
              onClick={() => {
                closeAbout();
                openLicence();
              }}
            >
              Licence…
            </button>
            <button class="button button--primary" onClick={() => closeAbout()}>
              Close
            </button>
          </div>
        </div>
      </div>
    </Show>
  );
};

export default AboutDialog;
