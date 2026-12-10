import { createServer } from 'node:http';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const results = [];
const check = (name, ok, extra = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  ${extra}` : ''}`); };
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const TZ = 'Europe/Istanbul';

const fmtDay = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
const tmrwIso = fmtDay(Date.now() + 86_400_000);
const tmrw = tmrwIso.replace(/-/g, '');

const ics = [
  'BEGIN:VCALENDAR', 'VERSION:2.0',
  'BEGIN:VEVENT', 'UID:standup@test', 'SUMMARY:Team sync', `DTSTART;TZID=${TZ}:${tmrw}T100000`, `DTEND;TZID=${TZ}:${tmrw}T110000`, 'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');
const feed = createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/calendar' }); res.end(ics); }).listen(0, '127.0.0.1');
await new Promise((ok) => feed.once('listening', ok));
const feedUrl = `http://127.0.0.1:${feed.address().port}/work.ics`;

const srv = await startServer({ env: { CALENDAR_ALLOW_PRIVATE: 'on' } });
const api = await demoAccount(client(srv.url), { lang: 'en' });
const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-GB', timezoneId: TZ, reducedMotion: 'reduce' });
await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: srv.url }]);
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('page error:', e.message));
const doc = async (key) => (await api.get(key)).value;

try {
  // 1. Configure buffer = 15 min in Settings and attach calendar feed
  const settings = await doc('settings');
  await api.put('settings', { ...settings, calendars: [{ id: 'work', name: 'Work', url: feedUrl }], startHour: 8, endHour: 18 });
  await page.goto(srv.url + '/settings/day');
  const bufSelect = page.locator('select[aria-labelledby="s-appointment-buffer"]');
  await bufSelect.waitFor();
  await bufSelect.selectOption('15');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await wait(800);
  check('appointment buffer setting saves 15 min', (await doc('settings')).appointmentBuffer === 15);

  // 2. Tomorrow: appointment 10:00-11:00 with buffer 15, floor 10:30 (630) -> task slot suggestion starts at 11:15 (675)
  const tmrwDoc = await doc('day:' + tmrwIso);
  await api.put('day:' + tmrwIso, {
    ...(tmrwDoc ?? { tasks: [], notes: '', metrics: {}, columns: [] }),
    tasks: [{ id: 'buf-task', text: 'Draft notes', done: false, estimate: 45 }],
    columns: [{ id: 'plan', from: 630, blocks: [] }],
  });
  await page.goto(srv.url + '/day/' + tmrwIso);
  await page.locator('.cal-event', { hasText: 'Team sync' }).waitFor();
  check('buffer bands are drawn in time grid', (await page.locator('.cal-buffer').count()) >= 2);

  const grip = page.locator('.check-row .grip').first();
  await grip.focus();
  await page.keyboard.press('Enter');
  await page.locator('dialog[open] #be-start').waitFor();
  const suggestedStart = await page.locator('dialog[open] #be-start').inputValue();
  check('task slot suggestion starts at 11:15 (675) after buffered appointment', suggestedStart === '675', `got ${suggestedStart}`);
  await page.keyboard.press('Escape');
  await wait(300);

  // 3. Two touching deep blocks with different subjects -> insert 15 min break shifts the second by 15 min
  await api.put('day:' + tmrwIso, {
    ...(await doc('day:' + tmrwIso)),
    columns: [{
      id: 'plan',
      from: 480,
      blocks: [
        { id: 'd1', start: 540, end: 600, label: 'Deep A', subject: 'Math', note: '', kind: 'deep' },
        { id: 'd2', start: 600, end: 660, label: 'Deep B', subject: 'Writing', note: '', kind: 'deep' },
      ],
    }],
  });
  await page.reload();
  await page.locator('.block', { hasText: 'Deep A' }).click();
  const insertBtn = page.locator('dialog[open]').getByRole('button', { name: 'Insert 15 min break between' });
  await insertBtn.waitFor();
  await insertBtn.click();
  await wait(800);
  const afterBreak = (await doc('day:' + tmrwIso)).columns[0].blocks;
  const d1 = afterBreak.find((b) => b.id === 'd1');
  const d2 = afterBreak.find((b) => b.id === 'd2');
  check('insert 15 min break shifts second deep block to 10:15-11:15', d1?.start === 540 && d1?.end === 600 && d2?.start === 615 && d2?.end === 675, JSON.stringify({ d1, d2 }));
} finally {
  await browser.close();
  await srv.stop();
  feed.close();
}

const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) process.exit(1);
