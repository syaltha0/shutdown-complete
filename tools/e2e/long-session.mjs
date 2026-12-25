import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer as createHttpServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { launch } from '../lib/browser.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const server = await startServer();
let vite, http, browser;
const pass = (label) => console.log('PASS ' + label);
const from = 'day:2030-01-07';
const to = 'day:2030-01-13';
const weekPath = '/week/2030-W02';
const offlineKey = 'day:2030-02-05';
const conflictKey = 'day:2030-02-06';
const dates = Array.from({ length: 2000 }, (_, n) =>
  'day:' + new Date(Date.UTC(2010, 0, n + 1)).toISOString().slice(0, 10));
const block = (label) => ({ id: 'long-session', start: 600, end: 660, kind: 'deep', label, note: '' });
const withBlock = (doc, label) => ({ ...doc, columns: [{ from: null, closedAt: null, blocks: [block(label)] }] });

try {
  const api = await demoAccount(client(server.url), { lang: 'en' });
  const base = (await api.get('day:' + iso(new Date()))).value;
  await api.put(from, withBlock(base, 'Existing plan'));
  for (const key of [offlineKey, conflictKey]) await api.put(key, base);

  // Use the dev build of the same app for cache counters and direct document loads.
  vite = await createServer({
    root: fileURLToPath(new URL('../../client/', import.meta.url)),
    server: { middlewareMode: true, hmr: false, proxy: { '/api': { target: server.url } } },
  });
  http = createHttpServer(vite.middlewares);
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const url = 'http://localhost:' + http.address().port;
  browser = await launch();
  const context = await browser.newContext({
    reducedMotion: 'reduce', serviceWorkers: 'block', timezoneId: 'UTC',
  });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url }]);
  const page = await context.newPage();
  await page.goto(url + '/day/' + offlineKey.slice(4));
  await page.locator('.notes-area').waitFor();

  const visit = (keys) => page.evaluate(async (keys) => {
    const { docStoreDebug: store } = await import('/src/lib/useDoc.ts');
    for (let start = 0; start < keys.length; start += 16) {
      await Promise.all(keys.slice(start, start + 16).map((key) => store.load(key)));
    }
  }, keys);
  const cache = (keys) => page.evaluate(async (keys) => {
    const { docStoreDebug: store } = await import('/src/lib/useDoc.ts');
    return { limit: store.idleLimit, idle: store.idleSize(), present: keys.map(store.has) };
  }, keys);
  const rangeVisits = () => page.evaluate(async ({ from, to }) => {
    const { docStoreDebug } = await import('/src/lib/useDoc.ts');
    return docStoreDebug.rangeVisits(from, to);
  }, { from, to });
  const update = (key, value, asBlock = false) => page.evaluate(async ({ key, value, asBlock }) => {
    const { updateKey } = await import('/src/lib/useDoc.ts');
    const { emptyDay } = await import('/src/lib/model.ts');
    await updateKey(key, emptyDay, (day) => asBlock
      ? { ...day, columns: [{ from: null, closedAt: null, blocks: [value] }] }
      : { ...day, notes: value });
  }, { key, value, asBlock });
  const savedWrite = (key) => page.waitForResponse((res) => decodeURIComponent(res.url()).endsWith('/api/doc/' + key)
    && res.request().method() === 'PUT' && res.ok());

  await visit(dates);
  const warm = await cache([dates[0], dates.at(-1), offlineKey]);
  assert.deepEqual(warm.present, [false, true, true]);
  assert.equal(warm.idle, warm.limit, 'idle cache stays bounded after 2,000 dates');
  pass('2,000 visits evict old inactive dates and retain the open day');

  await page.evaluate(async (path) => (await import('/src/lib/router.ts')).navigate(path, true), weekPath);
  const summary = page.locator('.daylist');
  const existing = summary.locator('a[href="/day/2030-01-07"]');
  const created = summary.locator('a[href="/day/2030-01-08"]');
  await existing.getByText('Existing plan', { exact: false }).waitFor();
  assert.equal(await summary.locator('a.dayrow').count(), 7);
  const initialVisits = await rangeVisits();
  assert.ok(initialVisits > 0 && initialVisits <= 7, 'the week inspects at most its seven cached keys');
  // Cover the interval the previous implementation used to scan the shared map.
  await page.waitForTimeout(1200);
  assert.equal(await rangeVisits(), initialVisits);
  pass('the week renders seven days with bounded reads and no idle scans');

  const newKey = 'day:2030-01-08';
  assert.equal((await api.get(newKey)).version, 0);
  await Promise.all([
    savedWrite(from), savedWrite(newKey),
    update(from, block('Edited plan'), true), update(newKey, block('New plan'), true),
    existing.getByText('Edited plan', { exact: false }).waitFor(),
    created.getByText('New plan', { exact: false }).waitFor(),
  ]);
  pass('editing an existing day and creating a new day both update the open week');

  await visit(dates.slice(0, warm.limit + 16));
  assert.deepEqual((await cache([offlineKey, from])).present, [false, true]);
  await visit([offlineKey, conflictKey]);
  await api.put(conflictKey, { ...base, notes: 'Server edit' });
  await context.setOffline(true);
  await update(offlineKey, 'Saved after reconnect');
  await update(conflictKey, 'Kept as a draft');
  await page.waitForFunction(async (keys) => {
    const { pendingDocs } = await import('/src/lib/useDoc.ts');
    return keys.every((key) => pendingDocs().some((doc) => doc.key === key && doc.status === 'offline'));
  }, [offlineKey, conflictKey]);
  // Inactive queued entries must survive pressure until their writes have been resolved.
  await visit(dates.slice(0, warm.limit + 16));
  assert.deepEqual((await cache([offlineKey, conflictKey, from])).present, [true, true, true]);
  await Promise.all([savedWrite(offlineKey), context.setOffline(false)]);
  assert.equal((await api.get(offlineKey)).value.notes, 'Saved after reconnect');
  await page.waitForFunction(async (key) =>
    (await import('/src/lib/drafts.ts')).readDrafts(key)[0]?.value.notes === 'Kept as a draft', conflictKey);
  await page.waitForFunction(async (keys) =>
    !(await import('/src/lib/useDoc.ts')).pendingDocs().some(({ key }) => keys.includes(key)), [offlineKey, conflictKey]);
  // The global conflict notice subscribes to the day it shows. A draft for the open week takes priority.
  const notice = page.locator('.draft');
  const showDraft = notice.getByRole('button', { name: 'Show my changes' });
  await showDraft.click();
  await notice.getByText('Kept as a draft', { exact: true }).waitFor();
  await page.evaluate(async () => {
    const { saveDrafts } = await import('/src/lib/drafts.ts');
    await saveDrafts('week:2030-W02', [{ notes: 'Draft for the open week' }], 0);
  });
  await showDraft.click();
  await notice.getByText('Draft for the open week', { exact: true }).waitFor();
  await visit(dates.slice(400, 400 + warm.limit + 16));
  assert.deepEqual((await cache([offlineKey, conflictKey, from])).present, [false, false, true]);
  assert.equal(await page.evaluate(async (key) =>
    (await import('/src/lib/drafts.ts')).readDrafts(key)[0]?.value.notes, conflictKey), 'Kept as a draft');
  pass('offline writes reconnect, acknowledged entries can be evicted, and conflict drafts survive eviction');

  console.log('ALL PASS');
} finally {
  await browser?.close();
  if (http) await new Promise((resolve) => http.close(resolve));
  await vite?.close();
  server.stop();
}
