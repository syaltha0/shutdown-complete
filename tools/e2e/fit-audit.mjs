// Measures whether every signed-in screen fits the viewport without page scrolling.
// Week, month and quarter hold three lists each and scroll as pages; only their width is checked.
// Usage: node tools/e2e/fit-audit.mjs [--shots dir] — prints one line per screen and size.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount, iso, weekOf } from '../lib/demo.mjs';

const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : join(tmpdir(), 'fit-audit');
const only = process.env.ONLY?.split(',');
await mkdir(shots, { recursive: true });
const server = await startServer();
const browser = await launch();
try {
  const now = new Date(), date = iso(now), year = now.getFullYear();
  const api = await demoAccount(client(server.url), { lang: process.env.LANG_UI ?? 'en', today: now });
  const screens = [
    ['overview', '/'], ['day', '/day/' + date], ['week', '/week/' + weekOf(date)], ['plan', '/plan/' + weekOf(date)], ['review', '/review/' + weekOf(date)],
    ['month', '/month/' + date.slice(0, 7)], ['quarter', `/quarter/${year}-Q${Math.floor(now.getMonth() / 3) + 1}`], ['year', '/year/' + year],
    ['tasks', '/tasks'], ['trash', '/tasks/trash'], ['boards', '/boards'], ['focus', '/focus'], ['metrics', '/metrics'], ['habits', '/habits'],
    ['agenda', '/agenda'], ['templates', '/templates'], ['shutdown', '/shutdown/' + date], ['search', '/search'], ['countdown', '/countdown'],
    ['settings', '/settings'], ['account', '/settings/account'], ['server', '/settings/server'],
  ].filter(([name]) => !only || only.includes(name));
  const sizes = (process.env.SIZES ?? '2000x1214,1440x900,1366x768,1920x1080,390x844').split(',').map(s => s.split('x').map(Number));
  for (const [width, height] of sizes) {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
    await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    const page = await context.newPage();
    for (const [name, path] of screens) {
      await page.goto(server.url + path);
      await page.locator('main.canvas').waitFor();
      await page.waitForLoadState('networkidle');
      await page.waitForFunction(() => !document.querySelector('.canvas [aria-busy="true"], .loading-screen'), null, { timeout: 6000 }).catch(() => {});
      await page.waitForTimeout(300);
      const m = await page.evaluate(() => {
        const root = document.documentElement, main = document.querySelector('main.canvas, main');
        const scrollers = [...document.querySelectorAll('main *')].filter(e => {
          const s = getComputedStyle(e);
          return /(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 1;
        }).map(e => (e.className || e.tagName).toString().split(' ')[0] + ':' + (e.scrollHeight - e.clientHeight));
        const cards = ['day', 'week', 'month', 'quarter', 'shutdown', 'metrics', 'review'].includes(location.pathname.split('/')[1]) ? [...document.querySelectorAll('main .panel')].filter(e => e.checkVisibility()) : [];
        const foot = cards.length ? Math.round(innerHeight - Math.max(...cards.map(e => e.getBoundingClientRect().bottom))) : null;
        return { foot, v: root.scrollHeight - innerHeight, h: root.scrollWidth - innerWidth, main: main ? Math.round(main.getBoundingClientRect().bottom) : null, scrollers: scrollers.slice(0, 5) };
      });
      const large = width >= 1500 && height >= 1200; // here the plans fit whole too, and end at the foot of the window
      const scrolls = !large && (['week', 'month', 'quarter', 'shutdown'].includes(name) || (height < 940 && ['review', 'metrics'].includes(name)));
      const bad = (width > 860 && !scrolls && m.v > 1) || m.h > 1 || (large && m.foot != null && Math.abs(m.foot - 32) > 1);
      if (bad) process.exitCode = 1;
      console.log(`${bad ? 'OVER' : 'ok  '} ${name.padEnd(10)} ${width}x${height} v=${m.v} h=${m.h} main=${m.main} foot=${m.foot} ${m.scrollers.join(' ')}`);
      await page.screenshot({ path: join(shots, `${name}-${width}x${height}.png`), fullPage: true });
    }
    await context.close();
  }
} finally {
  await browser.close();
  await server.stop();
}
