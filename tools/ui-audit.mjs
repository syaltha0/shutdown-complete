// Captures every screen at desktop and phone width for a visual consistency audit.
//   npm run build && node tools/ui-audit.mjs <outdir> [light|dark] [filter] [en|tr]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launch } from './lib/browser.mjs';
import { startServer, client } from './lib/server.mjs';
import { demoAccount, iso, weekOf } from './lib/demo.mjs';

const out = process.argv[2] ?? 'reports/shots/ui-audit', theme = process.argv[3] ?? 'light', only = process.argv[4], lang = process.argv[5] ?? 'en';
mkdirSync(out, { recursive: true });
const s = await startServer(), b = await launch();
try {
  const api = client(s.url);
  await demoAccount(api, { lang });
  const D = iso(new Date()), W = weekOf(D);
  const routes = {
    home: '/', day: `/day/${D}`, week: `/week/${W}`, plan: `/plan/${W}`, review: `/review/${W}`, month: `/month/${D.slice(0, 7)}`,
    quarter: `/quarter/${D.slice(0, 4)}-Q${Math.floor(new Date().getMonth() / 3) + 1}`, year: `/year/${D.slice(0, 4)}`,
    agenda: '/agenda', focus: '/focus', tasks: '/tasks', boards: '/boards', habits: '/habits', metrics: '/metrics',
    countdown: '/countdown', search: '/search', templates: '/templates', shutdown: '/shutdown',
    settings: '/settings', account: '/settings/account', notifications: '/settings/notifications', status: '/settings/status',
  };
  const c = await b.newContext({ reducedMotion: 'reduce' });
  await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
  await c.addInitScript((t) => { try { localStorage.setItem('sc-theme', t); } catch {} }, theme);
  const p = await c.newPage();
  for (const [name, url] of Object.entries(routes)) {
    if (only && !only.split(',').includes(name)) continue;
    for (const width of (process.env.WIDTHS ?? '1440,390').split(',').map(Number)) {
      await p.setViewportSize({ width, height: width < 500 ? 844 : width < 1000 ? 1024 : width >= 1920 ? 1080 : 900 });
      await p.goto(s.url + url);
      await p.waitForTimeout(700);
      await p.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      await p.screenshot({ path: join(out, `${name}-${width}-${theme}${lang === 'en' ? '' : '-' + lang}.png`), fullPage: width < 1000 });
    }
  }
  console.log('done');
} finally { await b.close(); await s.stop(); }
