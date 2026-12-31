/** The static manual's only script (`public/docs/search.js`, bundled by
 *  scripts/prerender-docs.mjs): search, on the markup the app prerendered. */
import { mountDocsSearch } from './docs-search';

const root = document.querySelector<HTMLElement>('main.docs');
if (root) mountDocsSearch(root);
