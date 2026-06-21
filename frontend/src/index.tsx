/* @refresh reload */
import { render } from 'solid-js/web';
// Hash routing so the app works from any static host path (GitHub Pages).
import { HashRouter, Route } from '@solidjs/router';
import { lazy } from 'solid-js';
import App from './app';
import { initCloudStorage } from './storage/cloud';
import './styles/global.css';

// Register cloud storage providers + restore the last-used session (once).
initCloudStorage();

const Gallery = lazy(() => import('./routes/gallery'));
const Editor = lazy(() => import('./routes/editor'));
const Docs = lazy(() => import('./routes/docs'));
const Privacy = lazy(() => import('./routes/privacy'));
const Terms = lazy(() => import('./routes/terms'));

const root = document.getElementById('root');

if (!root) {
  throw new Error('Root element #root not found in index.html');
}

render(
  () => (
    <HashRouter root={App}>
      <Route path="/" component={Gallery} />
      <Route path="/editor/:id?" component={Editor} />
      <Route path="/docs" component={Docs} />
      <Route path="/privacy" component={Privacy} />
      <Route path="/terms" component={Terms} />
    </HashRouter>
  ),
  root,
);
