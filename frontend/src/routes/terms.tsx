import type { Component } from 'solid-js';
import LegalLayout from './legal-layout';

/**
 * Terms of Service — public page linked from the gallery footer and used as the
 * "Application terms of service link" on the Google OAuth consent screen.
 */
const Terms: Component = () => (
  <LegalLayout title="Terms of Service" updated="June 21, 2026">
    <p>
      These Terms of Service (“Terms”) govern your use of HappyPaint (“the app”),
      a browser-based painting application provided by Algorisys Technologies Pvt.
      Ltd. (“we”, “us”). By using the app, you agree to these Terms. If you do not
      agree, please do not use the app.
    </p>

    <h2>1. The service</h2>
    <p>
      HappyPaint is a client-side creative tool for drawing and painting in your
      web browser. Your artwork is stored locally on your device and, optionally,
      in your own Google Drive if you connect it. The app is provided as a tool for
      your personal and professional creative work.
    </p>

    <h2>2. Your content</h2>
    <p>
      You retain all rights to the artwork and content you create with HappyPaint.
      We claim no ownership over your work. Because your content is stored on your
      own device and in your own cloud storage, you are responsible for keeping
      backups — we cannot recover work that is lost due to browser data being
      cleared, device failure, or changes to your Google account.
    </p>

    <h2>3. Google Drive</h2>
    <p>
      If you choose to connect Google Drive, you authorize the app to create and
      manage only the files it creates or that you open with it (the{' '}
      <code>drive.file</code> scope). Your use of Google Drive is also subject to{' '}
      <a href="https://policies.google.com/terms" target="_blank" rel="noreferrer">
        Google’s Terms of Service
      </a>
      . See our{' '}
      <a href="/privacy">Privacy Policy</a> for how Google data is handled.
    </p>

    <h2>4. Acceptable use</h2>
    <p>You agree not to use the app to:</p>
    <ul>
      <li>Create or distribute content that is unlawful, infringing, or harmful.</li>
      <li>Violate the rights of others, including intellectual-property rights.</li>
      <li>Attempt to disrupt, reverse-engineer for malicious ends, or abuse the service or any connected provider’s systems.</li>
    </ul>

    <h2>5. Intellectual property</h2>
    <p>
      The app’s software, design, and branding are owned by Algorisys Technologies
      Pvt. Ltd. and its licensors. These Terms grant you a personal,
      non-exclusive, non-transferable right to use the app; they do not transfer
      any ownership of the app itself to you.
    </p>

    <h2>6. Disclaimer of warranties</h2>
    <p>
      The app is provided “as is” and “as available”, without warranties of any
      kind, whether express or implied, including fitness for a particular purpose
      and non-infringement. We do not warrant that the app will be uninterrupted,
      error-free, or that any data will be preserved.
    </p>

    <h2>7. Limitation of liability</h2>
    <p>
      To the fullest extent permitted by law, Algorisys Technologies Pvt. Ltd.
      shall not be liable for any indirect, incidental, or consequential damages,
      or for any loss of data or content, arising out of or relating to your use
      of the app.
    </p>

    <h2>8. Changes to the service and these Terms</h2>
    <p>
      We may update, change, or discontinue the app or these Terms at any time.
      Material changes to these Terms will be reflected by the “Last updated” date
      above. Your continued use of the app after changes take effect constitutes
      acceptance of the revised Terms.
    </p>

    <h2>9. Contact</h2>
    <p>
      Questions about these Terms can be sent to{' '}
      <a href="mailto:support@algorisys.com">support@algorisys.com</a>.
    </p>
  </LegalLayout>
);

export default Terms;
