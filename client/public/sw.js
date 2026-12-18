// Shutdown Complete service worker: the app opens without a network and shows the plan it last saw.
// - built assets (/assets/*, hashed, immutable): cache first
// - pages: network first, falling back to the cached app
// - reads of the planner's documents: network first, falling back to the last copy
// Writes (PUT/POST) always go to the network; the app keeps unsent changes and sends them when back online.
const VERSION = 'sc-v3';
const SHELL = `${VERSION}-shell`, ASSETS = `${VERSION}-assets`, PUSH = `${VERSION}-push`;
const AUTH_STATE = '/api/auth/state';
const GUEST = 'guest';
const accountId = (id) => typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id);
const dataCache = (id) => `${VERSION}-data-${id}`;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const shell = await caches.open(SHELL);
    await shell.addAll(['/', '/manifest.webmanifest', '/mark.svg', '/icons/icon-192.png']);
    // Entry scripts, styles and modulepreloads may have loaded before this worker
    // controlled the page. Cache them explicitly, including shared vendor chunks.
    const html = await (await shell.match('/')).text();
    const assets = [...html.matchAll(/(?:src|href)=["'](\/assets\/[^"']+)["']/g)].map((m) => m[1]);
    await (await caches.open(ASSETS)).addAll([...new Set(assets)]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => /^sc-v\d+-/.test(k) && !k.startsWith(VERSION + '-')).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function plannerRead(req, path) {
  const expected = req.headers.get('x-sc-account');
  const isState = path === AUTH_STATE;
  let res;
  try {
    res = await fetch(req, { cache: 'no-store' });
  } catch {
    if (accountId(expected) || (isState && expected === GUEST)) {
      const hit = await caches.match(req, { cacheName: dataCache(expected) });
      if (hit) return hit;
    }
    return Response.error();
  }
  if (!res.ok) return res;
  try {
    if (isState) {
      const state = await res.clone().json();
      if (accountId(state.user?.id)) {
        await (await caches.open(dataCache(state.user.id))).put(req, res.clone());
        // Offline sign-out can still render the public sign-in page.
        const { user, announcement, attention, ...publicState } = state;
        await (await caches.open(dataCache(GUEST))).put(req, Response.json({ ...publicState, user: null }));
      } else if (state.user === null) {
        await (await caches.open(dataCache(GUEST))).put(req, res.clone());
      }
    } else if (accountId(expected)) {
      await (await caches.open(dataCache(expected))).put(req, res.clone());
    }
  } catch { /* storage unavailable */ }
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) {
    // fonts: whatever is cached, refreshed in the background
    if (/fonts\.(googleapis|gstatic)\.com/.test(url.host)) {
      e.respondWith(caches.open(ASSETS).then(async (c) => {
        const hit = await c.match(req);
        const net = fetch(req).then((r) => { c.put(req, r.clone()); return r; }).catch(() => hit);
        return hit || net;
      }));
    }
    return;
  }
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(caches.open(ASSETS).then(async (c) => (await c.match(req)) || fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; })));
    return;
  }
  if (url.pathname.startsWith('/tutorial/')) return; // the sign-in videos stream from the network
  if (url.pathname.startsWith('/api/')) {
    if (url.pathname === AUTH_STATE || url.pathname === '/api/docs' || url.pathname === '/api/account' || url.pathname.startsWith('/api/doc/')) {
      e.respondWith(plannerRead(req, url.pathname));
    }
    return;
  }
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((r) => { caches.open(SHELL).then((c) => c.put('/', r.clone())); return r; }).catch(() => caches.match('/')));
  }
});

self.addEventListener('message', (e) => {
  // the words of every notification kind, in the app's language: { block: { title, body }, 'focus-end': { title, body, action }, ... }
  if (e.data?.type === 'push-words') e.waitUntil(caches.open(PUSH).then((c) => c.put('/push-words', new Response(JSON.stringify(e.data.words || { block: { title: e.data.title, body: e.data.body } })))));
});

// What each push is for. The server sends only a short encrypted type (and a count for the morning plan and habits).
const KINDS = {
  block: { tag: 'block', url: (date) => `/day/${date}` },
  'focus-end': { tag: 'focus', url: () => '/focus', go: 'break', quiet: true },
  'break-end': { tag: 'focus', url: () => '/focus', go: 'focus', quiet: true },
  morning: { tag: 'plan', url: (date) => `/day/${date}` },
  routine: { tag: 'routine', url: () => '/routines' },
  evening: { tag: 'plan', url: (date) => `/shutdown/${date}` },
  habit: { tag: 'habit', url: () => '/habits' },
};

self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    let msg = {};
    try { msg = e.data?.json() || {}; } catch { /* a bare wake-up */ }
    const kind = KINDS[msg.type] || KINDS.block, type = KINDS[msg.type] ? msg.type : 'block';
    // a focus or break ending is already announced by the page when it is open and in front (sound, in-page), so a second one would double it
    if (kind.quiet && (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).some((c) => c.visibilityState === 'visible')) return;
    const all = await (await caches.match('/push-words', { cacheName: PUSH }))?.json();
    const words = (all && (all[type] || (type === 'block' && all.title ? all : null))) || {};
    const now = new Date(), pad = (n) => String(n).padStart(2, '0');
    const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const body = msg.n ? (msg.n === 1 ? words.bodyOne : words.bodyMany)?.replace('{n}', msg.n) || words.body : words.body;
    await self.registration.showNotification(words.title || 'Shutdown Complete', {
      body: body + (msg.tasks && words.tasks ? ' ' + words.tasks.replace('{n}', msg.tasks) : '') + (msg.bills && words.bills ? ' ' + (msg.bills === 1 ? words.bills.one : words.bills.many.replace('{n}', msg.bills)) : ''), icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: kind.tag, data: { url: kind.url(date), go: kind.go },
      // the next phase's button, when it does not start by itself; it opens the app where that phase starts
      ...(msg.act && kind.go && words.action ? { actions: [{ action: 'go', title: words.action }] } : {}),
    });
  })());
});

// a tap on a focus notification brings the planner forward
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => 'focus' in c);
    const data = e.notification.data || {};
    const target = new URL(data.url || '/focus', self.location.origin);
    if (e.action === 'go' && data.go) target.searchParams.set('go', data.go);
    const url = target.origin === self.location.origin ? target.href : self.location.origin;
    return open ? open.navigate(url).then((c) => c?.focus()) : self.clients.openWindow(url);
  }));
});
