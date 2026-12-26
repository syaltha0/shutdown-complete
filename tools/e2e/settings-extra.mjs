import { saveSettings } from '../lib/settings.mjs';
// Settings: Work days, Time format and Weekly review day, end to end (real server, real browser).
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { pushService } from '../../server/src/push.mjs';
import { openDb } from '../../server/src/db.mjs';
import { fakeSubscription } from '../lib/push-receive.mjs';

let checks = 0;
const ok = (c, m) => { assert(c, m); checks++; };
const equal = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };
const srv = await startServer(), browser = await launch();
try {
  const api = await demoAccount(client(srv.url), { lang: 'en', history: 0 });
  let activePage;
  const until = async (label, fn) => { await saveSettings(activePage); for (let i = 0; i < 60; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 150)); } throw new Error('timeout: ' + label); };
  const page = async (time, viewport = { width: 1440, height: 1000 }) => {
    const ctx = await browser.newContext({ viewport });
    await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: srv.url }]);
    await ctx.clock.install({ time: new Date(time) });
    activePage = await ctx.newPage(); return { ctx, p: activePage };
  };
  // a day with one 09:00 block
  await api.put('day:2026-11-29', { columns: [{ from: null, closedAt: null, blocks: [{ id: 'b1', start: 540, end: 600, label: 'Write', note: '', kind: 'deep' }] }], tasks: [], notes: '', metrics: {}, shutdown: { done: false, at: null, steps: {} } });

  // ---- Work days: default Monday to Friday, ordered by the first day of the week, saved, and decisive on the server
  let { ctx, p } = await page('2026-11-29T12:00:00');
  await saveSettings(p);await p.goto(srv.url + '/settings/day');
  const days = p.locator('[aria-labelledby=s-work-days] button');
  await days.first().waitFor();
  equal(await days.evaluateAll(es => es.map(e => e.textContent)), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], 'work days follow the Monday start');
  equal(await days.evaluateAll(es => es.map(e => e.getAttribute('aria-pressed'))), ['true', 'true', 'true', 'true', 'true', 'false', 'false'], 'default Monday to Friday');
  ok(await p.locator('#s-notif-weekends').count() === 0, 'the weekends switch is gone');
  await days.nth(0).click();   // Monday off
  await days.nth(6).click();   // Sunday on
  await until('work days saved', async () => JSON.stringify((await api.get('settings')).value.workDays) === JSON.stringify([0, 2, 3, 4, 5]));
  equal((await api.get('settings')).value.workDays, [0, 2, 3, 4, 5], 'work days persist (0 = Sunday)');
  await saveSettings(p);await p.reload();
  await days.first().waitFor();
  equal(await days.evaluateAll(es => es.map(e => e.getAttribute('aria-pressed'))), ['false', 'true', 'true', 'true', 'true', 'false', 'true'], 'work days survive a reload');
  // The week now starts on Sunday: the toggles reorder back in Planner settings.
  await p.goto(srv.url + '/personalize#s-week-start');
  await p.locator('[aria-labelledby=s-week-start]').getByRole('button', { name: 'Sunday', exact: true }).click();
  await until('week start saved', async () => (await api.get('settings')).value.weekStart === 0);
  await p.goto(srv.url + '/settings/day');
  await days.first().waitFor();
  equal(await days.evaluateAll(es => es.map(e => e.textContent)), ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], 'toggles reorder with the first day');
  await p.goto(srv.url + '/personalize#s-week-start');
  await p.locator('[aria-labelledby=s-week-start]').getByRole('button', { name: 'Monday', exact: true }).click();
  await until('week start back', async () => (await api.get('settings')).value.weekStart === 1);
  await ctx.close();

  // the server's decision, with the persisted settings: a morning reminder on a non-work day is skipped
  {
    const saved = (await api.get('settings')).value;       // workDays Sun, Tue-Fri
    const db = openDb(':memory:');
    const user = db.users.create({ email: 'a@example.org', name: 'A', password: 'x' });
    const sub = fakeSubscription(); sub.timeZone = 'Europe/Istanbul';
    db.push.put(user.id, sub.json());
    db.docs.put(user.id, 'settings', { ...saved, notify: { morning: true } }, 0);
    const sent = [];
    const svc = pushService(db, { send: async (e, init) => { sent.push(JSON.parse(sub.open(init.body))); return new Response(null, { status: 201 }); }, timers: false });
    await svc.tick(new Date('2026-11-23T05:30:00Z'));   // Monday: not a work day
    equal(sent.length, 0, 'no morning reminder on a day that is not a work day');
    await svc.tick(new Date('2026-11-24T05:30:00Z'));   // Tuesday: a work day
    equal(sent.map(x => x.type), ['morning'], 'the morning reminder goes out on a work day');
    await svc.tick(new Date('2026-11-29T05:30:00Z'));   // Sunday: chosen as a work day
    equal(sent.length, 2, 'a chosen Sunday gets it');
  }

  // ---- Time format: 24-hour by default, 12-hour on request; stored values stay HH:MM
  const formatSettings = (await api.get('settings')).value;
  await api.put('settings', {
    ...formatSettings,
    metrics: [...formatSettings.metrics, { id: 'format-habit', name: 'Format habit', kind: 'check', trackAsHabit: true, remindAt: '09:00' }],
    countdowns: [{ id: 'format-countdown', name: 'Format countdown', date: '2026-12-02', time: 547 }],
  });
  await api.put('inbox', { lists: [], items: [{ id: 'format-task', text: 'Format task', done: false, due: '2026-11-29', dueTime: '09:07' }] });
  const checkPickers = async (twelveHour) => {
    const expectTime = async (picker, name, selected) => {
      await picker.waitFor();
      const hours = await picker.locator('option[value$=":00"]').allTextContents();
      equal(hours, Array.from({ length: 24 }, (_, h) => twelveHour
        ? `${h % 12 || 12}:00 ${h < 12 ? 'AM' : 'PM'}`
        : `${String(h).padStart(2, '0')}:00`), `${name}: all hours follow Settings`);
      equal(await picker.inputValue(), selected, `${name}: the stored time is selected`);
    };
    await p.goto(srv.url + '/tasks');
    await p.locator('.tk-row', { hasText: 'Format task' }).locator('.tk-open').click();
    await p.locator('.tk-advanced summary').click();
    await expectTime(p.locator('.tk-detail').getByLabel('Time', { exact: true }), 'Task', '09:07');
    await p.goto(srv.url + '/habits');
    await p.locator('#habit-format-habit .hv-disclosure').click();
    await p.locator('#detail-format-habit .hv-edit > summary').click();
    await expectTime(p.getByLabel('Format habit / Reminder', { exact: true }), 'Habit', '09:00');
    await p.goto(srv.url + '/countdown');
    await p.locator('.cd-card', { hasText: 'Format countdown' }).getByRole('button', { name: 'Change' }).click();
    await expectTime(p.getByLabel('Time (optional)'), 'Countdown', '09:07');
  };
  ({ ctx, p } = await page('2026-11-29T12:00:00'));
  await checkPickers(false);
  await saveSettings(p);await p.goto(srv.url + '/day/2026-11-29');
  await p.locator('.block').first().waitFor();
  let text = await p.locator('main, .canvas').first().innerText();
  ok(/09:00/.test(text) && !/9:00 AM/.test(text), '24-hour: the day shows 09:00');
  await saveSettings(p);await p.goto(srv.url + '/settings/focus');
  // The reminder times show once this device allows notifications; headless Chrome has no push service, so stub one.
  await ctx.grantPermissions(['notifications'], { origin: srv.url });
  const device = fakeSubscription();
  await p.addInitScript(({ endpoint, keys }) => {
    const make = () => ({ endpoint, toJSON: () => ({ endpoint, keys, expirationTime: null }), unsubscribe: async () => true });
    PushManager.prototype.getSubscription = async () => localStorage.getItem('stub-sub') ? make() : null;
    PushManager.prototype.subscribe = async () => { localStorage.setItem('stub-sub', '1'); return make(); };
  }, { endpoint: device.endpoint, keys: device.keys });
  await p.reload();
  await p.locator('input[aria-labelledby=s-push]:enabled').click();
  await p.locator('input[aria-labelledby=s-notif-morning]').check();
  const morning = p.locator('#s-notif-morning').locator('xpath=ancestor::section[1]').locator('select');
  await morning.first().waitFor({ state: 'attached' });
  equal(await morning.first().locator('option[value="09:00"]').textContent(), '09:00', '24-hour: a time select option reads 09:00');
  await saveSettings(p);await p.goto(srv.url+'/personalize#s-time-format');
  await p.locator('[aria-labelledby=s-time-format]').getByRole('button', { name: '12-hour', exact: true }).click();
  await until('time format saved', async () => (await api.get('settings')).value.timeFormat === '12h');
  await checkPickers(true);
  await saveSettings(p);await p.goto(srv.url+'/settings/focus');
  equal(await morning.first().locator('option[value="09:00"]').textContent(), '9:00 AM', '12-hour: a time select option reads 9:00 AM');
  equal(await morning.first().inputValue(), '08:30', 'the select still holds HH:MM');
  await saveSettings(p);await p.goto(srv.url+'/personalize#s-hours');
  equal(await p.locator('#s-start option[value="9"]').textContent(), '9:00 AM', '12-hour: the workday hours follow too');
  await saveSettings(p);await p.goto(srv.url + '/day/2026-11-29');
  await p.locator('.block').first().waitFor();
  text = await p.locator('main, .canvas').first().innerText();
  ok(/9:00 AM/.test(text) && !/\b09:00\b/.test(text), '12-hour: the day shows 9:00 AM');
  equal((await api.get('day:2026-11-29')).value.columns[0].blocks[0].start, 540, 'the stored block time is untouched');
  await ctx.close();

  // ---- Weekly review day: Sunday by default (Monday start), the prompt shows there and moves with the setting
  ({ ctx, p } = await page('2026-11-29T12:00:00'));   // a Sunday
  for (const path of ['/', '/day/2026-11-29']) {
    await saveSettings(p);await p.goto(srv.url + path);
    await p.locator('h1, .day-screen').first().waitFor();
    await p.waitForTimeout(400);
    equal(await p.getByTestId('review-prompt').count(), 1, `the review prompt shows on the default review day (${path})`);
  }
  await saveSettings(p);await p.goto(srv.url + '/settings/day');
  const sel = p.locator('select[aria-labelledby=s-review-day]');
  equal(await sel.inputValue(), '0', 'the default review day is the day before the Monday start');
  equal(await sel.locator('option').allTextContents(), ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], 'review day options follow the first day');
  await sel.selectOption('3');
  await until('review day saved', async () => (await api.get('settings')).value.reviewDay === 3);
  equal((await api.get('settings')).value.reviewDay, 3, 'the review day persists');
  await saveSettings(p);await p.goto(srv.url + '/');
  await p.locator('h1').first().waitFor(); await p.waitForTimeout(400);
  equal(await p.getByTestId('review-prompt').count(), 0, 'no review prompt on Sunday once the review day is Wednesday');
  await ctx.close();
  ({ ctx, p } = await page('2026-12-02T12:00:00'));   // a Wednesday
  await saveSettings(p);await p.goto(srv.url + '/');
  await p.locator('h1').first().waitFor(); await p.waitForTimeout(400);
  equal(await p.getByTestId('review-prompt').count(), 1, 'the review prompt shows on Wednesday');
  await p.getByTestId('review-prompt').getByRole('link').click();
  await p.waitForURL(/\/review\/2026-W49$/);
  ok(true, 'the prompt leads to the week in review');
  await ctx.close();
  console.log(`settings-extra: ${checks} checks passed`);
} finally { await browser.close(); await srv.stop?.(); }
