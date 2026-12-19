import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const shots = process.env.SHOTS_DIR;
if (shots) await mkdir(shots, { recursive: true });
const server = await startServer();
try {
  const browser = await launch({ args: ['--force-color-profile=srgb'] });
  try {
    const today = new Date('2026-08-19T12:00:00');
    const path = '/month/2026-08';
    const accounts = {
      en: await demoAccount(client(server.url), { today, lang: 'en' }),
      tr: await demoAccount(client(server.url), { today, lang: 'tr' }),
      crowded: await demoAccount(client(server.url), { today, lang: 'en', email: 'crowded@example.test' }),
    };
    await accounts.crowded.put('month:2026-08', {
      goals: Array.from({ length: 10 }, (_, i) => ({
        id: `goal-${i}`, text: i === 1 ? 'A longer monthly goal with enough text to wrap onto several lines at narrower desktop widths' : `Goal ${i + 1}`, done: false,
      })),
      dates: Array.from({ length: 8 }, (_, i) => ({
        id: `date-${i}`, date: i < 4 ? '2026-08-19' : `2026-08-2${i}`, text: `A date to remember with a long label ${i + 1}`,
      })),
      notes: '',
    });
    const settings = (await accounts.crowded.get('settings')).value;
    await accounts.crowded.put('settings', {
      ...settings, exceptions: [{ id: 'off', from: '2026-08-19', to: '2026-08-19', label: 'Day off', applies: 'all' }],
    });
    const cases = [
      [1920, 1080], [1536, 730], [1440, 900], [1366, 768], [1366, 657],
      [1280, 650], [1024, 700], [861, 600], [390, 844], [1366, 768, 'tr'],
      [861, 600, 'en', 'light', 'crowded'], [1024, 700, 'en', 'light', 'crowded'],
    ];
    if (shots) cases.push([1536, 730, 'en', 'dark'], [1366, 768, 'en', 'dark']);

    for (const [width, height, lang = 'en', theme = 'light', account = lang] of cases) {
      const label = `${width}x${height} ${lang} ${theme} ${account}`;
      const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
      try {
        await context.addCookies([{ name: 'sc_session', value: accounts[account].cookie.split('=')[1], url: server.url }]);
        await context.addInitScript(({ lang, theme }) => {
          localStorage.setItem('sc-lang', lang);
          localStorage.setItem('sc-theme', theme);
        }, { lang, theme });
        const page = await context.newPage();
        await page.goto(server.url + path);
        await page.locator('.month-layout .check-row input[type=checkbox]').first().waitFor();
        await page.evaluate(() => document.fonts.ready);
        if (account === 'crowded') {
          // the open/closed dates list is a saved view preference now: open it only if an earlier case left it closed
          if (await page.locator('.month-dates-toggle').getAttribute('aria-expanded') !== 'true') await page.locator('.month-dates-toggle').click();
          await page.locator('#month-dates .date-row').nth(7).waitFor({ state: 'attached' });
          await page.getByRole('button', { name: 'Select days' }).click();
        }
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: horizontal overflow`);
        if (width > 860) {
          const measure = () => page.locator('.month-layout').evaluate(layout => {
            const bounds = el => el.getBoundingClientRect();
            const lists = [...layout.querySelectorAll('.month-list-scroll')].map(list => {
              const { top, bottom } = bounds(list);
              const rows = [...list.querySelectorAll('.checklist > .check-row, .date-list > .date-row')];
              const whole = rows.filter(row => bounds(row).top >= top - 1 && bounds(row).bottom <= bottom + 1);
              const split = rows.filter(row => {
                const r = bounds(row);
                return r.bottom > top + 1 && r.top < bottom - 1 && (r.top < top - 1 || r.bottom > bottom + 1);
              });
              const header = bounds(list.closest('.panel').querySelector('header'));
              return {
                split: split.length,
                visibleSplit: split.filter(row => getComputedStyle(row).opacity !== '0').length,
                visible: whole.filter(row => !row.classList.contains('adder')).length,
                whole: whole.length,
                scrollable: list.scrollHeight > list.clientHeight,
                headerTop: header.top,
                headerFixed: header.top >= 0 && header.bottom <= top,
              };
            });
            const weeks = [...layout.querySelectorAll('.cal-row:not(.head)')].map(row => bounds(row).height);
            const overflow = [...layout.querySelectorAll('.cal-day .rem')].filter(chip => {
              const cell = bounds(chip.closest('.cal-day'));
              const r = bounds(chip);
              return r.top < cell.top - 1 || r.bottom > cell.bottom + 1 || r.left < cell.left - 1 || r.right > cell.right + 1;
            }).map(chip => chip.textContent);
            return {
              lists, weeks, overflow, lang: document.documentElement.lang, theme: document.documentElement.dataset.theme,
              vertical: document.documentElement.scrollHeight - innerHeight,
              bottom: bounds(layout).bottom - (innerHeight - 32),
              calendarBottom: bounds(layout.querySelector('.month-cal')).bottom - (innerHeight - 32),
              notes: bounds(layout.querySelector('#m-notes')).height,
            };
          });
          const m = await measure();
          assert.ok(m.lang.startsWith(lang) && m.theme === theme, label);
          assert.equal(m.vertical, 0, `${label}: document overflow`);
          assert.ok(Math.abs(m.bottom) <= 1 && Math.abs(m.calendarBottom) <= 1, `${label}: bottom offsets ${m.bottom}, ${m.calendarBottom}`);
          assert.ok(m.notes >= 79, `${label}: notes height ${m.notes}`);
          assert.equal(m.weeks.length, 6, label);
          assert.ok(Math.max(...m.weeks) - Math.min(...m.weeks) <= 1, `${label}: unequal weeks`);
          assert.deepEqual(m.overflow, [], `${label}: clipped calendar chips`);
          assert.ok(m.lists.every(list => list.split === 0 && list.headerFixed), `${label}: ${JSON.stringify(m.lists)}`);
          if (width === 1536) assert.ok(m.lists[0].visible >= 2, `${label}: ${m.lists[0].visible} whole goals`); // goal rows grew with progress and links (72px); never a half-cut row is checked above
          if (account === 'crowded') {
            assert.equal(await page.getByRole('button', { name: 'Select days' }).getAttribute('aria-pressed'), 'true', label);
            assert.ok(m.lists.every(list => list.scrollable && list.visible > 0), `${label}: ${JSON.stringify(m.lists)}`);
            await page.locator('.month-list-scroll').evaluateAll(lists => {
              for (const list of lists) list.scrollTop = list.scrollHeight;
            });
            await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
            const scrolled = await measure();
            assert.deepEqual(scrolled.lists.map(list => list.headerTop), m.lists.map(list => list.headerTop), label);
            assert.ok(scrolled.lists.every(list => list.visibleSplit === 0 && list.whole > 0), `${label}: ${JSON.stringify(scrolled.lists)}`);
          }
        }
        if (shots && account === 'en' && (width === 1536 || width === 1366 && height === 768)) {
          await page.screenshot({ path: join(shots, `month-${width}x${height}-${theme}.png`) });
        }
        console.log(`ok month ${label}`);
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
} finally {
  await server.stop();
}
