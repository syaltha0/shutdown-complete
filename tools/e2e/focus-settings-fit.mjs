import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';

const server = await startServer();
let browser;
try {
  browser = await launch();
  const api = await demoAccount(client(server.url), { history: 0 });
  const key = 'day:' + iso(new Date());
  const day = (await api.get(key)).value;
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const page = await context.newPage();
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844], [360, 640]]) {
    const size = `${width}x${height}`;
    await page.setViewportSize({ width, height });
    for (const running of [false, true]) {
      const active = running ? { blockId: null, label: '', phase: 'focus', plannedMin: 25,
        startedAt: new Date().toISOString(), pausedLeft: null } : null;
      await api.put(key, { ...day, focus: { sessions: [], active } });
      await page.goto(server.url + '/focus');
      await page.getByRole('button', { name: running ? 'Pause' : 'Start focus', exact: true }).waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      const slider = page.getByRole('slider', { name: 'Long break every', exact: true });
      const fit = await slider.evaluate(input => {
        const view = input.closest('.focus-settings-view');
        const card = view.closest('.focus-panel');
        const nav = view.querySelector('.fc-nav');
        const fits = () => {
          const field = input.getBoundingClientRect();
          const area = view.getBoundingClientRect();
          const outer = card.getBoundingClientRect();
          return field.top >= Math.max(area.top, outer.top, nav.getBoundingClientRect().bottom) - 1
            && field.bottom <= Math.min(area.bottom, outer.bottom) + 1
            && field.left >= Math.max(area.left, outer.left) - 1
            && field.right <= Math.min(area.left + view.clientWidth, outer.right) + 1;
        };
        if (fits()) return 'initial';
        const field = input.getBoundingClientRect();
        const area = view.getBoundingClientRect();
        view.scrollTop += field.top - (area.top + nav.offsetHeight + 8);
        return fits() ? 'scroll' : 'clipped';
      });
      assert.notEqual(fit, 'clipped', `${size} ${running ? 'running' : 'idle'}: slider is clipped`);
      if (!running && width === 1440) assert.equal(fit, 'initial', `${size}: the default durations should fit on first open`);
      console.log(`ok ${size} ${running ? 'running' : 'idle'} (${fit})`);
    }
  }
} finally {
  await browser?.close();
  server.stop();
}
