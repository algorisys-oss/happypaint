import { onMount } from 'solid-js';

/**
 * Privacy Policy route — redirects to the static /privacy.html page.
 *
 * The canonical Privacy Policy is now a plain static file (frontend/public/
 * privacy.html) so it is crawlable and responsive without JavaScript — the
 * hash-routed SPA URL returned an empty shell to Google's verification crawler.
 * This stub keeps the old /#/privacy link working by hard-redirecting to it.
 * Edit the policy text in public/privacy.html, not here.
 */
const Privacy = () => {
  onMount(() => {
    window.location.replace('/privacy.html');
  });
  return null;
};

export default Privacy;
