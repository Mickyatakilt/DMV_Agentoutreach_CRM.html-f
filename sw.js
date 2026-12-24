/* Mestate CRM service worker — installability + fast app-shell load.
   DATA SAFETY: Supabase (and any API) calls are NEVER cached — always live network.
   Only the static app shell (HTML + icons + manifest) is cached, cache-first.
   Bump VERSION on every deploy to bust the old shell cache. */
const VERSION = 'mestate-crm-v162';
const SHELL = [
  './DMV_Agent_Outreach_CRM.html',
  './deal-template.js?v=10',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-180.png',
  './icon-512-maskable.png'
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(VERSION).then((c) => Promise.allSettled(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' })))))
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return; // never touch POST/PATCH/etc.

  let url;
  try { url = new URL(req.url); } catch (_) { return; }

  // NEVER cache data / API traffic — Supabase, GHL, any cross-origin API. Live only.
  const isData =
    url.hostname.endsWith('.supabase.co') ||
    url.hostname.endsWith('.supabase.in') ||
    url.hostname.includes('gohighlevel') ||
    url.hostname.includes('leadconnector') ||
    url.pathname.includes('/rest/v1/') ||
    url.pathname.includes('/functions/v1/') ||
    url.pathname.includes('/auth/v1/');
  if (isData || url.origin !== self.location.origin) {
    return; // fall through to the network (default browser fetch)
  }

  // App shell: NETWORK-FIRST so a freshly deployed build always loads when online
  // (updates land immediately — no more stale cached HTML). Falls back to cache offline.
  // cache: 'no-store' bypasses the browser's own HTTP cache -- without it, a plain
  // reload (not a hard-refresh) could still get an HTTP-cached stale page even though
  // this handler "fetches" it, so a delete/edit could look reverted until you hard-refresh.
  e.respondWith(
    fetch(req, { cache: 'no-store' }).then((res) => {
      if (res && res.status === 200 && res.type === 'basic') {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put(req, copy));
      }
      return res;
    }).catch(() => caches.match(req))
  );
});

// ---- Phone alerts (web push): show the notification, tap opens/focuses the CRM ----
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'MEstate CRM', {
    body: d.body || '', icon: './icon-192.png', badge: './icon-192.png',
    tag: d.tag || 'mestate-alert', data: { url: d.url || './DMV_Agent_Outreach_CRM.html' }
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './DMV_Agent_Outreach_CRM.html';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const target = new URL(url, self.registration.scope).href;
    for (const c of list) { if ('focus' in c && 'navigate' in c) return c.focus().then(() => c.navigate(target)).catch(() => self.clients.openWindow(target)); }
    return self.clients.openWindow(target);
  }));
});
