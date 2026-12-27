// Keeps the app opening offline. Pages and scripts: try the network, fall back to the cached copy.
// The import and maths libraries in vendor/ are large and rarely used, so they are cached on first use instead.
const CACHE = 'ledger-1.16.0'; // rewritten by scripts/bump-version.mjs on every release
const SHELL = ['./', './index.html', './app.css', './js/mm-import.js', './js/dates.js', './js/money.js', './js/google-signin.js', './js/whatsnew.js', './js/demo.js', './js/app.js', './config.js', './vendor/supabase-js.min.js', './vendor/591.supabase.js', './vendor/chart.umd.min.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png',
  './icons/icon-512-maskable.png', './icons/apple-touch-icon.png', './js/wrapped.js',
  './js/wrapped/', './js/wrapped/card.css', './js/wrapped/page.js', './js/wrapped/links.js', './js/wrapped/poster.js',
  './fonts/Geist-Regular.woff2', './fonts/Geist-Medium.woff2', './fonts/Geist-SemiBold.woff2', './fonts/Geist-Bold.woff2'];
// On a weak signal the network can hang for a long time without failing. After this long,
// open from the cached copy instead; the network reply still refreshes the cache when it lands.
const SLOW_MS = 3000;
self.addEventListener('install', e => {
  // Cache files one by one: a single missing file must not stop the worker installing,
  // because without an active worker Chrome refuses to treat the site as installable.
  e.waitUntil(caches.open(CACHE)
    .then(c => Promise.all(SHELL.map(u => {
      const key = /\.(js|css)$/.test(u) ? u + '?v=' + CACHE.slice('ledger-'.length) : u;
      return c.add(key).catch(() => null);
    })))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.hostname.endsWith('supabase.co')) return; // never cache your data API
  if (u.hostname === 'challenges.cloudflare.com') return; // the bot check talks to Cloudflare directly
  if (u.hostname === 'accounts.google.com') return; // Google sign-in loads and talks to Google directly
  const net = fetch(e.request).then(r => {
    if (r.ok || r.type === 'opaque') { const c = r.clone(); caches.open(CACHE).then(ca => ca.put(e.request, c)).catch(() => {}); }
    return r;
  });
  // Never mix a new document with another release's scripts or styles on a slow connection.
  const cached = () => caches.match(e.request, { cacheName: CACHE });
  e.respondWith(new Promise(resolve => {
    let done = false;
    const answer = r => { if (!done && r) { done = true; resolve(r); } };
    const slow = setTimeout(() => cached().then(answer), SLOW_MS);
    net.then(r => { clearTimeout(slow); answer(r); }).catch(() => {
      clearTimeout(slow);
      cached().then(m => {
        if (m || e.request.mode !== 'navigate') return m;
        return caches.match(u.pathname === '/js/wrapped/' ? './js/wrapped/' : './index.html', { cacheName: CACHE });
      }).then(m => { answer(m || Response.error()); });
    });
  }));
  e.waitUntil(net.catch(() => {}));
});
