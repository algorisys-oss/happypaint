import type { ParentComponent } from 'solid-js';
import { A } from '@solidjs/router';
import AppLogo from '../components/app-logo/app-logo';
import './legal.css';

/**
 * LegalLayout — shared chrome for the Privacy Policy and Terms of Service pages:
 * a themed, scrollable single-column document with a home link, the title, a
 * "last updated" line, the body, and a back-to-app footer. These pages double as
 * the public links required by the Google OAuth consent screen (branding fields).
 */
const LegalLayout: ParentComponent<{ title: string; updated: string }> = (props) => (
  <main class="legal">
    <div class="legal__inner">
      <div class="legal__top">
        <A class="legal__home" href="/">
          <AppLogo size={24} /> HappyPaint
        </A>
        <A class="legal__back" href="/">
          ← Back to app
        </A>
      </div>

      <h1>{props.title}</h1>
      <p class="legal__updated">Last updated: {props.updated}</p>

      {props.children}

      <footer class="legal__footer">
        © {new Date().getFullYear()} Algorisys Technologies Pvt. Ltd · HappyPaint v{__APP_VERSION__} ·{' '}
        <A href="/privacy">Privacy</A> · <A href="/terms">Terms</A>
      </footer>
    </div>
  </main>
);

export default LegalLayout;
