import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const server = await startServer();
let browser;
try {
  const time = new Date('2026-11-20T12:00:00+03:00');
  const api = await demoAccount(client(server.url), { today: time });
  const { value: settings } = await api.get('settings');
  await api.put('settings', { ...settings, features: { ...settings.features, friends: true } });

  browser = await launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'Europe/Istanbul' });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const page = await context.newPage();
  await page.clock.setFixedTime(time);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.addInitScript(() => {
    let session = 0;
    let first = 0;
    let last = 0;
    window.focusCLS = 0;
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) {
        if (entry.hadRecentInput) continue;
        const at = entry.startTime;
        // CLS takes the largest session with gaps under 1 s and a total duration under 5 s.
        if (session && at - last < 1000 && at - first < 5000) session += entry.value;
        else { session = entry.value; first = at; }
        last = at;
        window.focusCLS = Math.max(window.focusCLS, session);
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });

  const start = Date.now();
  await page.goto(`${server.url}/focus`);
  await page.locator('.focus-history .chart svg').first().waitFor();
  await page.locator('.focus-side .friends').waitFor();
  await page.waitForTimeout(Math.max(0, 7000 - (Date.now() - start)));
  const cls = await page.evaluate(() => window.focusCLS);
  console.log(`Focus CLS at 1440×900: ${cls.toFixed(4)}`);
  assert.ok(cls < 0.05, `Focus CLS must be below 0.05 (got ${cls})`);
} finally {
  await browser?.close();
  server.stop();
}
