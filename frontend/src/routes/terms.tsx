import { onMount } from 'solid-js';

/**
 * Terms of Service route — redirects to the static /terms.html page.
 *
 * The canonical Terms are now a plain static file (frontend/public/terms.html)
 * so they are crawlable and responsive without JavaScript. This stub keeps the
 * old /#/terms link working by hard-redirecting to it. Edit the text in
 * public/terms.html, not here.
 */
const Terms = () => {
  onMount(() => {
    window.location.replace('/terms.html');
  });
  return null;
};

export default Terms;
