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
    for (const [index, subject] of ['Reading', 'Notes', 'Research', 'Editing', 'Practice', 'Outline'].entries()) {
      const key = `day:${year}-01-0${index + 1}`;
      const { value } = await api.get(key);
      const start = `${key.slice(4)}T09:00:00Z`;
      await api.put(key, { ...value, focus: { active: null, sessions: [{
        id: subject, label: subject, subject, kind: null, blockId: null, start,
        end: `${key.slice(4)}T09:${20 + index}:00Z`, minutes: 20 + index,
      }] } });
    }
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
          const issues = await page.locator('.year-screen').evaluate((screen, { year, date, weekStart, lang }) => {
            const errors = [];
            const check = (result, message) => { if (!result) errors.push(message); };
            const all = (selector, root = screen) => [...root.querySelectorAll(selector)];
            const rect = el => el.getBoundingClientRect();
            const root = document.documentElement;
            const format = options => new Intl.DateTimeFormat(root.lang, { ...options, timeZone: 'UTC' });
            const weekdays = Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(2024, 0, 7 + (weekStart + i) % 7)));
            const monthLabels = (lang === 'en' ? 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec' :
              'Oca Şub Mar Nis May Haz Tem Ağu Eyl Eki Kas Ara').split(' ');
            const tree = document.createTreeWalker(screen, NodeFilter.SHOW_TEXT);
            const neutralText = el => {
              const rgb = getComputedStyle(el).color.match(/^rgba?\((\d+), (\d+), (\d+)/)?.slice(1).map(Number);
              check(rgb && Math.max(...rgb) - Math.min(...rgb) <= 2, `text colour ${el.className}: ${getComputedStyle(el).color}`);
            };
            while (tree.nextNode()) {
              check(!/^\s*·/.test(tree.currentNode.textContent), 'leading middle dot');
              if (tree.currentNode.textContent.trim()) neutralText(tree.currentNode.parentElement);
            }
            all('textarea').forEach(neutralText);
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
              const status = row.querySelector('.year-quarter-head p');
              const marks = all('.year-goal-mark', row);
              if (marks.length) {
                check(/\d.*\d/.test(status?.textContent ?? ''), 'quarter progress');
                for (const mark of marks) check(rect(mark).width >= 18 && rect(mark).height >= 18 &&
                  mark.classList.contains('check'), 'standard goal marker');
              } else {
                const plan = status?.querySelector('a');
                check(status?.firstChild?.textContent.trim() === (lang === 'en' ? 'No goals' : 'Hedef yok'), 'quiet empty quarter');
                check(plan?.textContent === (lang === 'en' ? 'Plan' : 'Planla') &&
                  plan.getAttribute('href') === `/quarter/${year}-Q${index + 1}`, 'empty quarter planning link');
              }
              check(rect(row).height <= [...row.children].reduce((sum, child) =>
                sum + rect(child).height + parseFloat(getComputedStyle(child).marginTop), 0) + 24, 'stretched quarter row');
            });
            for (const row of all('.year-stats > div')) {
              check(rect(row).height <= rect(row.lastElementChild).bottom - rect(row.firstElementChild).top + 24, 'stretched KPI row');
            }
            check(all('.year-top li').length === 5, 'top five subjects');
            const bars = all('.year-bar');
            check(bars.length === 12, 'monthly bar count');
            const peak = Math.max(1, ...bars.map(bar => Number(bar.dataset.minutes)));
            bars.forEach((bar, index) => {
              const month = `${year}-${String(index + 1).padStart(2, '0')}`;
              const cells = all(`.year-heat-month[data-month="${month}"] .year-cell`);
              const minutes = cells.reduce((sum, cell) => sum + Number(cell.dataset.minutes), 0);
              const monthName = format({ month: 'long', year: 'numeric' }).format(new Date(month + '-01T12:00:00Z'));
              const hours = Math.floor(minutes / 60), remainder = minutes % 60;
              const amount = [
                hours ? `${hours} ${lang === 'en' ? 'h' : 'sa'}` : '',
                remainder || !hours ? `${remainder} ${lang === 'en' ? 'm' : 'dk'}` : '',
              ].filter(Boolean).join(' ');
              check(Number(bar.dataset.minutes) === minutes && bar.title === `${monthName} · ${amount}` &&
                bar.title === bar.getAttribute('aria-label'), 'monthly focus amount and accessible label');
              check(bar.textContent === monthLabels[index], 'chart month abbreviation');
              const fill = bar.querySelector('i');
              check(getComputedStyle(fill).backgroundColor === 'rgb(29, 95, 191)', 'bar colour');
              check(Math.abs(rect(fill).height - (rect(fill.parentElement).height - 1) * minutes / peak) <= 1, 'proportional bar');
            });
            const notes = screen.querySelector('.year-notes');
            const fields = all('.year-notes .field');
            check(fields.length === 2, 'both review fields');
            for (const field of fields) {
              const textarea = field.querySelector('textarea');
              check(rect(textarea).height >= 72, 'review textarea minimum height');
              check(rect(field).bottom <= rect(notes).bottom, 'review fields fit');
            }
            check(Math.abs(rect(fields[0]).height - rect(fields[1]).height) <= 1, 'review fields share available height');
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
              const summary = screen.querySelector('.year-summary');
              check(summary.scrollHeight <= summary.clientHeight + 1, 'summary fits with five subjects');
              const weekdayLabels = all('.year-weekdays span').map(el => el.textContent).filter(Boolean);
              check(weekdayLabels.join(',') === [0, 2, 4].map(i => format({ weekday: 'short' }).format(weekdays[i])).join(','), 'desktop weekday labels');
              const months = all('.year-heat-month');
              check(months.length === 12, 'heatmap month count');
              const labels = all('.year-weekdays span');
              const weekColumn = screen.querySelector('.year-weekdays');
              const grid = screen.querySelector('.year-scroll');
              const firstGrid = months[0].querySelector('.year-heat-days');
              check(Math.abs(rect(firstGrid).left - rect(weekColumn).right - 8) <= 1, 'weekday gutter');
              // The weekday labels start at the card's content edge, in line with the title and legend.
              check(Math.abs(rect(weekColumn).left - rect(grid).left) <= 1 && rect(months.at(-1)).right <= rect(grid).right + 1, 'heatmap aligned with title');
              for (const [monthIndex, month] of months.entries()) {
                const cells = all('.year-cell', month);
                const monthDate = new Date(month.dataset.month + '-01T12:00:00Z');
                const heading = month.querySelector('.year-month-label');
                check(heading.textContent === monthLabels[monthIndex], 'locale short month');
                check(Math.abs(rect(heading).top - rect(months[0].firstElementChild).top) <= 1, 'aligned month labels');
                if (monthIndex) check(Math.abs(rect(month).left - rect(months[monthIndex - 1]).right - 8) <= 1, 'equal month gutters');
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
                  const weekday = labels[(offset + index) % 7];
                  check(Math.abs(rect(cell).top + rect(cell).height / 2 - rect(weekday).top - rect(weekday).height / 2) <= 1, `weekday row alignment ${day}`);
                }
              }
              check(all('.year-cell[aria-current="date"]').map(el => el.dataset.date).join() === date, 'today marker');
              if (innerHeight >= 900 && [1440, 1920].includes(innerWidth)) {
                for (const panel of all('.year-view > .panel, .year-quarters')) {
                  const content = all('h2, dd, p, li, textarea, .year-legend, .year-chart', panel);
                  const blank = rect(panel).bottom - Math.max(...content.map(el => rect(el).bottom));
                  check(blank <= (panel.matches('.year-quarters') ? 120 : 200), `blank panel space ${Math.round(blank)}px`);
                }
              }
            }
            return [...new Set(errors)];
          }, { year, date, weekStart, lang });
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
