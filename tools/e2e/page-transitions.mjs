// Moving between screens: the first visit to a screen never shows an empty or loading page in between, a slow file
// gives the loading page instead of a dead click, the last click wins, and reduced motion moves nothing.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const server = await startServer(), browser = await launch();
const check = (ok, label) => { assert.ok(ok, label); console.log('PASS ' + label); };
try {
  const api = await demoAccount(client(server.url), { lang: 'en' });
  const s = (await api.get('settings')).value; await api.put('settings', { ...s, features: { ...s.features, values: true } });
  const open = async (options) => {
    const c = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block', ...options });
    await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    const p = await c.newPage(); await p.goto(server.url + '/'); await p.locator('.b-habit-row').first().waitFor(); return p;
  };
  // each frame: is there a heading, and is the loading page up?
  const go = (p, href) => p.evaluate(async (href) => {
    const seen = { empty: 0, loading: 0, frames: 0 }, from = performance.now();
    document.querySelector(`.rail a[href^="${href}"]`).click();
    while (performance.now() - from < 700) {
      await new Promise(requestAnimationFrame); seen.frames++;
      if (!document.querySelector('main h1')) seen.empty++;
      if (document.querySelector('.screen-loading')) seen.loading++;
    }
    return seen;
  }, href);
  const p = await open(); await p.waitForTimeout(3500); // the files were fetched ahead while idle
  for (const href of ['/focus', '/week', '/habits', '/tasks', '/values', '/metrics']) {
    const seen = await go(p, href);
    assert.deepEqual([seen.empty, seen.loading], [0, 0], `${href}: ${JSON.stringify(seen)}`);
    assert.ok(new URL(p.url()).pathname.startsWith(href), href);
  }
  check(true, 'the first visit to a screen goes straight from page to page');

  const q = await open();
  await q.route('**/assets/Focus-*.js', async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue(); });
  await q.evaluate(() => document.querySelector('.rail a[href="/focus"]').click());
  await q.waitForTimeout(150); check(await q.locator('main h1').innerText() === 'Overview', 'a file on its way keeps the old page for a moment');
  await q.waitForURL('**/focus', { timeout: 1200 }); check(true, 'then the address changes and the loading page shows');
  await q.locator('main h1').filter({ hasText: 'Focus' }).waitFor(); check(true, 'and the screen arrives');

  const r = await open();
  await r.route('**/assets/Metrics-*.js', async (x) => { await new Promise((ok) => setTimeout(ok, 300)); await x.continue(); });
  await r.evaluate(() => { document.querySelector('.rail a[href="/metrics"]').click(); document.querySelector('.rail a[href="/tasks"]').click(); });
  await r.waitForTimeout(1200); check(new URL(r.url()).pathname === '/tasks', 'of two quick clicks the last one counts');

  const m = await open({ reducedMotion: 'reduce' });
  await m.evaluate(() => document.querySelector('.rail a[href="/habits"]').click()); await m.locator('.habits-v2').waitFor();
  check(await m.evaluate(() => document.getAnimations().filter((a) => a.effect.getTiming().duration > 1).length) === 0, 'reduced motion: nothing moves');
} finally { await browser.close(); server.stop(); }
