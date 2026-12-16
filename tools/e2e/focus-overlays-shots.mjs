import { mkdirSync } from 'node:fs';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';

const stage = process.env.OVERLAY_STAGE ?? 'after';
const out = 'reports/shots/focus-overlays';
mkdirSync(out, { recursive: true });
const server = await startServer();
let browser;
try {
  browser = await launch({ args: ['--mute-audio', '--force-color-profile=srgb'] });
  const api = await demoAccount(client(server.url), { history: 0 });
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const page = await context.newPage();
  const noon = new Date();
  noon.setHours(10, 0, 0, 0);
  await page.clock.setFixedTime(noon);
  const key = 'day:' + iso(noon);
  const day = (await api.get(key)).value;
  const active = { blockId: null, label: 'Chapter draft', phase: 'focus', plannedMin: 25,
    startedAt: new Date(noon.getTime() - 7 * 60000).toISOString(), pausedLeft: null };
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width, height });
    for (const view of ['skip', 'picker', 'settings']) {
      await api.put(key, { ...day, focus: { sessions: [], active: view === 'skip' ? active : null } });
      await page.goto(server.url + '/focus');
      await page.evaluate(() => document.fonts.ready);
      if (view === 'skip') await page.getByRole('button', { name: 'Skip', exact: true }).click();
      if (view === 'picker') {
        await page.locator('button.bp-chip').click();
        await page.getByRole('option', { name: /Chapter draft/ }).click();
        await page.locator('button.bp-chip').click();
      }
      if (view === 'settings') await page.locator('.focus-config-anchor button').click();
      for (const theme of ['light', 'dark']) {
        await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
        await page.locator('.focus-panel').screenshot({ path: `${out}/${stage}-${view}-${width}-${theme}.png` });
      }
      if (view === 'settings') {
        const bounds = await page.locator('.focus-settings-view').evaluate(view => {
          const range = view.querySelector('[aria-label="Long break every"]').getBoundingClientRect();
          return { rangeBottom: range.bottom, viewBottom: view.getBoundingClientRect().bottom,
            cardBottom: view.closest('.focus-panel').getBoundingClientRect().bottom };
        });
        console.log(`${stage} ${width} settings ${JSON.stringify(bounds)}`);
      }
    }
  }
  console.log(`PASS ${stage}: 12 focus overlay screenshots`);
} finally {
  await browser?.close();
  server.stop();
}
