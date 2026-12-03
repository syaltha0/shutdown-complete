import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { launch } from '../lib/browser.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const shots = process.env.YEAR_SHOTS;
const before = process.argv.includes('--before');
const desktop = [[1920, 1080], [1920, 945], [1536, 730], [1440, 900], [1366, 768], [1366, 657], [1280, 650]];
const phone = [[390, 844]];
const shotCases = new Set(['1920x945-dark', '1536x730-light', '1366x657-light', '390x844-light', '390x844-dark']);
if (shots) await mkdir(shots, { recursive: true });
const server = await startServer();
let browser;

try {
  browser = await launch();
  const now = new Date();
  const date = iso(now);
  const year = date.slice(0, 4);
  for (const lang of before ? ['en'] : ['en', 'tr']) {
    const weekStart = lang === 'en' ? 1 : 0;
    const api = await demoAccount(client(server.url), { today: now, lang });
    const { value: settings } = await api.get('settings');
    await api.put('settings', { ...settings, weekStart });
    for (const theme of ['light', 'dark']) {
      for (const [width, height] of [...desktop, ...phone]) {
        const viewport = `${width}x${height}-${theme}`;
        if (before && !shotCases.has(viewport)) continue;
        const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
        try {
          await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
          await context.addInitScript(({ lang, theme }) => {
            localStorage.setItem('sc-lang', lang);
            localStorage.setItem('sc-theme', theme);
          }, { lang, theme });
          const page = await context.newPage();
          await page.goto(`${server.url}/year/${year}`);
          await page.locator('#year-change').waitFor();
          await page.waitForLoadState('networkidle');
          await page.evaluate(() => document.fonts.ready);
          if (shots && lang === 'en' && shotCases.has(viewport)) {
            await page.screenshot({ path: join(shots, `${before ? 'before' : 'after'}-${viewport}.png`), fullPage: width === 390 });
          }
          if (before) continue;
          const label = `${viewport} ${lang}`;
          const issues = await page.locator('.year-screen').evaluate((screen, { year, date, weekStart }) => {
            const errors = [];
            const check = (result, message) => { if (!result) errors.push(message); };
            const all = (selector, root = screen) => [...root.querySelectorAll(selector)];
            const rect = el => el.getBoundingClientRect();
            const root = document.documentElement;
            const format = options => new Intl.DateTimeFormat(root.lang, { ...options, timeZone: 'UTC' });
            const weekdays = Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(2024, 0, 7 + (weekStart + i) % 7)));
            const tree = document.createTreeWalker(screen, NodeFilter.SHOW_TEXT);
            while (tree.nextNode()) check(!/^\s*·/.test(tree.currentNode.textContent), 'leading middle dot');
            check(root.scrollWidth === innerWidth, 'document width');
            for (const el of all('h1,h2,dt,dd,label,p,.year-month-label,.year-top li,.year-legend span')) {
              if (!el.clientWidth) continue;
              check(el.scrollWidth <= el.clientWidth + 1, `clipped text: ${el.textContent}`);
            }
            const rows = all('.year-quarter');
            check(rows.length === 4, 'quarter count');
            rows.forEach((row, index) => {
              check([...row.children].map(el => el.tagName).join() === 'DIV,UL', 'quarter row anatomy');
              check(row.querySelector('h2 a')?.getAttribute('href') === `/quarter/${year}-Q${index + 1}`, 'quarter link');
              check(/\d.*\d/.test(row.querySelector('.year-quarter-head p')?.textContent ?? ''), 'quarter progress');
            });
            check(all('.year-quarter [aria-current="date"]').length === 1, 'current quarter');
            if (innerWidth === 390) {
              const months = all('.year-mobile-month');
              check(months.length === 12, 'phone month count');
              const expected = weekdays.map(day => format({ weekday: 'narrow' }).format(day)).join(',');
              for (const month of months) {
                check(all('.year-mini-weekday', month).map(el => el.textContent).join(',') === expected, 'phone weekday header');
              }
              window.scrollTo(0, root.scrollHeight);
              const nav = document.querySelector('.tabbar');
              const navGap = nav ? rect(nav).top - rect(screen.querySelector('.year-notes')).bottom : -1;
              check(navGap >= 0 && navGap <= 48, `review clearance above navigation: ${navGap}px`);
            } else {
              const view = screen.querySelector('.year-view');
              check(root.scrollHeight === innerHeight, 'vertical document scroll');
              check(Math.abs(rect(view).bottom - innerHeight + 32) <= 1, `bottom at ${rect(view).bottom}`);
              const weekdayLabels = all('.year-weekdays span').map(el => el.textContent).filter(Boolean);
              check(weekdayLabels.join(',') === [0, 2, 4].map(i => format({ weekday: 'short' }).format(weekdays[i])).join(','), 'desktop weekday labels');
              const months = all('.year-heat-month');
              check(months.length === 12, 'heatmap month count');
              for (const month of months) {
                const cells = all('.year-cell', month);
                const monthDate = new Date(month.dataset.month + '-01T12:00:00Z');
                const heading = month.querySelector('.year-month-label');
                check(heading.textContent === format({ month: 'short' }).format(monthDate), 'locale short month');
                check(Math.abs(rect(cells[0]).left - rect(heading).left) <= 1, 'stray leading week');
                const offset = (monthDate.getUTCDay() - weekStart + 7) % 7;
                const area = month.querySelector('.year-heat-days');
                const stride = rect(cells[0]).height + parseFloat(getComputedStyle(area).rowGap);
                for (const [index, cell] of cells.entries()) {
                  const day = cell.dataset.date;
                  const fullDate = format({ dateStyle: 'long' }).format(new Date(day + 'T12:00:00Z'));
                  check(Math.abs(rect(cell).width - rect(cell).height) <= 1 && rect(cell).width > 0, `square cell ${day}`);
                  check(cell.getAttribute('aria-label')?.startsWith(fullDate + ' · ') && cell.title === cell.getAttribute('aria-label'), `accessible date and amount ${day}`);
                  check(cell.getAttribute('href') === `/day/${day}`, `day link ${day}`);
                  check(Math.abs(rect(cell).top - rect(area).top - (offset + index) % 7 * stride) <= 1, `week-start alignment ${day}`);
                }
              }
              check(all('.year-cell[aria-current="date"]').map(el => el.dataset.date).join() === date, 'today marker');
              if (innerHeight >= 900 && [1440, 1920].includes(innerWidth)) {
                for (const panel of all('.year-view > .panel, .year-quarters')) {
                  const content = all('h2, dd, p, li, textarea, .year-legend', panel);
                  const blank = rect(panel).bottom - Math.max(...content.map(el => rect(el).bottom));
                  check(blank <= 160, `blank panel space ${Math.round(blank)}px`);
                }
              }
            }
            return [...new Set(errors)];
          }, { year, date, weekStart });
          assert.deepEqual(issues, [], label);
          if (width > 860) {
            const first = page.locator('.year-cell').first();
            await first.focus();
            await page.keyboard.press('Tab');
            const focused = page.locator('.year-cell').nth(1);
            assert.equal(await focused.evaluate(el => el === document.activeElement && getComputedStyle(el).outlineStyle === 'solid'), true, `${label}: calendar keyboard focus`);
          }
          console.log(`ok ${label}`);
        } finally {
          await context.close();
        }
      }
    }
  }
} finally {
  await browser?.close();
  await server.stop();
}
