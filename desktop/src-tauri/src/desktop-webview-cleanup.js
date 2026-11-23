(() => {
  const { hostname, protocol } = window.location;
  const isTauriOrigin =
    (protocol === 'tauri:' && hostname === 'localhost') ||
    ((protocol === 'http:' || protocol === 'https:') && hostname === 'tauri.localhost');
  if (!isTauriOrigin) return;

  const migrationKey = 'happypaint-desktop-pwa-cleanup';

  window.addEventListener('load', async () => {
    try {
      const serviceWorker = navigator.serviceWorker;
      const registrations = serviceWorker ? await serviceWorker.getRegistrations() : [];
      const cacheNames = 'caches' in window ? await caches.keys() : [];
      const hasController = Boolean(serviceWorker?.controller);
      if (!registrations.length && !cacheNames.length && !hasController) return;

      await Promise.all(registrations.map((registration) => registration.unregister()));
      await Promise.all(cacheNames.map((cacheName) => caches.delete(cacheName)));

      if (sessionStorage.getItem(migrationKey) === '1') {
        console.error('[desktop] Legacy PWA state remains after cleanup');
        return;
      }
      sessionStorage.setItem(migrationKey, '1');
      window.location.reload();
    } catch (error) {
      console.error('[desktop] Failed to remove legacy PWA state', error);
    }
  }, { once: true });
})();
