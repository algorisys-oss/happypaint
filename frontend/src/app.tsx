import type { ParentComponent } from 'solid-js';
import { ErrorBoundary } from 'solid-js';
import PwaUpdate from './components/pwa-update/pwa-update';
import Notice from './components/notice/notice';
import WhatsNewDialog from './components/whats-new-dialog/whats-new-dialog';
import { ErrorFallback } from './components/error-boundary/error-fallback';

/**
 * App shell — the layout passed as `root` to <Router>. It wraps whatever route
 * is currently matched (`props.children`). The <ErrorBoundary> catches a throw
 * from any route's render and shows a recoverable screen instead of a blank
 * white page (PwaUpdate stays outside it so update prompts survive a crash).
 */
const App: ParentComponent = (props) => {
  return (
    <div class="app-shell">
      <ErrorBoundary fallback={(err, reset) => <ErrorFallback err={err} reset={reset} />}>
        {props.children}
      </ErrorBoundary>
      {/* App-wide toast: mounted once here so flashNotice() shows on every route
          (gallery, editor, …), including global async-error surfacing. */}
      <Notice />
      {/* What's-New popup: mounted once here so tapping the version opens it on
          any route (gallery footer or editor status bar). Self-gated (renders
          nothing until opened). */}
      <WhatsNewDialog />
      <PwaUpdate />
    </div>
  );
};

export default App;
