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
      ...settings, weekStart: 0, exceptions: [{ id: 'off', from: '2026-08-19', to: '2026-08-19', label: 'Day off', applies: 'all' }],
    });
    const cases = [
      [2000, 1300], [1920, 1080], [1536, 730], [1440, 900], [1366, 768], [1366, 657],
      [1280, 650], [1140, 1300], [1024, 700], [861, 600], [390, 844], [1366, 768, 'tr'],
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
          await page.locator('#month-dates .date-row').nth(7).waitFor({ state: 'attached' });
          await page.getByRole('button', { name: 'Select days' }).click();
        }
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: horizontal overflow`);
        const [fri, sat, sun] = await Promise.all(['14', '15', '16'].map(day =>
          page.locator(`.cal-day[href="/day/2026-08-${day}"]`).evaluate(el => getComputedStyle(el).backgroundColor)));
        assert.notEqual(sat, fri, `${label}: Saturday should stand out from Friday`);
        assert.equal(sun, sat, `${label}: both weekend days should share a shade`);
        if (width > 860) {
          const measure = () => page.locator('.month-layout').evaluate(layout => {
            const bounds = el => el.getBoundingClientRect();
            const weeks = [...layout.querySelectorAll('.cal-row:not(.head)')].map(row => bounds(row).height);
            const overflow = [...layout.querySelectorAll('.cal-day .rem')].filter(chip => {
              const cell = bounds(chip.closest('.cal-day'));
              const r = bounds(chip);
              return r.top < cell.top - 1 || r.bottom > cell.bottom + 1 || r.left < cell.left - 1 || r.right > cell.right + 1;
            }).map(chip => chip.textContent);
            return {
              weeks, overflow, lang: document.documentElement.lang, theme: document.documentElement.dataset.theme,
              notes: bounds(layout.querySelector('#m-notes')).height,
              foot: innerHeight - bounds(layout).bottom, page: document.documentElement.scrollHeight - innerHeight,
              ends: Math.abs(bounds(layout.querySelector('.month-cal')).bottom - bounds(layout.querySelector('.notes-card')).bottom),
            };
          });
          const m = await measure();
          assert.ok(m.lang.startsWith(lang) && m.theme === theme, label);
          assert.ok(m.notes >= 79, `${label}: notes height ${m.notes}`);
          assert.equal(m.weeks.length, 6, label);
          // the month reaches the foot of the window, and the calendar and the notes beside it end on one line
          assert.ok(m.foot <= 33, `${label}: ${m.foot}px left empty under the month`);
          if (width > 1180) assert.ok(m.ends <= 1, `${label}: calendar and notes end ${m.ends}px apart`);
          if (width > 1180 && height >= 1200) assert.ok(m.page <= 0, `${label}: page scrolls by ${m.page}px`);
          // a day with more to name than a cell holds makes its own week taller
          if (account !== 'crowded') assert.ok(Math.max(...m.weeks) - Math.min(...m.weeks) <= 1, `${label}: unequal weeks`);
          assert.deepEqual(m.overflow, [], `${label}: clipped calendar chips`);
          if (account === 'crowded') {
            assert.equal(await page.getByRole('button', { name: 'Select days' }).getAttribute('aria-pressed'), 'true', label);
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
