// Shutdown Complete service worker: the app opens without a network and shows the plan it last saw.
// - built assets (/assets/*, hashed, immutable): cache first
// - pages: network first, falling back to the cached app
// - reads of the planner's documents: network first, falling back to the last copy
// Writes (PUT/POST) always go to the network; the app keeps unsent changes and sends them when back online.
const BUILD = 'development';
const PRECACHE = [];
const VERSION = 'sc-v3'; // account snapshots and notification words survive app updates
const SHELL = `sc-build-${BUILD}-shell`, ASSETS = `sc-build-${BUILD}-assets`, PUSH = `${VERSION}-push`;
const AUTH_STATE = '/api/auth/state';
const GUEST = 'guest';
const accountId = (id) => typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id);
const dataCache = (id) => `${VERSION}-data-${id}`;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const shell = await caches.open(SHELL);
    await shell.addAll(['/', '/manifest.webmanifest', '/mark.svg', '/icons/icon-192.png'].map(url => new Request(url, { cache: 'reload' })));
    const html = await (await shell.match('/')).text();
    const assets = [...html.matchAll(/(?:src|href)=["'](\/assets\/[^"']+)["']/g)].map((m) => m[1]);
    // A deployment may publish the worker before its corresponding HTML.
    if (PRECACHE.length && (!assets.length || assets.some(url => !PRECACHE.includes(url)))) throw new Error('App shell and worker are from different builds');
    await (await caches.open(ASSETS)).addAll(PRECACHE.length ? PRECACHE : [...new Set(assets)]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    await Promise.all((await caches.keys()).filter(k =>
      (k.startsWith('sc-build-') && k !== SHELL && k !== ASSETS) ||
      (/^sc-v\d+-/.test(k) && k !== PUSH && !k.startsWith(`${VERSION}-data-`)),
    ).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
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
  if (url.origin !== location.origin) return; // nothing is loaded from elsewhere (the fonts ship in /assets)
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(caches.open(ASSETS).then(async (c) => {
      const cached = await c.match(req);
      if (cached) return cached;
      const res = await fetch(req);
      if (res.ok && (!PRECACHE.length || PRECACHE.includes(url.pathname))) await c.put(req, res.clone()).catch(() => {});
      return res;
    }));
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
    e.respondWith(fetch(req).then(async (res) => {
      if (res.status >= 500) return (await caches.match('/', { cacheName: SHELL })) || res;
      return res;
    }).catch(() => caches.match('/', { cacheName: SHELL })));
  }
});

self.addEventListener('message', (e) => {
  // the words of every notification kind, in the app's language: { block: { title, body }, 'focus-end': { title, body, action }, ... }
  if (e.data?.type === 'push-words') e.waitUntil(caches.open(PUSH).then((c) => c.put('/push-words', new Response(JSON.stringify(e.data.words || { block: { title: e.data.title, body: e.data.body } })))));
});

// What each push is for. The server sends only a short encrypted type (and a count for the morning plan and habits, or
// the id of a block or task: its name is asked of the planner's own server, so it never goes through a push service).
const KINDS = {
  block: { tag: 'block', url: (date) => `/day/${date}` },
  task: { tag: 'task', url: (date, msg, it) => it ? `/tasks/all?task=${encodeURIComponent(msg.id)}${it.listed ? '' : `&day=${msg.day}`}` : '/tasks/today' },
  'focus-end': { tag: 'focus', url: () => '/focus', go: 'break', quiet: true },
  'break-end': { tag: 'focus', url: () => '/focus', go: 'focus', quiet: true },
  morning: { tag: 'plan', url: (date) => `/day/${date}` },
  routine: { tag: 'routine', url: () => '/routines' },
  evening: { tag: 'plan', url: (date) => `/shutdown/${date}` },
  habit: { tag: 'habit', url: () => '/habits' },
};

async function about(msg) {
  if (typeof msg.id !== 'string' || typeof msg.day !== 'string') return null;
  try {
    const res = await fetch(`/api/push/about?${new URLSearchParams({ type: msg.type, id: msg.id, day: msg.day })}`, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    const it = res.ok ? await res.json() : null;
    return it && typeof it.name === 'string' ? it : null;
  } catch { return null; } // signed out, or the server cannot be reached: the general words do
}
/** "14:30", or "2:30 PM" for those who chose the 12-hour clock. */
function clock(minutes, meridiem) {
  const h = Math.floor(minutes / 60) % 24, m = String(minutes % 60).padStart(2, '0');
  return meridiem ? `${h % 12 || 12}:${m} ${meridiem[h < 12 ? 0 : 1]}` : `${String(h).padStart(2, '0')}:${m}`;
}
/** When the block or task is, or null when that is not known. */
function whenIs(it, today, words, all) {
  if (Number.isFinite(it.start) && Number.isFinite(it.end)) return `${clock(it.start, all.meridiem)}–${clock(it.end, all.meridiem)}`;
  if (!it.due || !/^\d{2}:\d{2}$/.test(it.time)) return null;
  const at = clock(Number(it.time.slice(0, 2)) * 60 + Number(it.time.slice(3)), all.meridiem);
  if (!words.at) return at; // the app has not been open since it learned to word this
  if (it.due === today) return words.at.replace('{at}', at);
  return words.on.replace('{at}', `${new Intl.DateTimeFormat(all.locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${it.due}T12:00:00`))}, ${at}`);
}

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
    const it = await about(msg);
    const body = it ? whenIs(it, date, words, all || {}) ?? words.body : msg.n ? (msg.n === 1 ? words.bodyOne : words.bodyMany)?.replace('{n}', msg.n) || words.body : words.body;
    await self.registration.showNotification(it?.name || words.title || 'Shutdown Complete', {
      body: (body ?? '') + (msg.tasks && words.tasks ? ' ' + words.tasks.replace('{n}', msg.tasks) : '') + (msg.bills && words.bills ? ' ' + (msg.bills === 1 ? words.bills.one : words.bills.many.replace('{n}', msg.bills)) : ''), icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: type === 'task' && msg.id ? `task-${msg.id}` : kind.tag, data: { url: kind.url(msg.day || date, msg, it), go: kind.go },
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
    return (async () => {
      const navigated = await open?.navigate(url).catch(() => null);
      return navigated ? navigated.focus().catch(() => navigated) : self.clients.openWindow(url);
    })();
  }));
});
