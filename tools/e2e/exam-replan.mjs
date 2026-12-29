// Study spread again for an exam: what was studied on the days before counts as done, sittings after an earlier date
// go, and the month remembers the exam at its new date. A plan pushed later leaves a calendar's appointment in place.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const now = new Date(2027, 0, 13, 9, 5), server = await startServer(), browser = await launch();
try {
  const api = await demoAccount(client(server.url), { lang: 'en', history: 0, today: now });
  const day = (...blocks) => ({ columns: [{ from: null, closedAt: null, blocks }], tasks: [], notes: '', metrics: {}, shutdown: { done: false, at: null, steps: {} } });
  const sitting = (id, label) => ({ id, start: 600, end: 660, label, note: 'Calculus', kind: 'deep', subject: 'Calculus', examId: 'x' });
  const exam = { id: 'x', name: 'Calculus', date: '2027-01-25', subject: 'Calculus', topics: ['Limits (part 1)', 'Series, sums', 'Integrals'], daily: 60, session: 60, days: [0, 1, 2, 3, 4, 5, 6], from: 540, to: 1260, review: 0 };
  await api.put('settings', { ...(await api.get('settings')).value, schedule: [], templates: [], calendars: [{ id: 'c', name: 'Uni', url: 'https://example.org/a.ics' }], exams: [exam], features: { ...(await api.get('settings')).value.features, exams: true } });
  await api.put('month:2027-01', { goals: [], notes: '', dates: [{ id: 'd', date: '2027-01-25', text: 'Calculus' }] });
  await api.put('day:2027-01-11', day(sitting('s1', 'Limits (part 1)')));
  await api.put('day:2027-01-12', day(sitting('s2', 'Series, sums')));
  await api.put('day:2027-01-22', day(sitting('s3', 'Integrals')));
  await api.put('day:2027-01-13', day({ id: 'a', start: 540, end: 600, label: 'Write', note: '', kind: 'deep' }, { id: 'b', start: 600, end: 660, label: 'Dentist', note: '', kind: 'shallow', source: { calendar: 'c', uid: 'u', date: '2027-01-13' } }, { id: 'c', start: 660, end: 720, label: 'Mail', note: '', kind: 'shallow' }));
  const c = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 900 } });
  await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const p = await c.newPage(); p.setDefaultTimeout(8000); await p.clock.setFixedTime(now);

  // a linked calendar's events take their time too: the 14th is full until the evening, the 15th to ten
  await p.route('**/api/calendar?*', (r) => r.fulfill({ json: { days: { '2027-01-14': [{ uid: 'f', cal: 'c', title: 'Fair', start: 540, end: 1200, allDay: false }], '2027-01-15': [{ uid: 'l', cal: 'c', title: 'Lab', start: 540, end: 600, allDay: false }, { uid: 'n', cal: 'c', title: 'Not going', start: 600, end: 720, allDay: false, declined: true }, { uid: 'h', cal: 'c', title: 'Holiday', start: 0, end: 1440, allDay: true }] }, errors: [] } }));
  await p.goto(server.url + '/month/2027-01');
  await p.locator('.exam-row').getByRole('button').first().click();
  const sheet = p.locator('dialog.exam-sheet[open]');
  await sheet.locator('#ex-date').fill('2027-01-18');
  await sheet.locator('.exam-list li').first().waitFor();
  const planned = await sheet.locator('.exam-list li span:last-child').allTextContents();
  assert(planned.length > 1 && planned.every((x) => x.startsWith('Integrals')), 'only what is left: ' + planned);
  const at = await sheet.locator('.exam-list li span:first-child').allTextContents();
  assert(!at.some((x) => x.includes('14 Jan')), 'no sitting on the full day: ' + at);
  assert(at.some((x) => x.includes('15 Jan') && x.includes('10:15–11:15')), 'after the lab, over a declined event and a holiday: ' + at);
  await sheet.locator('button[type=submit]').click(); await sheet.locator('.ok-line').waitFor(); await p.waitForTimeout(1500);
  assert.deepEqual((await api.get('day:2027-01-22')).value.columns[0].blocks, [], 'nothing to study after the exam');
  assert.equal((await api.get('day:2027-01-11')).value.columns[0].blocks.length, 1, 'what was studied stays');
  const dates = async () => (await api.get('month:2027-01')).value.dates.map((d) => `${d.date} ${d.text}`);
  assert.deepEqual(await dates(), ['2027-01-18 Calculus']);
  await sheet.locator('button[type=submit]').click();
  await p.locator('.exam-row').getByRole('button').last().click(); await p.waitForTimeout(1200);
  assert.deepEqual(await dates(), [], 'removed, it leaves the month too');
  await p.keyboard.press('Control+z'); await p.waitForTimeout(1200);
  assert.deepEqual(await dates(), ['2027-01-18 Calculus']);

  await p.goto(server.url + '/day/2027-01-13');
  await p.locator('.col.active [data-block-id=b]').waitFor();
  await p.keyboard.press('r');
  const revise = p.locator('dialog[open]');
  await revise.locator('#rv-at').selectOption('555');
  await revise.getByRole('group').getByRole('button').nth(1).click();
  await revise.locator('button[type=submit]').click(); await p.waitForTimeout(1200);
  const blocks = (await api.get('day:2027-01-13')).value.columns.at(-1).blocks.map((b) => [b.label, b.start]);
  assert.deepEqual(blocks.find(([l]) => l === 'Dentist'), ['Dentist', 600], 'the appointment keeps its hour');
  assert.deepEqual(blocks.filter(([l]) => l !== 'Dentist' && !/Integrals/.test(l)), [['Write', 660], ['Mail', 720]]);
  console.log('PASS exam replan');
} finally { await browser.close(); server.stop(); }
