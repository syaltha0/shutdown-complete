import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { launch } from '../lib/browser.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';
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
              if (!chip.getClientRects().length) return false;
              const cell = bounds(chip.closest('.cal-day'));
              const r = bounds(chip);
              return r.top < cell.top - 1 || r.bottom > cell.bottom + 1 || r.left < cell.left - 1 || r.right > cell.right + 1;
            }).map(chip => chip.textContent);
            return {
              weeks, overflow, lang: document.documentElement.lang, theme: document.documentElement.dataset.theme,
              notes: bounds(layout.querySelector('#m-notes')).height,
              foot: innerHeight - bounds(layout).bottom, page: document.documentElement.scrollHeight - innerHeight,
              ends: Math.abs(bounds(layout.querySelector('.month-cal')).bottom - bounds(layout.querySelector('.month-panels')).bottom),
            };
          });
          const m = await measure();
          assert.ok(m.lang.startsWith(lang) && m.theme === theme, label);
          assert.ok(m.notes >= 79, `${label}: notes height ${m.notes}`);
          assert.equal(m.weeks.length, 6, label);
          // the month reaches the foot of the window, and the calendar and the side panel end on one line
          assert.ok(m.foot <= 33, `${label}: ${m.foot}px left empty under the month`);
          if (width > 1180) assert.ok(m.ends <= 1, `${label}: calendar and panel end ${m.ends}px apart`);
          assert.ok(m.page <= 0, `${label}: page scrolls by ${m.page}px`);
          assert.ok(Math.max(...m.weeks) - Math.min(...m.weeks) <= 1, `${label}: unequal weeks`);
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

    // Exercise the same account across viewport changes and a fresh browser context.
    const api = accounts.tr;
    const openMonth = async () => {
      const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' });
      await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
      const page = await context.newPage();
      await page.goto(server.url + path);
      await page.locator('.month-picker').waitFor();
      return page;
    };
    const page = await openMonth();
    const picker = page.locator('.month-picker');
    assert.equal(await picker.inputValue(), 'side');
    const fold = page.locator('.plan-goals .plan-fold');
    await fold.click();
    assert.equal(await page.locator('.plan-goals .check-row').first().isVisible(), false);
    await fold.click();
    await page.locator('#m-notes').fill('Ay sonu değerlendirmesi');
    for (const width of [1366, 960, 390]) {
      await page.setViewportSize({ width, height: 768 });
      for (const layout of ['side', 'bottom', 'weeks']) {
        await picker.selectOption(layout);
        await page.locator(`.month-layout[data-layout="${layout}"]`).waitFor();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width} ${layout} fits`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), `${width} ${layout} fits vertically`);
        if (layout === 'weeks') {
          assert.equal(await page.locator('.month-focus').count(), 6);
          const week = page.locator('.month-focus[href="/week/2026-W34"]');
          await week.getByText('4. bölüm taslağını bitir').waitFor();
          const details = page.locator('.month-tabs button').last();
          await details.click();
          assert.equal(await page.locator('#m-notes').inputValue(), 'Ay sonu değerlendirmesi');
          assert.ok(await page.locator('#m-notes').isVisible());
          await details.click();
          assert.equal(await page.locator('.month-panels').isVisible(), false);
        } else {
          const cal = await page.locator('.month-cal').boundingBox();
          const panels = await page.locator('.month-panels').boundingBox();
          if (layout === 'side' && width > 860) assert.ok(panels.x >= cal.x + cal.width);
          else assert.ok(panels.y >= cal.y + cal.height - 1);
        }
        if (shots) {
          await page.evaluate(() => scrollTo(0, 0));
          await page.screenshot({ path: join(shots, `layout-${layout}-${width}.png`), fullPage: true });
        }
      }
    }
    await page.waitForFunction(async () => {
      const response = await fetch('/api/doc/settings');
      return response.ok && (await response.json()).value?.views?.month?.layout === 'weeks';
    }, undefined, { polling: 250, timeout: 8000 });
    const fresh = await openMonth();
    await fresh.locator('.month-focus').first().waitFor();
    assert.equal(await fresh.locator('.month-picker').inputValue(), 'weeks');
    assert.equal((await api.get('month:2026-08')).value.notes, 'Ay sonu değerlendirmesi');
    await fresh.locator('.month-focus[href="/week/2026-W34"]').click();
    await fresh.waitForURL('**/week/2026-W34');
    await fresh.context().close();
    await page.context().close();
    console.log('ok month layouts, weekly links and account preference');

    // Empty Turkish cards with the floating timer, at desktop scale.
    const now = new Date();
    const empty = await demoAccount(client(server.url), { lang: 'tr', today: now, email: 'empty-month@example.test' });
    const dayKey = 'day:' + iso(now);
    await empty.put(dayKey, { ...(await empty.get(dayKey)).value, focus: { sessions: [], active: {
      phase: 'focus', startedAt: now.toISOString(), plannedMin: 30, pausedLeft: 1795, blockId: null, label: 'Birlikte',
    } } });
    await empty.put('quarter:2027-Q1', { goals: [], notes: '' });
    await empty.put('month:2026-12', { goals: [], notes: '', dates: [] });
    await empty.put('month:2027-01', { goals: [], notes: '', dates: [] });
    const desktop = await browser.newContext({ viewport: { width: 1680, height: 1000 }, reducedMotion: 'reduce' });
    await desktop.addCookies([{ name: 'sc_session', value: empty.cookie.split('=')[1], url: server.url }]);
    const january = await desktop.newPage();
    await january.goto(server.url + '/month/2027-01');
    await january.locator('.mini-timer').waitFor();
    await january.locator('.plan-fold').first().waitFor();
    await january.evaluate(() => document.fonts.ready);
    const headings = await january.locator('.plan-fold').evaluateAll(buttons => buttons.map(button => ({
      height: button.offsetHeight, line: parseFloat(getComputedStyle(button).lineHeight),
      arrow: button.querySelector('svg').getBoundingClientRect().width,
    })));
    for (const [width, height] of [[1680, 1000], [2000, 1180], [1366, 657], [960, 700], [861, 600]]) {
      await january.setViewportSize({ width, height });
      for (const layout of ['side', 'bottom', 'weeks']) {
        await january.locator('.month-picker').selectOption(layout);
        await january.locator(`.month-layout[data-layout="${layout}"]`).waitFor();
        const fit = await january.evaluate(() => {
          const box = selector => document.querySelector(selector).getBoundingClientRect();
          const timer = box('.mini-timer');
          const calendar = box('.month-cal');
          const panels = box('.month-panels');
          const end = box('.cal-row:last-child');
          const notes = box('.notes-card');
          return {
            scroll: [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight],
            space: innerHeight - Math.max(calendar.bottom, panels.bottom),
            gap: calendar.bottom - end.bottom, week: end.height,
            overlap: timer.bottom > box('.month-layout').top || timer.left < box('.title-actions').right,
            notes: panels.bottom - notes.bottom,
            bottoms: [...document.querySelectorAll('.month-panels .panel')].map(el => el.getBoundingClientRect().bottom),
          };
        });
        const label = `${width}x${height} ${layout} ${JSON.stringify(fit)}`;
        if (shots) await january.screenshot({ path: join(shots, `timer-${layout}-${width}.png`) });
        assert.deepEqual(fit.scroll, [0, 0], label);
        assert.ok(fit.space >= 0 && fit.space <= 24 && fit.gap <= 2 && fit.gap >= 0 && fit.week >= 32, label);
        assert.ok(!fit.overlap, label);
        if (width >= 1366 && height >= 900 && layout === 'side') assert.ok(Math.abs(fit.notes) <= 1, label);
        if (layout === 'bottom' && width >= 1366) assert.ok(Math.max(...fit.bottoms) - Math.min(...fit.bottoms) <= 1, label);
      }
    }
    assert.equal(headings.length, 4);
    assert.ok(headings.every(h => h.height <= h.line + 1 && h.arrow >= 12 && h.arrow <= 20), JSON.stringify(headings));
    // A long month should scroll inside its rail, with a reachable heading and room for the thumb.
    const items = (prefix, count) => Array.from({ length: count }, (_, i) => ({
      id: prefix + i, text: prefix + ' ' + (i + 1), done: false,
    }));
    await empty.put('month:2027-02', { goals: items('Hedef', 5), priorities: items('Öncelik', 7), todos: items('İş', 9), dates: [], notes: '' });
    await january.setViewportSize({ width: 1680, height: 840 });
    await january.locator('.month-picker').selectOption('side');
    await january.locator('.stepper a').last().click();
    await january.locator('.plan-priorities .check-row:not(.adder)').nth(6).waitFor();
    const rail = january.locator('.month-panels');
    if (shots) await rail.screenshot({ path: join(shots, 'month-rail.png') });
    assert.equal(await rail.locator('.goal-row-notes:visible').count(), 0);
    await rail.getByRole('button', { name: 'Ayrıntılar', exact: true }).click();
    assert.equal(await rail.locator('.goal-row-notes:visible').count(), 5);
    await rail.evaluate(el => { el.scrollTop = 132; });
    const scrolled = await rail.evaluate(el => {
      const card = el.querySelector('.plan-goals');
      return {
        top: card.querySelector('header').getBoundingClientRect().top - el.getBoundingClientRect().top,
        gap: el.clientWidth - card.offsetWidth,
        offset: el.scrollTop, page: scrollY, overflow: el.scrollWidth - el.clientWidth,
      };
    });
    assert.ok(Math.abs(scrolled.top) <= 1 && scrolled.offset === 132, JSON.stringify(scrolled));
    assert.ok(scrolled.gap >= 8 && scrolled.overflow === 0 && scrolled.page === 0, JSON.stringify(scrolled));
    if (shots) await rail.screenshot({ path: join(shots, 'month-rail-scrolled.png') });
    await rail.locator('.plan-goals .plan-fold').click();
    assert.equal(await rail.locator('.plan-goals .check-row:visible').count(), 0);
    const notes = rail.locator('#m-notes');
    const longNote = 'A long monthly note '.repeat(400);
    await notes.fill(longNote);
    await rail.evaluate(el => { el.scrollTop = el.scrollHeight; });
    const checkNotes = async () => {
      const fit = await notes.evaluate(area => ({
        inner: area.scrollHeight - area.clientHeight,
        end: area.getBoundingClientRect().bottom - innerHeight,
      }));
      assert.ok(fit.inner <= 1 && fit.end <= 0, JSON.stringify(fit));
    };
    await checkNotes();
    assert.ok(await rail.evaluate(el => Math.abs(el.querySelector('.notes-card header').getBoundingClientRect().top - el.getBoundingClientRect().top) <= 1));
    if (shots) await january.screenshot({ path: join(shots, 'month-side-notes.png') });
    await january.locator('.month-picker').selectOption('bottom');
    for (const selector of ['.plan-goals', '.plan-priorities', '.plan-todos', '.month-side']) {
      const pinned = await rail.locator(selector).evaluate(card => {
        card.scrollTop = 76;
        return { offset: card.scrollTop, top: card.querySelector('header').getBoundingClientRect().top - card.getBoundingClientRect().top };
      });
      assert.ok(pinned.offset > 0 && Math.abs(pinned.top) <= 1, selector + JSON.stringify(pinned));
    }
    if (shots) await january.screenshot({ path: join(shots, 'month-bottom-scrolled.png') });
    await rail.locator('.month-side').evaluate(el => { el.scrollTop = el.scrollHeight; });
    await checkNotes();
    await january.locator('.month-picker').selectOption('side');
    assert.equal(await notes.inputValue(), longNote);
    const chip = await january.locator('.cal-day.weekend').first().evaluate(day => {
      const rem = day.appendChild(Object.assign(document.createElement('span'), { className: 'rem' }));
      const shades = [getComputedStyle(rem).backgroundColor, getComputedStyle(day).backgroundColor];
      rem.remove();
      const light = shades.map(c => Number(c.match(/[\d.]+/)[0]) * (c.startsWith('rgb') ? 1 : 255));
      return light[1] - light[0];
    });
    assert.ok(chip >= 12, `weekend event chips stand out: ${chip}`);
    const foldNotes = rail.locator('.notes-card .plan-fold');
    const header = await rail.locator('.notes-card > header').evaluate(el => {
      const box = el.getBoundingClientRect(), title = el.querySelector('h2').getBoundingClientRect();
      const other = document.querySelector('.plan-todos h2').getBoundingClientRect();
      return { above: title.top - box.top, below: box.bottom - title.bottom, aligned: title.left - other.left };
    });
    assert.ok(Math.abs(header.above - header.below) <= 2 && Math.abs(header.aligned) <= 1, JSON.stringify(header));
    await foldNotes.click();
    assert.equal(await notes.isVisible(), false);
    assert.ok(await rail.locator('.notes-card').evaluate(el => el.offsetHeight <= 52), 'folded notes keep only their heading');
    if (shots) await january.screenshot({ path: join(shots, 'month-notes-folded.png') });
    await foldNotes.click();
    assert.equal(await notes.inputValue(), longNote);
    await notes.fill('Short note');
    if (shots) await january.screenshot({ path: join(shots, 'month-notes-short.png') });
    assert.ok(await notes.evaluate(el => el.clientHeight < innerHeight));
    await desktop.close();
    console.log('ok empty month headings, bottom cards and floating timer');
  } finally {
    await browser.close();
  }
} finally {
  await server.stop();
}
