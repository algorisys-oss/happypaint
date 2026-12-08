/**
 * The running app's version (Vite bakes `__APP_VERSION__` in from
 * package.json); 'dev' where it isn't defined, e.g. under `bun test`.
 */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
