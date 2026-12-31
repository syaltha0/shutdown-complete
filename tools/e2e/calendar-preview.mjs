import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { startServer, client } from '../lib/server.mjs';

const timezoneId = 'Europe/Istanbul';
const date = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
const day = date.replaceAll('-', '');
const feed = createServer((req, res) => {
  const starts = [
    `;VALUE=DATE:${day}`, `;TZID=Asia/Tokyo:${day}T150000`, `:${day}T070000Z`,
    `:${day}T110000`, `;TZID=FixtureZone:${day}T120000`,
  ];
  res.writeHead(200, { 'content-type': 'text/calendar' });
  res.end(['BEGIN:VCALENDAR', ...starts.flatMap((start, i) => [
    'BEGIN:VEVENT', `UID:preview-${i}`, `SUMMARY:${req.url}`, `DTSTART${start}`, 'END:VEVENT',
  ]), 'END:VCALENDAR'].join('\r\n'));
}).listen(0, '127.0.0.1');
await once(feed, 'listening');

const token = 'example-preview-token';
const address = `http://127.0.0.1:${feed.address().port}/calendar.ics?token=${token}`;
let server, browser;
try {
  server = await startServer({ env: { CALENDAR_PRIVATE_HOSTS: '127.0.0.1' } });
  browser = await launch();
  for (const [lang, labels] of Object.entries({
    en: ['Preview', 'Preview Work', 'Add calendar', 'All day', 'Source time zone: Asia/Tokyo', 'UTC',
      'Floating, uses your time zone', 'Unknown zone, treated as Europe/Istanbul'],
    tr: ['Önizle', 'Work takvimini önizle', 'Takvimi ekle', 'Tüm gün', 'Kaynak saat dilimi: Asia/Tokyo', 'UTC',
      'Kaynakta saat dilimi yok. Cihazının saat dilimi kullanılıyor', 'Bilinmeyen saat dilimi, Europe/Istanbul olarak yorumlandı'],
  })) {
    const api = await demoAccount(client(server.url), { lang, timeFormat: '24h' });
    const context = await browser.newContext({ timezoneId, viewport: lang === 'tr' ? { width: 390, height: 844 } : { width: 1440, height: 900 } });
    try {
      await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
      const page = await context.newPage();
      const settings = await api.get('settings'), dayDoc = await api.get(`day:${date}`);
      const writes = [];
      page.on('request', request => {
        if (request.method() === 'PUT' && new URL(request.url()).pathname.startsWith('/api/doc/')) writes.push(request.url());
      });
      const [previewLabel, linkedLabel, addLabel, ...treatments] = labels;
      await page.goto(server.url + '/settings/calendars');
      await page.locator('[aria-labelledby=s-cal] .set-toggle').click();
      await page.locator('#cal-name').fill('Work');
      await page.locator('#cal-url').fill(address);
      const preview = page.locator('.set-feed-preview');
      const assertPreview = async () => {
        await preview.locator('li').nth(4).waitFor();
        assert.deepEqual(await preview.locator('li span').allTextContents(), treatments);
        assert.deepEqual(await preview.locator('time').evaluateAll(times => times.map(time => time.dateTime)), Array(5).fill(date));
        const [allDay, ...timed] = await preview.locator('time').allTextContents();
        assert.doesNotMatch(allDay, /\d{2}:\d{2}/);
        assert.deepEqual(timed.map(time => time.match(/\d{1,2}:\d{2}/)?.[0]), ['09:00', '10:00', '11:00', '12:00']);
        assert.ok(!(await preview.textContent()).includes(token));
      };
      const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/calendar/check');
      await page.getByRole('button', { name: previewLabel, exact: true }).click();
      const checked = await response;
      assert.equal(checked.status(), 200);
      assert.equal(checked.headers()['cache-control'], 'no-store');
      assert.ok(!(await checked.text()).includes(token));
      await assertPreview();
      assert.equal(await page.locator('.settings-draft-bar').count(), 0);
      assert.deepEqual(await api.get('settings'), settings);
      assert.deepEqual(await api.get(`day:${date}`), dayDoc);
      assert.deepEqual(writes, []);
      console.log(`PASS ${lang} unsaved preview with local times and five time-zone treatments`);

      await page.getByRole('button', { name: addLabel, exact: true }).click();
      // Hold the PUT after the optimistic update: the user must still see
      // the saving state until the server accepts the calendar.
      const bar = page.locator('.settings-draft-bar');
      const release = Promise.withResolvers();
      await page.route('**/api/doc/settings', async route => {
        if (route.request().method() === 'PUT') await release.promise;
        await route.continue();
      });
      const sent = page.waitForRequest(r => r.method() === 'PUT' && new URL(r.url()).pathname === '/api/doc/settings');
      await bar.locator('button').last().click();
      await sent;
      try {
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        assert.equal(await bar.locator('button:disabled').count(), 2);
        if (lang === 'en') await page.locator('.feed-item button.icon').click();
      } finally { release.resolve(); }
      if (lang === 'en') {
        // A removal made while adding the calendar is still an unsaved edit.
        await bar.locator('button:enabled').first().waitFor();
        assert.equal(await page.locator('.feed-item').count(), 0);
        await bar.locator('button').first().click();
      }
      await bar.waitFor({state: 'hidden'});
      const linked = await api.get('settings');
      assert.equal(linked.value.calendars[0].url, address);
      await page.reload();
      await page.getByRole('button', { name: linkedLabel, exact: true }).click();
      await assertPreview();
      assert.deepEqual(await api.get('settings'), linked);
      assert.deepEqual(await api.get(`day:${date}`), dayDoc);
      assert.equal(await page.locator('.settings-draft-bar').count(), 0);
      console.log(`PASS ${lang} linked preview leaves settings and the day plan unchanged`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  server?.stop();
  await new Promise(resolve => feed.close(resolve));
}
