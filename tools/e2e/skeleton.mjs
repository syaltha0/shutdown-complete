// While a screen's documents are on their way it shows placeholders, says nothing untrue ("0 m", "no goals"), does not
// overflow, and leaves none behind once they are here. Desktop in English, phone in Turkish.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso, weekOf } from '../lib/demo.mjs';
const s = await startServer(), b = await launch();
try {
  const D = iso(new Date()), W = weekOf(D), Y = D.slice(0, 4), M = D.slice(0, 7), Q = `${Y}-Q${Math.ceil(+D.slice(5, 7) / 3)}`;
  const routes = ['/?overview', `/day/${D}`, `/week/${W}`, `/review/${W}`, `/month/${M}`, `/quarter/${Q}`, `/year/${Y}`, '/agenda', '/focus', '/tasks', '/habits',
    '/metrics', `/shutdown/${D}`, '/boards', '/grades', '/time', '/routines', '/bills', `/plan/${D}`, `/plan/${W}`, `/plan/${M}`, `/plan/${Y}`, '/settings/server'];
  for (const [lang, width, height] of [['en', 1440, 900], ['tr', 390, 844]]) {
    const api = client(s.url); await demoAccount(api, { lang });
    const st = (await api.call('/api/doc/settings')).body.value;
    await api.put('settings', { ...st, features: { ...st.features, grades: true, timeReport: true, routines: true, bills: true } });
    const c = await b.newContext({ viewport: { width, height }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
    const todo = routes.filter((u) => lang === 'en' || u !== '/settings/server'), bad = [];
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let u; (u = todo.shift());) {
        const p = await c.newPage(); let go; const gate = new Promise((r) => { go = r; });
        p.on('pageerror', (e) => bad.push(`${lang} ${u}: ${e.message}`));
        await p.route((x) => /^\/api\/(docs|doc\/(?!settings)|teams|review|week|admin)/.test(x.pathname), async (r) => { await gate; await r.continue().catch(() => {}); });
        try {
          await p.goto(s.url + u);
          await p.locator('main .title-row').first().waitFor();
          await p.locator('main .skeleton').first().waitFor();
          const seen = await p.evaluate(() => ({
            wide: document.documentElement.scrollWidth > innerWidth,
            untrue: [...document.querySelectorAll('main :is(.fw-value, .year-stats dd, .year-chart-detail, .year-month-detail, .year-quarter-title, .kpi-value, .fs-empty)')].filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()).filter((x) => /(^|\s)0($|\s|\/)|\bno\b|yok/i.test(x)),
            read: [...document.querySelectorAll('.skeleton')].filter((e) => !e.closest('[aria-hidden="true"]')).length,
          }));
          if (seen.wide) bad.push(`${lang} ${u}: overflows while loading`);
          if (seen.untrue.length) bad.push(`${lang} ${u}: says ${seen.untrue.join(' | ')}`);
          if (seen.read) bad.push(`${lang} ${u}: a placeholder is read out`);
          go();
          await p.waitForFunction(() => !document.querySelector('main .skeleton'), null, { timeout: 10000 });
        } catch (e) { bad.push(`${lang} ${u}: ${e.message.split('\n')[0]}`); } finally { go(); await p.close(); }
      }
    }));
    assert.deepEqual(bad, []);
    console.log(`PASS skeleton ${lang} ${width}px`);
    await c.close();
  }
} finally { await b.close(); await s.stop(); }
