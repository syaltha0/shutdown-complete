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
  const now = new Date(new Date().getFullYear(), 11, 3, 12);
  const date = iso(now);
  const year = date.slice(0, 4);
  for (const lang of before ? ['en'] : ['en', 'tr']) {
    const weekStart = lang === 'en' ? 1 : 0;
    const api = await demoAccount(client(server.url), { today: now, lang });
    const { value: settings } = await api.get('settings');
    await api.put('settings', { ...settings, weekStart });
    const prior = Number(year) - 1;
    const metric = settings.focus?.metricId ?? 'deep';
    await api.put(`day:${prior}-01-01`, { metrics: { [metric]: 2 }, shutdown: { done: true } });
    if (date.slice(5) < '12-31') {
      await api.put(`day:${prior}-12-31`, { metrics: { [metric]: 9 }, shutdown: { done: true } });
    }
    await api.put(`quarter:${year}-Q1`, { goals: [
      { id: 'done', text: 'Outline the next draft', done: true },
      { id: 'planned', text: 'Review the first chapter', done: false },
    ], notes: '' });
    for (const [index, subject] of ['Reading', 'Notes', 'Research', 'Editing', 'Practice', 'Outline'].entries()) {
      const key = `day:${year}-01-0${index + 1}`;
      const { value } = await api.get(key);
      const start = `${key.slice(4)}T09:00:00Z`;
      await api.put(key, { ...value, metrics: { ...value?.metrics, [metric]: (20 + index) / 60 }, focus: { active: null, sessions: [{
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
          await page.clock.setFixedTime(now);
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
                check(status.querySelector('a')?.getAttribute('href') === `/quarter/${year}-Q${index + 1}`, 'populated quarter edit link');
                for (const mark of marks) check(mark.type === 'checkbox' && mark.classList.contains('check') && !mark.disabled &&
                  rect(mark).width >= 14, 'checkable goal marker');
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
            check(screen.querySelector('.year-top small')?.textContent === (lang === 'en' ? 'Named focus sessions' : 'Adlandırılmış odak oturumları'), 'top subject scope');
            check(screen.querySelector('.year-headline')?.textContent.trim().endsWith('.'), 'data headline');
            check(all('.year-stats dd')[2]?.textContent.match(lang === 'en' ? /\d+ days?$/ : /\d+ gün$/), 'focus streak unit');
            const short = format({ day: 'numeric', month: 'short' });
            const shortDate = key => short.format(new Date(key + 'T12:00:00Z'));
            check(screen.querySelector('.year-period')?.textContent === `${shortDate(year + '-01-01')} – ${shortDate(date)}`, 'elapsed reporting window');
            const baseline = screen.querySelector('.year-baseline')?.textContent;
            check(baseline?.endsWith(lang === 'en' ? '2 h deep work · 1 focused · 1 shutdown' : '2 sa derin iş · 1 odaklı gün · 1 kapanış'), 'same-period previous-year totals');
            const strips = all('.year-quarter-strip a');
            check(strips.length === 4, 'four quarter outcomes');
            const goalCounts = rows.map(row => {
              const marks = all('.year-goal-mark', row);
              return [marks.filter(mark => mark.checked).length, marks.length];
            });
            strips.forEach((link, index) => check(link.textContent.trim().endsWith(goalCounts[index].join('/')), 'quarter outcome count'));
            const [done, planned] = goalCounts.reduce(([done, planned], [d, p]) => [done + d, planned + p], [0, 0]);
            check(screen.querySelector('.year-quarter-strip small').textContent ===
              (lang === 'en' ? `${done} of ${planned} goals done` : `${done}/${planned} hedef tamamlandı`), 'annual goal outcome');
            check(screen.querySelector('.year-legend .year-today')?.parentElement.textContent === (lang === 'en' ? 'Today' : 'Bugün'), 'today legend');
            const bars = all('.year-bar');
            check(bars.length === 12, 'monthly bar count');
            const scale = Number(screen.querySelector('.year-bars').dataset.scale);
            check(all('.year-axis span').length === 3 && all('.year-axis span').at(-1).textContent.startsWith('0 '), 'hour scale and baseline');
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
              const focused = cells.filter(cell => Number(cell.dataset.minutes) > 0).length;
              const state = month === date.slice(0, 7) ? 'partial' : month > date.slice(0, 7) ? 'future' : 'complete';
              const label = bar.getAttribute('aria-label');
              check(Number(bar.dataset.minutes) === minutes && Number(bar.dataset.days) === focused && bar.dataset.state === state &&
                label.startsWith(monthLabels[index] + ', ' + monthName + ' · ') && (state === 'future' ? label.includes('—') :
                  label.includes(` · ${amount} · ${focused} `) && (state !== 'partial' || label.includes(shortDate(date)))),
                'monthly activity, accessible label and date states');
              check(bar.textContent === monthLabels[index], 'chart month abbreviation');
              const fill = bar.querySelector('i');
              check(getComputedStyle(fill).backgroundColor === (document.documentElement.dataset.theme === 'dark' ? 'rgb(91, 147, 239)' : 'rgb(29, 95, 191)'), 'bar colour (the data colour of the theme)');
              check(Math.abs(rect(fill).height - rect(fill.parentElement).height * minutes / scale) <= 1, 'proportional bar');
            });
            const notes = screen.querySelector('.year-notes');
            const fields = all('.year-notes .field');
            check(fields.length === 3, 'three review fields');
            check(fields[2].querySelector('label').textContent === (lang === 'en' ? 'What will I do less of?' : 'Neyi daha az yapacağım?'), 'third review prompt');
            check(all('.year-legend span').slice(1, 5).map(el => el.textContent).join('|') === (lang === 'en' ?
              '<30 min|30–60 min|1–2 h|2+ h' : '<30 dk|30–60 dk|1–2 sa|2+ sa'), 'compact legend labels');
            const future = screen.querySelector('.year-cell.year-future'), zero = all('.year-cell.heat-0:not(.year-future):not(.year-today)')[0];
            if (future && zero) {
              const a = getComputedStyle(future), b = getComputedStyle(zero);
              check(a.backgroundColor !== 'rgba(0, 0, 0, 0)' && a.backgroundColor !== b.backgroundColor, 'future cells have a quiet fill distinct from zero');
            }
            const today = screen.querySelector('.year-cell[aria-current="date"]');
            check(today && getComputedStyle(today).boxShadow !== 'none', 'today cell is marked');
            for (const li of all('.year-top li')) {
              const last = li.lastElementChild, box = li.getBoundingClientRect();
              check(getComputedStyle(last).textAlign === 'right' || getComputedStyle(last).textAlign === 'end', 'top subject value aligned right');
            }
            if (innerWidth > 860) {
              const items = all('.year-top li');
              const card = rect(items[0].closest('.year-top')).right;
              check(items.every(li => Math.abs(rect(li.lastElementChild).right - rect(li).right) <= 1) &&
                Math.max(...items.map(li => rect(li.lastElementChild).right)) >= card - 1, 'top subject durations flush with the card edge');
            }
            for (const field of fields) {
              const textarea = field.querySelector('textarea');
              check(textarea.placeholder.length > 20, 'localized writing cue');
              check(rect(textarea).height >= 72, 'review textarea minimum height');
              check(rect(field).bottom <= rect(notes).bottom, `review fields fit (field bottom ${rect(field).bottom}, panel ${rect(notes).top}–${rect(notes).bottom}, rows ${getComputedStyle(notes).gridTemplateRows})`);
            }
            check(Math.abs(rect(fields[0]).height - rect(fields[1]).height) <= 1, 'review fields share available height');
            check(all('.year-quarter [aria-current="date"]').length === 1, 'current quarter');
            if (innerWidth === 390) {
              const months = all('.year-mobile-month');
              check(months.length === 12, 'phone month count');
              const expected = weekdays.map(day => format({ weekday: 'narrow' }).format(day)).join(',');
              for (const month of months) {
                check(all('.year-mini-weekday', month).map(el => el.textContent).join(',') === expected, 'phone weekday header');
                check(!month.hasAttribute('aria-label') && month.querySelector('.year-month-detail').textContent.length > 0 && month.querySelector('.year-mobile-days').getAttribute('aria-hidden') === 'true', 'phone textual month detail (named by its visible text)');
              }
              check(all('.year-mini[data-focused]').length > 0 && getComputedStyle(all('.year-mini[data-focused]')[0]).fontWeight === '700', 'phone non-colour focus marker');
              window.scrollTo(0, root.scrollHeight);
              const nav = document.querySelector('.tabbar');
              const navGap = nav ? rect(nav).top - rect(screen.querySelector('.year-notes')).bottom : -1;
              check(navGap >= 0 && navGap <= 48, `review clearance above navigation: ${navGap}px`);
            } else {
              const view = screen.querySelector('.year-view');
              check(root.scrollHeight === innerHeight, 'vertical document scroll');
              check(Math.abs(rect(view).bottom - innerHeight + 32) <= 1, `bottom at ${rect(view).bottom}`);
              const summary = screen.querySelector('.year-summary');
              check(summary.scrollHeight <= summary.clientHeight + 1, `summary fits with five subjects (${summary.scrollHeight}/${summary.clientHeight}px)`);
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
                  check(cell.getAttribute('aria-label')?.startsWith(fullDate + ' · '), `accessible date and amount ${day}`);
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
          const january = page.locator('.year-bar').first();
          await january.click();
          const monthDetail = page.locator('.year-chart-detail');
          const januaryLabel = await january.getAttribute('aria-label');
          assert.ok((await monthDetail.textContent()).includes(januaryLabel.split(' · ').slice(1).join(' · ')), `${label}: chart readout`);
          assert.equal(await monthDetail.locator('a').getAttribute('href'), `/month/${year}-01`);
          if (width > 860) {
            const cells = page.locator('.year-cell');
            assert.equal(await page.locator('.year-cell[tabindex="0"]').count(), 1);
            await page.locator('.stepper a').last().focus();
            await page.keyboard.press('Tab');
            assert.equal(await page.locator('.year-cell:focus').getAttribute('data-date'), date);
            for (const [key, index] of [['Home', 0], ['ArrowLeft', 0], ['ArrowRight', 7], ['ArrowDown', 8], ['ArrowUp', 7], ['End', await cells.count() - 1]]) {
              await page.keyboard.press(key);
              assert.equal(await cells.nth(index).evaluate(el => el === document.activeElement && getComputedStyle(el).outlineStyle === 'solid'), true, `${label}: ${key}`);
              assert.equal(await page.locator('.year-date-readout').textContent(), await cells.nth(index).getAttribute('aria-label'));
            }
            await cells.first().hover();
            assert.equal(await page.locator('.year-date-readout').textContent(), await cells.first().getAttribute('aria-label'));
            await page.keyboard.press('Tab');
            assert.equal(await page.locator('.year-cell:focus').count(), 0);
            await page.locator('.year-cell[tabindex="0"]').focus();
            const dayUrl = await page.locator('.year-cell:focus').getAttribute('href');
            await page.keyboard.press('Enter');
            await page.waitForURL(`**${dayUrl}`);
          } else {
            for (const link of await page.locator('.year-section-links a').all()) {
              const target = await link.getAttribute('href');
              await link.click();
              assert.equal(await page.locator(target).evaluate(el => el === document.activeElement &&
                el.getBoundingClientRect().top < document.querySelector('.tabbar').getBoundingClientRect().top &&
                el.getBoundingClientRect().bottom > 0), true, `${label}: section link ${target}`);
            }
          }
          if (width === 390 || (width === 1280 && theme === 'dark')) {
            await page.goto(`${server.url}/year/${Number(year) + 1}`);
            await page.locator('#year-change').waitFor();
            await page.waitForLoadState('networkidle');
            assert.equal(await page.locator('.year-headline, .year-baseline').count(), 0, 'future year has no activity summary');
            assert.equal(await page.locator('.year-bar[data-state="future"]').count(), 12);
            await page.goto(`${server.url}/year/${prior - 1}`);
            await page.locator('.year-stats').waitFor();
            await page.waitForLoadState('networkidle');
            assert.equal(await page.locator('.year-headline, .year-baseline').count(), 0, 'empty past year has no data headline or baseline');
            assert.equal(await page.locator('.year-period').textContent(),
              lang === 'en' ? '1 Jan – 31 Dec' : '1 Oca – 31 Ara');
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
