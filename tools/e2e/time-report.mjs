import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { launch } from '../lib/browser.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';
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
  const checkTotal = async (rows, locale = 'en-US', unit = 'h') => {
    await total.waitFor();
    const minutes = rows.reduce((sum, row) => sum + row.minutes, 0);
    assert.equal(await total.getAttribute('data-minutes'), String(minutes));
    // shown like every duration in the planner: "18 h 10 m" / "18 sa 10 dk"
    const m = Math.round(minutes), h = Math.floor(m / 60), r = m % 60, [hu, mu] = unit === 'h' ? ['h', 'm'] : ['sa', 'dk'];
    assert.equal(await total.innerText(), !h ? `${r} ${mu}` : r ? `${h} ${hu} ${r} ${mu}` : `${h} ${hu}`);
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
  await period('Custom').click();
  await page.getByLabel('From', { exact: true }).fill(today);
  await page.getByLabel('To', { exact: true }).fill(date(-1));
  await page.getByRole('status').getByText('Choose a start and end date in order.').waitFor();
  await page.getByLabel('To', { exact: true }).fill(today);
  await checkTotal(expected(today, today));
  console.log('PASS last week, month presets, empty state and inclusive custom dates');

  const saved = (await api.get('settings')).value;
  await api.put('settings', { ...saved, lang: 'tr' });
  await page.reload();
  await page.getByRole('heading', { name: 'Zaman raporu', exact: true }).waitFor();
  await checkTotal(weekRows, 'tr-TR', 'sa');
  assert.ok(await page.getByRole('button', { name: 'CSV olarak indir' }).isVisible());
  assert.ok(await page.getByRole('heading', { name: 'Etikete göre' }).isVisible());
  console.log('PASS Turkish labels and number formatting');
} finally {
  try { await browser?.close(); } finally { server.stop(); }
}
