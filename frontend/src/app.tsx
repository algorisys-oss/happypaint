import type { ParentComponent } from 'solid-js';
import PwaUpdate from './components/pwa-update/pwa-update';

/**
 * App shell — the layout passed as `root` to <Router>. It wraps whatever route
 * is currently matched (`props.children`). Global chrome (theme, toasts, etc.)
 * goes here later; keep it thin.
 */
const App: ParentComponent = (props) => {
  return (
    <div class="app-shell">
      {props.children}
      <PwaUpdate />
    </div>
  );
};

export default App;
