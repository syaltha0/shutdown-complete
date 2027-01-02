// The plans hang together: a quarter's to-do is taken into the month, the week and a day, and is one to-do all along.
// The plans above the day scroll as pages: no card on them scrolls on its own.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount, iso, weekOf } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const D = iso(new Date()), W = `week:${weekOf(D)}`, M = `month:${D.slice(0, 7)}`, Q = `quarter:${D.slice(0, 4)}-Q${Math.ceil(Number(D.slice(5, 7)) / 3)}`;
const pathOf = (key) => `/${key.replace(':', '/')}`;
const server = await startServer(), browser = await launch();
try {
  const api = await demoAccount(client(server.url), { lang: 'en' });
  const value = async (key) => (await api.get(key)).value;
  const row = (id, text, more = {}) => ({ id, text, done: false, ...more });
  await api.put(Q, { ...await value(Q), priorities: [row('qp', 'Health')], todos: [row('qt', 'Renew the passport')] });
  const open = async (width, height) => {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
    await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    const page = await context.newPage();
    page.on('pageerror', (e) => { throw e; });
    return page;
  };
  const page = await open(1440, 900);
  const until = async (test, label) => { for (let i = 0; i < 40; i++) { if (await test()) return; await page.waitForTimeout(150); } assert.fail(label); };
  const take = async (key, list, text) => { await page.goto(server.url + pathOf(key)); await page.locator(`${list} .from-above button`, { hasText: text }).click(); };

  await take(M, '.plan-todos', 'Renew the passport');
  await until(async () => (await value(M)).todos?.[0]?.same === true, 'taken into the month');
  await take(M, '.plan-priorities', 'Health');
  await until(async () => (await value(M)).priorities?.[0]?.up.id === 'qp', 'the priority is tied to the quarter');
  assert.equal((await value(M)).priorities[0].same, undefined, 'a priority is not the same as the one it serves');
  await take(W, '.plan-todos', 'Renew the passport');
  await until(async () => (await value(W)).todos?.length === 1, 'taken into the week');
  assert.equal(await page.locator('.plan-todos .from-above').count(), 0, 'what was taken is not offered again');
  await take(`day:${D}`, '.day-tasks', 'Renew the passport');
  await until(async () => (await value(`day:${D}`)).tasks.some((x) => x.same), 'taken onto the day');
  console.log('PASS a to-do goes from the quarter to the day');

  const all = async () => [(await value(Q)).todos[0].done, (await value(M)).todos[0].done, (await value(W)).todos[0].done, (await value(`day:${D}`)).tasks.find((x) => x.same).done];
  const saved = page.waitForResponse(r => r.request().method() === 'PUT' && decodeURIComponent(new URL(r.url()).pathname) === '/api/doc/day:' + D && r.ok());
  await page.getByRole('checkbox', { name: 'Done: Renew the passport' }).check();
  assert.deepEqual((await (await saved).json()).related.sort(), [M, Q, W].sort());
  await until(async () => (await all()).every(Boolean), 'ticked on the day, ticked everywhere');
  await page.goto(server.url + pathOf(M));
  const box = page.locator('.plan-todos .check').first();
  await box.waitFor();
  assert.equal(await box.isChecked(), true);
  await box.uncheck();
  await until(async () => (await all()).every((x) => !x), 'unticked in the month, unticked everywhere');
  console.log('PASS ticking one ticks the same to-do in every plan');

  for (const [width, height] of [[1920, 1080], [1366, 768], [1024, 700], [390, 844]]) {
    const view = await open(width, height);
    for (const key of [W, M, Q]) {
      await view.goto(server.url + pathOf(key));
      await view.locator('.plan-goals .check-row').first().waitFor();
      await view.waitForTimeout(300);
      const seen = await view.evaluate(() => ({
        wide: document.documentElement.scrollWidth - innerWidth,
        // the hours of the week may scroll; the lists may not
        inner: [...document.querySelectorAll('.canvas .panel, .canvas .panel *')].filter((el) => !el.closest('.week-cal-scroll, textarea') && /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1).map((el) => el.className),
        lists: [...document.querySelectorAll('.plan-list')].map((el) => Math.round(el.getBoundingClientRect().top)),
      }));
      assert.ok(seen.wide <= 0, `${key} ${width}: ${seen.wide}px too wide`);
      assert.deepEqual(seen.inner, [], `${key} ${width}: a card scrolls on its own`);
      assert.equal(seen.lists.length, 3);
      // the week (in a wide window) and the quarter put priorities over to-dos, so that what follows stands beside them
      assert.equal(new Set(seen.lists).size, key === M || width <= 1100 ? 3 : key === Q || width >= 1500 ? 2 : 1, `${key} ${width}: the three lists stand side by side only where they fit`);
    }
    await view.context().close();
  }
  console.log('PASS week, month and quarter scroll as pages');
} finally {
  await browser.close();
  await server.stop();
}
