// Empty states must not flash while a screen's documents load: with a slow API, every empty state seen during
// loading must still be there once it has loaded.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso, weekOf } from '../lib/demo.mjs';
const s = await startServer(), b = await launch();
try {
  const api = client(s.url); await demoAccount(api, { lang: 'en' });
  const D = iso(new Date()), W = weekOf(D);
  const routes = { home: '/', day: `/day/${D}`, week: `/week/${W}`, review: `/review/${W}`, month: `/month/${D.slice(0, 7)}`, quarter: `/quarter/${D.slice(0, 4)}-Q4`, year: `/year/${D.slice(0, 4)}`, agenda: '/agenda', focus: '/focus', tasks: '/tasks', habits: '/habits', metrics: '/metrics', shutdown: '/shutdown', boards: '/boards', countdown: '/countdown' };
  const c = await b.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
  await c.route('**/api/**', async r => { await new Promise(x => setTimeout(x, 400)); await r.continue(); });
  const p = await c.newPage();
  const flashes = [];
  const probe = () => p.evaluate(() => [...document.querySelectorAll('.empty, .is-empty, [class*="empty"]')].filter(e => e.getClientRects().length && !e.closest('.skeleton')).map(e => (e.className + ' ' + (e.textContent || '').trim().slice(0, 50))));
  for (const [n, u] of Object.entries(routes)) {
    await p.goto(s.url + u); const early = []; for (let i = 0; i < 12; i++) { await p.waitForTimeout(100); early.push(...await probe()); }
    await p.waitForTimeout(2500); const late = await probe();
    const gone = [...new Set(early)].filter(x => !late.includes(x));
    if (gone.length) flashes.push(`${n}: ${gone.join(' | ')}`);
  }
  assert.deepEqual(flashes, [], 'empty states that flash while loading');
  console.log(`PASS load-flash ${Object.keys(routes).length} screens`);
} finally { await b.close(); await s.stop(); }
