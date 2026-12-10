import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer as createVite } from 'vite';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const date = '2026-11-20';
const time = new Date(`${date}T11:39:40Z`);
const key = `day:${date}`;
const server = await startServer();
let browser, vite, http, cacheDir;
try {
  const api = await demoAccount(client(server.url), { lang: 'en', today: time, history: 0 });
  const day = (await api.get(key)).value;
  const columns = Array.from({ length: 3 }, (_, col) => ({
    from: col === 0 ? null : 480 + col * 30,
    closedAt: col === 2 ? null : 510 + col * 30,
    blocks: Array.from({ length: 15 }, (_, index) => {
      const start = 540 + index * 20;
      return { id: `c${col}-b${index}`, label: `Column ${col}, block ${index}`, start, end: start + (index % 2 === 0 ? 30 : 20), kind: 'deep', note: '' };
    }),
  }));
  await api.put(key, { ...day, columns });

  cacheDir = await mkdtemp(join(tmpdir(), 'day-tick-vite-'));
  vite = await createVite({
    root: resolve('client'), cacheDir,
    server: { middlewareMode: true, hmr: false, proxy: { '/api': { target: server.url, changeOrigin: false } } },
    plugins: [{
      name: 'count-day-tick-work',
      transform(source, id) {
        if (id.endsWith('/src/lib/layout.ts')) {
          return source.replace(/(export function layoutBlocks[^\n]+\{)/, '$1\n  window.__laneCalls++;');
        }
        if (id.endsWith('/src/screens/Day.tsx')) {
          return source.replace(/(export function Day[^\n]+\{)/, '$1\n  window.__dayRenders++;');
        }
      },
    }],
  });
  http = createServer(vite.middlewares);
  await new Promise((ok, fail) => http.listen(0, '127.0.0.1', ok).once('error', fail));
  const url = `http://127.0.0.1:${http.address().port}`;
  browser = await launch();
  const context = await browser.newContext({ timezoneId: 'UTC', viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url }]);
  const page = await context.newPage();
  await page.addInitScript(() => { window.__laneCalls = 0; window.__dayRenders = 0; });
  await page.clock.install({ time });
  await page.clock.pauseAt(new Date(time.getTime() + 1000));
  await page.goto(`${url}/day/${date}`);
  await page.locator('.col .block').last().waitFor();
  assert.equal(await page.locator('.col .block').count(), 45);
  assert.equal(await page.locator('.col').count(), 3);
  const marker = page.locator('.now-tag');
  await marker.waitFor();
  await page.waitForLoadState('networkidle');
  // Isolate clock work from the document poller and account refresh.
  await context.setOffline(true);
  await page.clock.runFor(2000);
  const counts = () => page.evaluate(() => [window.__laneCalls, window.__dayRenders]);
  assert.ok((await counts()).every(count => count > 0), 'render counters are connected');
  const before = await counts();
  assert.equal(await marker.textContent(), '11:39');
  assert.match(await page.locator('.block.current .bl').innerText(), /block 7/);
  await page.clock.runFor(30_000);
  await page.waitForFunction(() => document.querySelector('.now-tag')?.textContent === '11:40', null, { polling: 20 });
  assert.match(await page.locator('.block.current .bl').innerText(), /block 8/);
  const minute = await counts();
  const tick = minute.map((count, i) => count - before[i]);
  console.log('Calls per tick [lane layouts, Day renders]: ' + JSON.stringify(tick));
  assert.deepEqual(tick, [0, 0]);
  console.log('PASS dense day updates the clock without rendering Day or recalculating lanes');

  const block = page.locator('.col.active').getByRole('button', { name: /Column 2, block 8/ });
  await block.evaluate(el => el.focus());
  await page.keyboard.press('Alt+ArrowDown');
  assert.match(await block.getAttribute('aria-label'), /11:45/);
  assert.equal((await counts())[0] - minute[0], 1, 'only the edited column recomputes lanes');
  console.log('PASS block edit reflows only the edited column');
} finally {
  await browser?.close();
  if (http) await new Promise(ok => http.close(ok));
  await vite?.close();
  if (cacheDir) await rm(cacheDir, { recursive: true, force: true });
  server.stop();
}
