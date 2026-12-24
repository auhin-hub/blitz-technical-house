/**
 * Service worker (feature review Tier 2 #5) — offline shell for the workspace.
 *
 * Why: at a competition the pit wifi is unreliable, and the calculators are pure
 * functions that don't need a server to run. With this, the site opens and the
 * tools compute from the last-known data (kept by src/lib/offline.ts) while
 * offline; anything that needs the network says so instead of hanging.
 *
 * Strategy:
 *   - on install: keep every page and script of this build (about 0.7 MB over the
 *     air, once; later builds only fetch what changed). It used to keep just the
 *     pages you had already opened, which is no help with a tool you need for the
 *     first time in the paddock;
 *   - navigations: network first, fall back to the kept page when the network is
 *     gone or takes more than a few seconds;
 *   - built assets (/_astro/*): cache first, since Astro fingerprints their
 *     filenames — a new build fetches new URLs;
 *   - everything else (Supabase, fonts): straight to the network, never cached.
 *     Shared state must never be served stale from here; the offline copies are an
 *     explicit, timestamped, clearly-labelled thing in app code instead.
 *
 * VERSION and PAGES are filled in by the build (astro.config.mjs), so there is no
 * number to remember to bump.
 */
const VERSION = 'blitz-dev'; /* @build:version */
const PAGES = []; /* @build:pages */
const SCOPE = new URL(self.registration.scope);
const BASE = SCOPE.pathname.replace(/\/+$/, '');
const p = (path) => `${BASE}/${path.replace(/^\/+/, '')}`;
const SLOW_MS = 5000;

// Needed first, in case the signal goes before the rest has arrived.
const SHELL = [p(''), p('offline.html'), p('icons/blitz-icon.svg')];

/** One page, one cache entry: /brakes, /brakes/ and /brakes/?x=1 are the same file. */
const pageKey = (url) => {
  const path = new URL(url).pathname;
  return /\.[a-z0-9]+$/i.test(path) || path.endsWith('/') ? path : `${path}/`;
};

async function keep(cache, url) {
  if (await cache.match(url)) return;
  // A fingerprinted file from the previous build is still right: copy, don't download.
  const old = url.startsWith(`${BASE}/_astro/`) ? await caches.match(url) : null;
  if (old) { await cache.put(url, old); return; }
  const res = await fetch(new Request(url, { cache: 'reload' }));
  if (res.ok && !res.redirected) await cache.put(url, res);
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    // One missing file must not stop the whole worker from installing.
    await Promise.all(SHELL.map((u) => keep(cache, u).catch(() => {})));
    const lean = self.navigator.connection && self.navigator.connection.saveData;
    const queue = lean ? [] : PAGES.map(p);
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (queue.length) await keep(cache, queue.shift()).catch(() => {});
    }));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.startsWith('blitz-') && n !== VERSION).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

// /_astro/* is content-hashed, so a new build gets a new URL — safe to serve
// cache-first forever. Everything else static (data seeds, templates, the
// cooling tool, icons) keeps a STABLE path, so caching it first-and-forever
// meant a device never saw an update (audit P2-8). Those are served
// stale-while-revalidate instead: instant from cache, refreshed in the
// background for next time.
const isHashed = (url) => url.pathname.startsWith(`${BASE}/_astro/`);
const isRevalidate = (url) =>
  url.pathname.startsWith(`${BASE}/icons/`) ||
  url.pathname.startsWith(`${BASE}/data/`) ||
  url.pathname.startsWith(`${BASE}/templates/`) ||
  url.pathname.startsWith(`${BASE}/tools/`);

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;       // Supabase, fonts: network only

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(VERSION);
      const key = pageKey(req.url);
      const network = fetch(req).then((fresh) => {
        // Only a real page is worth keeping: a 404 or a redirect stored here would
        // come back as "the page" the next time there is no signal.
        if (fresh.ok && !fresh.redirected) event.waitUntil(cache.put(key, fresh.clone()).catch(() => {}));
        return fresh;
      });
      const kept = await cache.match(key);
      try {
        if (!kept) return await network;
        // Wifi that is "connected" but dead would otherwise hang for a minute.
        const slow = new Promise((done) => setTimeout(() => done(null), SLOW_MS));
        const first = await Promise.race([network, slow]);
        network.catch(() => {});
        return first ?? kept;
      } catch (err) {
        return kept
          ?? (await cache.match(p('offline.html')))
          ?? new Response('Offline and this page was never cached.', { status: 503, headers: { 'content-type': 'text/plain' } });
      }
    })());
    return;
  }

  if (isHashed(url)) {
    // Cache-first: the filename changes when the content does.
    event.respondWith((async () => {
      const cache = await caches.open(VERSION);
      const hit = await cache.match(req);
      if (hit) return hit;
      const fresh = await fetch(req);
      if (fresh.ok) cache.put(req, fresh.clone());
      return fresh;
    })());
    return;
  }

  if (isRevalidate(url)) {
    // Stale-while-revalidate: serve the cache immediately, update it in the
    // background so the next load has the newer file.
    event.respondWith((async () => {
      const cache = await caches.open(VERSION);
      const hit = await cache.match(req);
      const network = fetch(req).then((fresh) => { if (fresh.ok) cache.put(req, fresh.clone()); return fresh; }).catch(() => null);
      return hit ?? (await network) ?? new Response('Offline and not cached.', { status: 503, headers: { 'content-type': 'text/plain' } });
    })());
  }
});
