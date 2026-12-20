// Fixes from the 2026-12-20 client review:
// 1. a language file that cannot load falls back to the other language, and with neither the page says so (no blank app);
// 2. a suggested break never moves or shortens time already spent today;
// 3. the estimate hint is offered only when the block can really grow before the end of the grid;
// 4. the overview's last-days list rows are named starting with what they show.
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

let passed = 0;
const check = (name, ok, detail = '') => { if (!ok) throw Error(name + (detail ? ' — ' + detail : '')); passed++; console.log('PASS ' + name); };
const today = '2026-12-16';
const block = (id, label, start, end, kind = 'deep') => ({ id, label, start, end, kind, note: '' });
const day = (columns) => ({ columns, tasks: [], notes: '', metrics: {}, shutdown: { done: false, at: null, steps: {} } });
const server = await startServer();
let browser;
try {
  const api = await demoAccount(client(server.url), { lang: 'en', history: 0 });
  const settings = { ...(await api.get('settings')).value, timeFormat: '24h', dayStart: 0, schedule: [], startHour: 8, endHour: 18, wholeDay: false };
  delete settings.suggestBreakAfter;
  await api.put('settings', settings);
  browser = await launch();
  const cookie = { name: 'sc_session', value: api.cookie.split('=')[1], url: server.url };

  // 1. language files
  for (const [blocked, expectLang, label] of [[/\/assets\/tr-[^/]+\.js$/, 'en', 'a missing Turkish file falls back to English'], [/\/assets\/(tr|en)-[^/]+\.js$/, null, 'with neither file the page explains and offers a reload']]) {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    await context.addCookies([cookie]);
    await context.addInitScript(() => { try { localStorage.setItem('sc-lang', 'tr'); } catch {} });
    await context.route(blocked, (route) => route.abort());
    const page = await context.newPage();
    await page.goto(server.url + '/day/' + today);
    if (expectLang) {
      await page.locator('.col.active').first().waitFor();
      check(label, await page.evaluate(() => document.documentElement.lang.startsWith('en')));
    } else {
      await page.locator('.boot-failed').waitFor();
      check(label, /could not load/.test(await page.locator('.boot-failed').innerText()) && await page.getByRole('button', { name: 'Reload · Yenile' }).isVisible());
    }
    await context.close();
  }

  // 2. breaks leave the morning alone in the afternoon; 3. the estimate hint at the end of the grid
  const ranLong = day([
    { from: null, closedAt: 570, blocks: [block('a', 'Writing', 540, 600)] },
    { from: 570, closedAt: null, blocks: [block('b', 'Writing', 570, 660)] },
  ]);
  for (const d of ['2026-12-12', '2026-12-13', '2026-12-14']) await api.put('day:' + d, ranLong);
  await api.put('day:' + today, day([{ from: null, closedAt: null, blocks: [block('m1', 'Reading', 540, 630), block('m2', 'Drafting', 630, 750), block('w', 'Writing', 1020, 1080)] }]));
  const context = await browser.newContext({ timezoneId: 'Europe/Istanbul', serviceWorkers: 'block' });
  await context.addCookies([cookie]);
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(today + 'T12:00:00Z')); // 15:00 in Istanbul
  await page.goto(server.url + '/day/' + today);
  await page.locator('.col.active .block', { hasText: 'Drafting' }).first().waitFor();
  await page.waitForTimeout(600);
  check('no break is offered for a morning run that is already over', await page.locator('.day-break-note').count() === 0);
  const stored = (await api.get('day:' + today)).value.columns[0].blocks.map((b) => `${b.id}:${b.start}-${b.end}`).join(',');
  check('the morning blocks are untouched', stored === 'm1:540-630,m2:630-750,w:1020-1080', stored);

  await page.locator('.col.active .block', { hasText: 'Writing' }).first().click();
  await page.locator('dialog[open]').waitFor();
  await page.waitForTimeout(1200);
  check('a block ending at the end of the grid gets no extension it cannot have', await page.locator('.est-hint').count() === 0);
  await context.close();

  // 4. last days as a list
  const s2 = (await api.get('settings')).value;
  const listCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  await listCtx.addCookies([cookie]);
  await api.put('settings', { ...s2, home: { version: 1, cards: [{ id: 'recent', size: 'wide', hidden: false, options: { look: 'list' } }] } });
  const listPage = await listCtx.newPage();
  await listPage.goto(server.url + '/');
  const listRow = listPage.locator('.b-recent-list a').first();
  await listRow.waitFor();
  {
    const name = await listRow.getAttribute('aria-label');
    const shown = (await listRow.innerText()).replace(/\s+/g, ' ').trim();
    check('a last-days row is named starting with what it shows', name.startsWith(shown.split(' ').slice(0, 2).join(' ')), `${name} / ${shown}`);
  }
  await listCtx.close();
  // 5. the tab names the screen (WCAG 2.4.2)
  const tctx = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'Europe/Istanbul' });
  await tctx.addCookies([cookie]);
  const tp = await tctx.newPage();
  const titleOf = async (path, ready) => { await tp.goto(server.url + path); await tp.locator(ready).first().waitFor(); await tp.waitForFunction(() => document.title.includes(' · ')); return tp.title(); };
  check('Tasks names itself in the tab', (await titleOf('/tasks', 'main h1')) === 'Tasks · Shutdown Complete');
  check('Habits names itself in the tab', (await titleOf('/habits', 'main h1')) === 'Habits · Shutdown Complete');
  check('a day names its date in the tab', /^Wednesday 16 December · Shutdown Complete$/.test(await titleOf('/day/' + today, '.col.active')));
  // 6. the skip link (WCAG 2.4.1)
  await tp.goto(server.url + '/tasks'); await tp.locator('main h1').first().waitFor();
  await tp.keyboard.press('Tab');
  const skip = tp.locator('.skip-link');
  check('the first Tab reaches the skip link, which shows itself', await skip.evaluate((el) => el === document.activeElement) && (await skip.boundingBox()).y >= 0);
  await tp.keyboard.press('Enter');
  check('the skip link moves focus to the screen', await tp.evaluate(() => document.activeElement?.id === 'main'));
  await tctx.close();
  // 7. high-contrast mode keeps the data marks
  const fctx = await browser.newContext({ serviceWorkers: 'block', forcedColors: 'active', viewport: { width: 1440, height: 900 } });
  await fctx.addCookies([cookie]);
  const fp = await fctx.newPage();
  await api.put('settings', { ...(await api.get('settings')).value, home: { version: 1, cards: [{ id: 'recent', size: 'wide', hidden: false, options: {} }, { id: 'weeks', size: 'wide', hidden: false, options: {} }] } });
  await fp.goto(server.url + '/'); await fp.locator('.b-recent').waitFor(); await fp.waitForTimeout(400);
  const fills = await fp.evaluate(() => [...document.querySelectorAll('.b-recent-track > i, .b-heat [class*="heat-"]')].map((el) => getComputedStyle(el).backgroundColor).filter((c) => c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent').length);
  check('in forced colours the bars and heat cells keep a fill', fills > 0, String(fills));
  await fctx.close();
  // 8. 'more contrast' in the system darkens secondary text
  for (const [scheme, want] of [['light', '#3d3d3d'], ['dark', '#d4d4d4']]) {
    const cctx = await browser.newContext({ serviceWorkers: 'block', colorScheme: scheme, contrast: 'more' });
    await cctx.addCookies([cookie]);
    const cp = await cctx.newPage(); await cp.goto(server.url + '/tasks'); await cp.locator('main h1').first().waitFor();
    check(`more contrast darkens secondary text (${scheme})`, (await cp.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--muted').trim())) === want);
    await cctx.close();
  }
  console.log(`${passed} passed`);
} finally {
  await browser?.close();
  server.stop();
}
