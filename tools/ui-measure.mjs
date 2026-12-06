// Dumps computed style fingerprints (cards, card titles, buttons, links, inputs) per screen to spot drift.
//   npm run build && node tools/ui-measure.mjs > out.json
import { launch } from './lib/browser.mjs';
import { startServer, client } from './lib/server.mjs';
import { demoAccount, iso, weekOf } from './lib/demo.mjs';
const s = await startServer(), b = await launch();
try {
  const api = client(s.url);
  await demoAccount(api, { lang: 'en' });
  const D = iso(new Date()), W = weekOf(D);
  const routes = { home: '/', day: `/day/${D}`, week: `/week/${W}`, plan: `/plan/${W}`, review: `/review/${W}`, month: `/month/${D.slice(0, 7)}`,
    quarter: `/quarter/${D.slice(0, 4)}-Q4`, year: `/year/${D.slice(0, 4)}`, agenda: '/agenda', focus: '/focus', tasks: '/tasks', boards: '/boards',
    habits: '/habits', metrics: '/metrics', countdown: '/countdown', search: '/search', templates: '/templates', shutdown: '/shutdown', settings: '/settings' };
  const c = await b.newContext({ reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
  await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
  const p = await c.newPage();
  const res = {};
  for (const [name, url] of Object.entries(routes)) {
    await p.goto(s.url + url); await p.waitForTimeout(600);
    res[name] = await p.evaluate(() => {
      const main = document.querySelector('.canvas') ?? document.body;
      const tally = (sel, f) => { const m = {}; for (const el of main.querySelectorAll(sel)) { if (!el.offsetParent) continue; const k = f(getComputedStyle(el), el); m[k] = (m[k] ?? 0) + 1; } return m; };
      return {
        cards: tally('.panel, [class*="card"]:not(button):not(a)', (s, el) => `${el.className.split(' ')[0]} pad=${s.padding} r=${s.borderRadius} b=${s.borderTopWidth}`),
        h2: tally('h2, h3', (s, el) => `${el.tagName} ${s.fontSize}/${s.fontWeight}`),
        buttons: tally('button, a.btn', (s, el) => `h=${Math.round(el.getBoundingClientRect().height)} fs=${s.fontSize} fw=${s.fontWeight} bd=${s.borderTopWidth} r=${s.borderRadius} ul=${s.textDecorationLine}`),
        links: tally('a:not(.btn), .card-link', (s, el) => `${el.className || 'a'} ul=${s.textDecorationLine} fw=${s.fontWeight}`),
        inputs: tally('input:not([type=checkbox]):not([type=radio]), select, textarea', (s, el) => `${el.tagName} h=${Math.round(el.getBoundingClientRect().height)} r=${s.borderRadius} fs=${s.fontSize}`),
        checks: tally('input[type=checkbox], [role=checkbox]', (s, el) => `${el.className.split(' ')[0] || 'native'} ${Math.round(el.getBoundingClientRect().width)} r=${s.borderRadius}`),
      };
    });
  }
  console.log(JSON.stringify(res, null, 1));
} finally { await b.close(); await s.stop(); }
