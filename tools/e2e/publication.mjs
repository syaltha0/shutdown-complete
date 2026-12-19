import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';
const srv = await startServer();
let browser, count = 0;
const check = (name, ok) => { assert.ok(ok, name); count++; console.log('PASS ' + name); };
try {
  const api = await demoAccount(client(srv.url), { lang: 'en' });
  const d = iso(new Date());
  await api.put('day:' + d, {
    columns: [{ from: null, closedAt: null, blocks: [{ id: 'one', label: 'Export study', start: 540, end: 600, kind: 'deep', subject: 'Maths', note: '' }] }],
    tasks: [{ id: 'task', text: 'Dated task', due: d, done: false }],
    notes: 'Export notes',
    metrics: { deep: 2 },
    focus: {
      active: null,
      sessions: [
        { id: 'f1', blockId: 'one', label: 'Export study', kind: 'deep', subject: 'Maths', taskText: 'Dated task', start: '09:00', end: '09:45', minutes: 45 },
        { id: 'f2', blockId: 'one', label: 'Manual review', kind: 'deep', subject: 'Maths', start: '2026-12-11T10:00:00.000Z', end: '2026-12-11T10:00:00.000Z', minutes: 20, source: 'manual', reason: 'interrupted' },
      ],
    },
  });
  await api.put('week:2026-W46', { items: [{ id: 'goal', text: 'Weekly goal', done: false }], notes: '' });
  const make = async () => (await api.call('/api/account/calendar-feed', { timezone: 'Europe/Istanbul', tasks: true })).body.path;
  const path = await make();
  const due = iso(new Date(Date.now() + 86400_000));
  const settings = (await api.get('settings')).value;
  await api.put('settings', { ...settings, features: { ...settings?.features, bills: true, grades: true } });
  await api.put('bills', { currency: 'EUR', items: [{ id: 'rent', name: 'Rent fixture', amount: 40, cycle: 'monthly', anchor: due, kind: 'bill', paid: [] }] });
  await api.put('courses', { courses: [{ id: 'course', name: 'Algebra fixture', parts: [{ id: 'exam', name: 'Exam', weight: 100, date: due }] }] });
  const r = await fetch(srv.url + path), text = await r.text();
  check('public token feed contains active block and dated task', r.ok && text.includes('SUMMARY:Export study') && text.includes('SUMMARY:Dated task'));
  check('existing full feed omits bills and assessments after their features are enabled', !/Rent fixture|Algebra fixture/.test(text));
  const other = await demoAccount(client(srv.url), { lang: 'en', email: 'other@example.test' });
  check('another account has no subscription', (await other.call('/api/account/calendar-feed')).body === null);
  const replacement = await make();
  check('rotation invalidates old token', (await fetch(srv.url + path)).status === 404 && (await fetch(srv.url + replacement)).ok);
  check('unauthenticated management refused', (await client(srv.url).call('/api/account/calendar-feed')).status === 401);
  browser = await launch();
  const ctx = await browser.newContext({ acceptDownloads: true });
  await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: srv.url }]);
  const page = await ctx.newPage();
  await page.goto(srv.url + '/settings/data');
  for (const [name, expected] of [['Days (Markdown)', ['Export study', 'Export notes', 'Weekly goal']], ['Blocks (CSV)', ['Export study', 'Maths', '09:00']], ['Metrics (CSV)', [d, '2']]]) {
    await page.locator('section[aria-labelledby=s-download]').getByRole('button', { name: 'Download', exact: true }).click();
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name, exact: true }).click()]);
    const content = await readFile(await download.path(), 'utf8');
    check(name, expected.every((s) => content.includes(s)));
  }
  await page.locator('section[aria-labelledby=s-focus-csv] .set-toggle').click();
  await page.locator('#focus-csv-from').fill(d);
  await page.locator('#focus-csv-to').fill(d);
  const [focusDl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download focus CSV', exact: true }).click()]);
  const focusCsv = await readFile(await focusDl.path(), 'utf8');
  check('Focus sessions (CSV)', ['Export study', '09:00', 'timer', 'Manual review', 'manual', 'interrupted'].every((s) => focusCsv.includes(s)));
  await page.goto(srv.url + '/settings/account');
  await page.locator('section[aria-labelledby=publication-title] .set-toggle').click();
  check('existing full feed shows Full details in summary', (await page.locator('section[aria-labelledby=publication-title]').innerText()).includes('Full details'));
  const bills = page.getByLabel('Bills', { exact: true });
  const assessments = page.getByLabel('Assessments', { exact: true });
  check('both publication opt-ins start off', !(await bills.isChecked()) && !(await assessments.isChecked()));
  await bills.check();
  await assessments.check();
  await page.getByRole('button', { name: 'Renew address', exact: true }).click();
  const address = page.getByRole('textbox', { name: 'Calendar subscription', exact: true });
  await address.waitFor();
  const detailIcs = await (await fetch(await address.inputValue())).text();
  check('renewing with both opt-ins publishes bill and assessment details', detailIcs.includes('SUMMARY:Rent fixture') && detailIcs.includes('SUMMARY:Algebra fixture'));
  await page.reload();
  await page.locator('section[aria-labelledby=publication-title] .set-toggle').click();
  check('the feed remembers both opt-ins', await bills.isChecked() && await assessments.isChecked());
  await page.getByLabel('Details', { exact: true }).selectOption('busy');
  await page.getByRole('button', { name: 'Renew address', exact: true }).click();
  await address.waitFor();
  const busyUrl = await address.inputValue();
  check('account shows newly created address', busyUrl.includes('/ics/'));
  check('summary updates to Busy only', (await page.locator('section[aria-labelledby=publication-title]').innerText()).includes('Busy only'));
  const busyIcs = await (await fetch(busyUrl)).text();
  check('busy-only ICS hides labels and tasks and sets CLASS:PRIVATE', busyIcs.includes('SUMMARY:Busy') && busyIcs.includes('CLASS:PRIVATE') && busyIcs.includes('TRANSP:OPAQUE') && !busyIcs.includes('Export study') && !busyIcs.includes('Dated task') && !busyIcs.includes('CATEGORIES:') && !/Rent fixture|Algebra fixture/.test(busyIcs));
  await page.getByRole('button', { name: 'Disable subscription', exact: true }).click();
  await page.getByRole('button', { name: 'Create address', exact: true }).waitFor();
  check('disable revokes subscription', (await api.call('/api/account/calendar-feed')).body === null);
  console.log(`all ${count} checks passed`);
} finally { await browser?.close(); srv.stop(); }

