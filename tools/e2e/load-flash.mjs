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
  // The calendar menu is usable while the Day document is still loading.
  {
    const date = '2026-11-18';
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const pattern = '**/api/doc/day%3A' + date;
    const holdDay = async request => { await gate; await request.continue(); };
    await p.route(pattern, holdDay);
    try {
      await p.goto(s.url + '/day/' + date);
      const launcher = p.locator('.calendar-view > button');
      const menu = p.locator('.calendar-menu:popover-open');
      await launcher.press('Enter');
      const focused = menu.getByRole('button', { name: 'Close', exact: true });
      assert.equal(await focused.evaluate(el => el === document.activeElement), true, 'opening the Day menu while loading gives it focus');
      release();
      await p.locator('.day-screen .spread').waitFor();
      assert.equal(await menu.count(), 1, 'the Day menu stays open after the document arrives');
      assert.equal(await focused.evaluate(el => el === document.activeElement), true, 'loading does not take focus out of the Day menu');
      await p.keyboard.press('Escape');
      assert.equal(await launcher.evaluate(el => el === document.activeElement), true, 'Escape returns to the original Day launcher');
      console.log('PASS the Day calendar menu survives loading');
    } finally {
      release();
      await p.unroute(pattern, holdDay);
    }
  }

  const flashes = [];
  const probe = () => p.evaluate(() => [...document.querySelectorAll('.empty, .is-empty, [class*="empty"]')].filter(e => e.getClientRects().length && !e.closest('.skeleton')).map(e => (e.className + ' ' + (e.textContent || '').trim().slice(0, 50))));
  for (const [n, u] of Object.entries(routes)) {
    await p.goto(s.url + u); const early = []; for (let i = 0; i < 12; i++) { await p.waitForTimeout(100); early.push(...await probe()); }
    await p.waitForTimeout(2500); const late = await probe();
    const gone = [...new Set(early)].filter(x => !late.includes(x));
    if (gone.length) flashes.push(`${n}: ${gone.join(' | ')}`);
  }
  assert.deepEqual(flashes, [], 'empty states that flash while loading');

  // Lazy-loaded signed-in route (/settings): consistent status + placeholder while chunk loads, no focus jump or overflow.
  {
    const sc = await b.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    await sc.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
    const sp = await sc.newPage();
    let release;
    const gate = new Promise(r => { release = r; });
    await sp.route('**/assets/Settings-*.js', async r => { await gate; await r.continue(); });
    await sp.goto(s.url + '/');
    await sp.locator('a[href="/settings"]').first().waitFor({ state: 'visible' });
    await sp.evaluate(() => {
      const link = document.querySelector('a[href="/settings"]');
      link.focus();
      window.__beforeActive = document.activeElement;
    });
    await sp.keyboard.press('Enter');
    await sp.locator('.screen-loading[role="status"]').waitFor({ state: 'attached' });
    await sp.locator('.screen-loading-body .skeleton').first().waitFor({ state: 'visible' });
    const during = await sp.evaluate(() => {
      const el = document.querySelector('.screen-loading[role="status"]');
      return {
        text: (el?.textContent || '').trim(),
        live: el?.getAttribute('aria-live'),
        focusSame: document.activeElement === window.__beforeActive,
        overflow: document.documentElement.scrollWidth > window.innerWidth,
        emptyVisible: [...document.querySelectorAll('main .empty')].some(e => e.getClientRects().length > 0),
      };
    });
    assert.equal(during.text, 'Loading…', 'signed-in lazy route status text');
    assert.equal(during.live, 'polite', 'signed-in lazy route aria-live');
    assert.equal(during.focusSame, true, 'signed-in lazy route must not jump focus');
    assert.equal(during.overflow, false, 'signed-in lazy route must not overflow horizontally');
    assert.equal(during.emptyVisible, false, 'signed-in lazy route must not show false empty state');
    release();
    await sp.locator('.screen-loading').waitFor({ state: 'detached' });
    await sp.locator('.settings, h1').first().waitFor({ state: 'visible' });
    const after = await sp.evaluate(() => [...document.querySelectorAll('[role="status"]')].some(e => (e.textContent || '').trim() === 'Loading…'));
    assert.equal(after, false, 'signed-in lazy route status must disappear after load');
    await sc.close();
  }

  // Lazy-loaded auth screen (/login) when signed out, in both English and Turkish.
  for (const [lang, expected] of [['en', 'Loading…'], ['tr', 'Yükleniyor…']]) {
    const ac = await b.newContext({ viewport: { width: 360, height: 800 }, reducedMotion: 'reduce' });
    await ac.addInitScript(l => localStorage.setItem('sc-lang', l), lang);
    const ap = await ac.newPage();
    let release;
    const gate = new Promise(r => { release = r; });
    await ap.route('**/assets/Auth-*.js', async r => { await gate; await r.continue(); });
    await ap.goto(s.url + '/login', { waitUntil: 'domcontentloaded' });
    await ap.locator('.screen-loading[role="status"]').waitFor({ state: 'attached' });
    await ap.locator('.screen-loading-body .skeleton').first().waitFor({ state: 'visible' });
    const during = await ap.evaluate(() => {
      const el = document.querySelector('.screen-loading[role="status"]');
      return {
        text: (el?.textContent || '').trim(),
        live: el?.getAttribute('aria-live'),
        activeTag: document.activeElement?.tagName,
        overflow: document.documentElement.scrollWidth > window.innerWidth,
        emptyVisible: [...document.querySelectorAll('.empty')].some(e => e.getClientRects().length > 0),
      };
    });
    assert.equal(during.text, expected, `/login (${lang}) status text`);
    assert.equal(during.live, 'polite', `/login (${lang}) aria-live`);
    assert.equal(during.activeTag, 'BODY', `/login (${lang}) must not jump focus`);
    assert.equal(during.overflow, false, `/login (${lang}) must not overflow horizontally`);
    assert.equal(during.emptyVisible, false, `/login (${lang}) must not show false empty state`);
    release();
    await ap.locator('.screen-loading').waitFor({ state: 'detached' });
    await ap.locator('form').first().waitFor({ state: 'visible' });
    const after = await ap.evaluate(exp => [...document.querySelectorAll('[role="status"]')].some(e => (e.textContent || '').trim() === exp), expected);
    assert.equal(after, false, `/login (${lang}) status must disappear after load`);
    await ac.close();
  }

  console.log(`PASS load-flash ${Object.keys(routes).length} screens + lazy loading states`);
} finally { await b.close(); await s.stop(); }
