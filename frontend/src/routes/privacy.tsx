import type { Component } from 'solid-js';
import LegalLayout from './legal-layout';

/**
 * Privacy Policy — public page linked from the gallery footer and used as the
 * "Application privacy policy link" on the Google OAuth consent screen.
 * HappyPaint is a client-side app: artwork lives in your browser and, only if
 * you choose, in your own Google Drive (drive.file scope). Keep in sync with how
 * the cloud-storage providers actually handle data.
 */
const Privacy: Component = () => (
  <LegalLayout title="Privacy Policy" updated="June 21, 2026">
    <p>
      HappyPaint (“the app”, “we”, “us”) is a browser-based painting application
      operated by Algorisys Technologies Pvt. Ltd. We designed it to keep your
      work and your data under your control. This policy explains what the app
      stores, what it does <strong>not</strong> do, and how the optional Google
      Drive connection works.
    </p>

    <h2>The short version</h2>
    <ul>
      <li>Your drawings are stored locally, in your own browser.</li>
      <li>We do not run accounts, servers, or analytics that collect your artwork.</li>
      <li>
        Google Drive is <strong>optional</strong>. If you connect it, files are saved to
        your Drive — not to us — using a permission scope that only lets the app
        see files you create or open with it.
      </li>
      <li>We never sell your data, and we never use it to train any model.</li>
    </ul>

    <h2>Information the app stores</h2>
    <h3>On your device</h3>
    <p>
      Your documents (layers, text, and metadata), saved brushes, color swatches,
      and app preferences are stored in your browser using IndexedDB and
      localStorage. This data stays on your device and is never transmitted to us.
      Clearing your browser storage for this site deletes it permanently.
    </p>

    <h3>In your Google Drive (only if you connect it)</h3>
    <p>
      If you use the Google Drive feature, the app requests the limited{' '}
      <code>drive.file</code> scope. This scope grants access{' '}
      <strong>only to files you create or explicitly open with HappyPaint</strong> — it
      does <strong>not</strong> allow the app to see, read, or manage any other
      files in your Drive. We use it to:
    </p>
    <ul>
      <li>Create a “HappyPaint” folder and save your drawings into it.</li>
      <li>List and open drawings you previously saved with the app.</li>
    </ul>
    <p>
      Files saved this way live in <strong>your</strong> Google Drive under your
      Google account. We do not receive copies of them. We also read basic profile
      information (your name, email address, and avatar) from Google solely to show
      who is signed in; this stays in your browser.
    </p>

    <h3>Authentication tokens</h3>
    <p>
      Connecting Google Drive stores an access token in your browser so you don’t
      have to sign in repeatedly. The token is held locally and is used only to
      talk to Google’s APIs on your behalf. Disconnecting Drive, or clearing site
      storage, removes it.
    </p>

    <h2>How we use Google user data</h2>
    <p>
      HappyPaint’s use of information received from Google APIs adheres to the{' '}
      <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noreferrer">
        Google API Services User Data Policy
      </a>
      , including the Limited Use requirements. We access Google Drive data only to
      provide the save/open features you initiate, we do not transfer it to others,
      and we do not use it for advertising or to train machine-learning models.
    </p>

    <h2>What we do not collect</h2>
    <ul>
      <li>No user accounts on our servers — there is no HappyPaint login.</li>
      <li>No tracking of your drawings or activity for advertising.</li>
      <li>No sale or sharing of personal data with third parties.</li>
    </ul>

    <h2>Third-party services</h2>
    <p>
      When you choose to connect Google Drive, your interaction is governed by{' '}
      <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">
        Google’s Privacy Policy
      </a>
      . The app is delivered as static files; basic, anonymous request logs may be
      kept by the static host that serves it, as is standard for any website.
    </p>

    <h2>Your choices &amp; control</h2>
    <ul>
      <li>Use the app entirely offline without ever connecting Drive.</li>
      <li>Disconnect Google Drive at any time from within the app.</li>
      <li>
        Revoke the app’s Drive access from your{' '}
        <a href="https://myaccount.google.com/permissions" target="_blank" rel="noreferrer">
          Google Account permissions
        </a>{' '}
        page.
      </li>
      <li>Delete all local data by clearing your browser’s storage for this site.</li>
    </ul>

    <h2>Children’s privacy</h2>
    <p>
      HappyPaint is a general-audience creative tool and is not directed at
      children under 13. We do not knowingly collect personal information from
      children.
    </p>

    <h2>Changes to this policy</h2>
    <p>
      We may update this policy as the app evolves. Material changes will be
      reflected by the “Last updated” date above.
    </p>

    <h2>Contact</h2>
    <p>
      Questions about this policy or your data can be sent to{' '}
      <a href="mailto:support@algorisys.com">support@algorisys.com</a>.
    </p>
  </LegalLayout>
);

export default Privacy;
