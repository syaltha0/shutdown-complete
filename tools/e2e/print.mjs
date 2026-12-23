// Every screen on paper: its title is there, nothing to click is, the planning scales take one landscape A4 each, and nothing sticks out.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const now = new Date(2026, 11, 23, 11, 15), out = process.env.PRINT_SHOTS ?? `${process.env.TEMP ?? '/tmp'}/print`; mkdirSync(out, { recursive: true });
const server = await startServer(), browser = await launch();
try {
  const api = await demoAccount(client(server.url), { lang: 'tr', today: now });
  for (const colorScheme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme, reducedMotion: 'reduce' });
    await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    const page = await context.newPage(); await page.clock.setFixedTime(now);
    for (const [path, title, most] of [['/day/2026-12-23', '23 Aralık', 1], ['/week', '52. hafta', 1], ['/month', 'Aralık 2026', 1], ['/quarter', '', 1], ['/habits', 'Alışkanlıklar', 1], ['/', 'Genel bakış', 2], ['/shutdown', 'Kapanış', 2], ['/metrics', 'Metrikler', 3]]) {
      await page.goto(server.url + path); await page.locator('h1').first().waitFor(); await page.waitForTimeout(900);
      const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true, path: `${out}/${colorScheme}${path.replace(/\W+/g, '-')}.pdf` });
      const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length;
      assert.ok(pages <= most, `${path} ${colorScheme}: ${pages} pages, at most ${most}`);
      await page.emulateMedia({ media: 'print' });
      await page.setViewportSize({ width: 1069, height: 740 });
      const seen = await page.evaluate(() => {
        const shown = (e) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getClientRects().length > 0;
        return {
          text: [...document.querySelectorAll('h1, .print-head')].filter(shown).map((e) => e.textContent).join(' '),
          controls: [...document.querySelectorAll('.btn, .stepper, .segmented, .rail, .tabbar, .skip-link, select')].filter(shown).map((e) => e.className + ' ' + e.textContent.slice(0, 20)),
          wide: document.documentElement.scrollWidth - innerWidth, ground: getComputedStyle(document.body).backgroundColor,
        };
      });
      assert.ok(seen.text.includes(title), `${path}: the title is printed (${seen.text})`);
      assert.deepEqual(seen.controls, [], `${path}: no controls on paper`);
      assert.ok(seen.wide <= 1, `${path}: ${seen.wide}px too wide`);
      assert.equal(seen.ground, 'rgb(255, 255, 255)', `${path} ${colorScheme}: white paper`);
      await page.emulateMedia({ media: null }); await page.setViewportSize({ width: 1440, height: 900 });
      console.log(`PASS print ${path} ${colorScheme}: ${pages} page${pages === 1 ? '' : 's'}`);
    }
    for (const path of ['/week', '/month']) { await page.goto(server.url + path); assert.equal(await page.getByRole('button', { name: 'Yazdır ya da PDF olarak kaydet' }).isVisible(), true); }
    await context.close();
  }
  console.log('PASS print: week and month have a print button');
} finally { await browser.close(); server.stop(); }
