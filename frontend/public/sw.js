/* Self-destroying service worker — the tombstone for the pre-v0.165.0 worker.
 *
 * WHY THIS FILE EXISTS. Until v0.164.x the app was served from the site root
 * and its service worker was emitted at /sw.js with `scope: '.'` — i.e. scope
 * `/`, controlling every navigation on the domain. v0.165.0 moved the app to
 * /app/ and the worker to /app/sw.js (scope /app/), which left every earlier
 * visitor holding a registration for a worker that:
 *   - still controls `/` AND `/app/`, and
 *   - answers both from its precached v0.164.x shell via navigateFallback.
 * So they keep seeing the old app — no landing page, no new features — no
 * matter what we deploy. Reported from the field: "I am still seeing v0.164.3".
 *
 * It does not expire on its own. A worker is only replaced when the browser
 * re-fetches its script and gets a NEW one; /sw.js was a 404 after the move, and
 * a failed update leaves the existing registration installed. Left alone, those
 * users are frozen on v0.164.x permanently.
 *
 * So we serve a real script at the old URL again — this one, which exists only
 * to remove itself. The stale worker's next update check fetches it, installs
 * it, and on activation it unregisters, drops the caches it was serving from,
 * and reloads any open tab into the live site.
 *
 * KEEP THIS FILE. Deleting it restores the 404 and strands anyone who has not
 * come back yet. It is inert for everyone else: a browser with no root-scoped
 * registration never requests /sw.js at all.
 */

self.addEventListener('install', () => {
  // Don't wait for the old worker's clients to close — this IS the fix for them.
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Drop only the ROOT-scoped caches. The live app's worker at /app/ keeps
      // its own precache (named …/app/), and wiping it would just force a
      // needless re-download.
      const names = await caches.keys();
      await Promise.all(
        names.filter((n) => !n.includes('/app/')).map((n) => caches.delete(n)),
      );

      await self.registration.unregister();

      // Reload open tabs so they leave the dead shell and fetch the real site.
      const clients = await self.clients.matchAll({ type: 'window' });
      for (const client of clients) {
        try {
          await client.navigate(client.url);
        } catch {
          /* a client we may not navigate (different context) — it picks the new
             site up on its own next load, now that nothing is intercepting. */
        }
      }
    })(),
  );
});

// Belt and braces: while this worker is briefly active, never answer from a
// cache — go to the network, so nothing stale is served in the meantime.
self.addEventListener('fetch', (event) => {
  event.respondWith(fetch(event.request));
});
