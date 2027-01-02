import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { launch } from '../lib/browser.mjs';
import { demoAccount, iso, weekOf } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

process.env.TZ = 'Europe/Istanbul';
const now = new Date('2026-12-17T12:00:00+03:00');
const date = (offset) => {
  const value = new Date(now);
  value.setDate(value.getDate() + offset);
  return iso(value);
};
const today = date(0);
const weekFrom = date(-5); // Saturday, using the account's week-start setting
const weekTo = date(1);
const shotDir = resolve(import.meta.dirname, '../../reports/shots/time-report');
const server = await startServer();
let browser;
try {
  browser = await launch();
  const api = await demoAccount(client(server.url), { today: now, history: 7 });
  const settings = (await api.get('settings')).value;
  await api.put('settings', { ...settings, features: { ...settings.features, timeReport: true }, weekStart: 6 });
  const docs = new Map();
  for (let offset = -7; offset <= 0; offset++) {
    const day = date(offset);
    const key = `day:${day}`;
    const value = (await api.get(key)).value;
    const first = value.columns[0];
    if (first.blocks.length) {
      const blocks = first.blocks.map((block, i) => ({
        ...block,
        end: i === 0 ? block.end + 10 : block.end,
        subject: i === 0 ? 'Editorial' : i === 1 ? 'Research' : block.kind === 'deep' ? 'Pilot study' : undefined,
      }));
      value.columns = [{ ...first, closedAt: 540 }, { from: 540, closedAt: null, blocks }];
      if (value.focus?.sessions.length) value.focus.sessions[0].blockId = blocks[1].id;
      await api.put(key, value);
    }
    docs.set(day, (await api.get(key)).value);
  }

  const expected = (from, to) => [...docs].filter(([day]) => day >= from && day <= to).flatMap(([day, value]) =>
    value.columns.at(-1).blocks.flatMap((block) => {
      const end = day === today ? Math.min(720, block.end) : block.end;
      return end > block.start ? [{ ...block, day, end, minutes: end - block.start }] : [];
    }));
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 }, timezoneId: process.env.TZ, reducedMotion: 'reduce', acceptDownloads: true,
  });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const page = await context.newPage();
  await page.clock.setFixedTime(now);
  await page.goto(`${server.url}/time`);
  await page.getByRole('heading', { name: 'Time report', exact: true }).waitFor();

  const total = page.locator('.tr-total');
  const sum = rows => rows.reduce((minutes, row) => minutes + row.minutes, 0);
  const formatted = (minutes, unit = 'h') => {
    // shown like every duration in the planner: "18 h 10 m" / "18 sa 10 dk"
    const m = Math.round(minutes), h = Math.floor(m / 60), r = m % 60, [hu, mu] = unit === 'h' ? ['h', 'm'] : ['sa', 'dk'];
    return !h ? `${r} ${mu}` : r ? `${h} ${hu} ${r} ${mu}` : `${h} ${hu}`;
  };
  const checkTotal = async (rows, unit = 'h') => {
    await total.waitFor();
    const minutes = sum(rows);
    assert.equal(await total.getAttribute('data-minutes'), String(minutes));
    assert.equal(await total.innerText(), formatted(minutes, unit));
  };
  const weekRows = expected(weekFrom, weekTo);
  await checkTotal(weekRows);
  console.log('PASS this week uses the configured start and sums the clipped final revisions');

  const period = (name) => page.getByRole('button', { name, exact: true });
  const shots = async (state, chart = true) => {
    mkdirSync(shotDir, { recursive: true });
    try {
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
        for (const theme of ['light', 'dark']) {
          await page.evaluate((name) => {
            document.documentElement.dataset.theme = name;
            window.dispatchEvent(new Event('themechange'));
          }, theme);
          if (chart) await page.locator('.time-report .chart svg').waitFor();
          await page.screenshot({ path: resolve(shotDir, `${state}-${theme}-${width}.png`), fullPage: true });
        }
      }
    } finally {
      await page.setViewportSize({ width: 1440, height: 1000 });
    }
  };
  await shots('week');

  // The report once shrank to its content in the middle of the window. Some browsers hide that while the label table
  // is on the page (its percentage columns ask for all the width), so the empty period below is measured as well.
  const fillsWindow = async () => {
    for (const width of [900, 1280, 1440, 2000]) {
      await page.setViewportSize({ width, height: 1000 });
      const [own, room] = await page.locator('.time-report').evaluate((el) => {
        const canvas = el.parentElement, style = getComputedStyle(canvas);
        return [el.getBoundingClientRect().width, canvas.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)];
      });
      const wanted = width >= 1400 ? room : Math.min(room, 1100);
      assert.ok(Math.abs(own - wanted) < 1, `the report is ${own}px wide at ${width}px, not ${wanted}px`);
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
  };
  await fillsWindow();

  const [download] = await Promise.all([page.waitForEvent('download'), period('Export CSV').click()]);
  assert.equal(download.suggestedFilename(), `time-report-${weekFrom}-${weekTo}.csv`);
  const file = readFileSync(await download.path(), 'utf8');
  const [header, ...lines] = file.trimEnd().split('\r\n');
  assert.equal(header, '\uFEFFDate,Start,End,Minutes,Hours,Kind,Project,Label,Focus minutes');
  assert.equal(lines.length, weekRows.length);
  assert.ok(lines.some((line) => line.endsWith(',Research,Manuscript,25')));
  assert.ok(lines.some((line) => line.startsWith(`${today},11:30,12:00,30,0.50,`)));
  console.log('PASS CSV contains one row per block, clipped end times, decimal hours and linked focus minutes');

  await period('Last week').click();
  await checkTotal(expected(date(-12), date(-6)));
  await period('This month').click();
  await checkTotal(expected('2026-12-01', '2026-12-31'));
  await shots('month');

  const research = page.getByRole('button', { name: /^Research / });
  await research.click();
  assert.equal(await research.getAttribute('aria-pressed'), 'true');
  const projects = await page.locator('#tr-label-table tbody td:nth-child(2)').allTextContents();
  assert.ok(projects.length && projects.every((name) => name === 'Research'));
  assert.ok(await page.getByRole('button', { name: 'Clear filter: Research' }).isVisible());
  await shots('filtered');
  await page.setViewportSize({ width: 360, height: 800 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.ok(await page.getByRole('combobox', { name: 'Period' }).isVisible());
  await page.setViewportSize({ width: 1440, height: 1000 });
  await period('Clear filter: Research').click();
  assert.equal(await research.getAttribute('aria-pressed'), 'false');
  console.log('PASS project filter, clear action and layout at 360px');

  await period('Last month').click();
  const empty = page.getByText('No blocks in this period yet.');
  await empty.waitFor();
  assert.equal(await page.getByRole('link', { name: 'Today', exact: true }).last().getAttribute('href'), `/day/${today}`);
  await shots('empty', false);
  await fillsWindow();
  console.log('PASS the report fills its window, with blocks and without');
  await period('Custom').click();
  await page.getByLabel('From', { exact: true }).fill(today);
  await page.getByLabel('To', { exact: true }).fill(date(-1));
  await page.getByRole('status').getByText('Choose a start and end date in order.').waitFor();
  await page.getByLabel('To', { exact: true }).fill(today);
  await checkTotal(expected(today, today));
  console.log('PASS last week, month presets, empty state and inclusive custom dates');

  const reviewPath = `/review/${weekOf(today)}`;
  const summary = page.getByRole('region', { name: 'Where the time went' });
  await page.goto(server.url + '/review/2025-W01');
  await page.locator('.wr-stats').waitFor();
  assert.equal(await summary.count(), 0);
  await page.goto(server.url + reviewPath);
  await summary.waitFor();
  const reviewFrom = date(-3), reviewTo = date(3);
  const reviewRows = expected(reviewFrom, reviewTo);
  const reviewDocs = [...docs].filter(([day]) => day >= reviewFrom && day <= today).map(([, value]) => value);
  const planned = [...docs].filter(([, value]) => reviewDocs.includes(value))
    .flatMap(([day, value]) => (value.columns[0]?.blocks ?? []).map(block => Math.max(0, (day === today ? Math.min(720, block.end) : block.end) - block.start))).reduce((n, minutes) => n + minutes, 0);
  const focus = reviewDocs.flatMap(value => value.focus?.sessions ?? []).reduce((n, session) => n + session.minutes, 0);
  const actual = sum(reviewRows);
  assert.deepEqual(await summary.locator('dl dd').allTextContents(), [
    formatted(actual), formatted(focus), `${formatted(planned)} planned · ${formatted(actual)} actual`,
  ]);
  const projectsByTime = Map.groupBy(reviewRows.filter(row => row.subject), row => row.subject);
  const topProjects = [...projectsByTime].sort(([, a], [, b]) => sum(b) - sum(a)).slice(0, 3);
  assert.deepEqual(await summary.locator('li span').allTextContents(), topProjects.map(([name]) => name));
  assert.deepEqual(await summary.locator('li b').allTextContents(), topProjects.map(([, rows]) => formatted(sum(rows))));
  const reportLink = summary.getByRole('link', { name: 'Full report' });
  const reportPath = `/time?from=${reviewFrom}&to=${reviewTo}`;
  assert.equal(await reportLink.getAttribute('href'), reportPath);
  await shots('review', false);
  await page.setViewportSize({ width: 360, height: 800 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await reportLink.click();
  await page.waitForURL(server.url + reportPath);
  await page.getByLabel('From', { exact: true }).waitFor();
  assert.equal(await period('Custom').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.getByLabel('From', { exact: true }).inputValue(), reviewFrom);
  assert.equal(await page.getByLabel('To', { exact: true }).inputValue(), reviewTo);
  await checkTotal(reviewRows);
  console.log('PASS week review summary and link match the reviewed Monday–Sunday custom range');

  for (const query of ['from=2026-02-30&to=2026-03-01', 'from=2026-12-17&to=2026-12-16', 'from=2025-01-01&to=2026-12-17']) {
    await page.goto(`${server.url}/time?${query}`);
    assert.equal(await period('This week').getAttribute('aria-pressed'), 'true');
  }
  console.log('PASS invalid, reversed, and oversized query ranges fall back to the default');

  const saved = (await api.get('settings')).value;
  await api.put('settings', { ...saved, features: { ...saved.features, timeReport: false } });
  await page.goto(server.url + reviewPath);
  await page.locator('.wr-stats').waitFor();
  assert.equal(await summary.count(), 0);
  await api.put('settings', { ...saved, lang: 'tr' });
  await page.goto(server.url + '/time');
  await page.getByRole('heading', { name: 'Zaman raporu', exact: true }).waitFor();
  await checkTotal(weekRows, 'sa');
  assert.ok(await page.getByRole('button', { name: 'CSV olarak indir' }).isVisible());
  assert.ok(await page.getByRole('heading', { name: 'Etikete göre' }).isVisible());
  console.log('PASS Turkish labels and number formatting');
} finally {
  try { await browser?.close(); } finally { server.stop(); }
}
