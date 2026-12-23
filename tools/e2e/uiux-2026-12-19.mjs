import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount, weekOf, WORDS } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const today = '2026-12-19'; // Saturday, so opening the week must scroll horizontally.
const now = new Date(2026, 11, 19, 10);
const findings = [];
const pass = name => console.log('PASS ' + name);

async function withPage(browser, server, api, options, test) {
  const context = await browser.newContext({ reducedMotion: 'reduce', timezoneId: 'Europe/Istanbul',
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, ...options });
  try {
    await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    const page = await context.newPage();
    await page.clock.setFixedTime(new Date(`${today}T10:00:00+03:00`));
    await test(page);
  } finally {
    await context.close();
  }
}

// Finding #2
findings.push(async (browser, server, api) => {
  await withPage(browser, server, api, {}, async page => {
    await page.goto(`${server.url}/day/${today}`);
    const schedule = page.getByRole('button', { name: `Schedule “${WORDS.en.task2}”`, exact: true });
    const box = await schedule.boundingBox();
    assert.ok(box && box.width >= 24 && box.height >= 24);
    assert.equal(await schedule.evaluate(el => getComputedStyle(el.closest('.row-tools')).opacity), '1');
    await schedule.tap();
    const dialog = page.locator('dialog.block-editor-sheet[open]');
    await dialog.waitFor();
    assert.ok(await dialog.locator('input, textarea').evaluateAll((fields, task) => fields.some(el => el.value === task), WORDS.en.task2));
    await page.keyboard.press('Escape');
    assert.equal(await schedule.evaluate(el => el === document.activeElement), true);
    pass('Day task has a visible 24px touch scheduling action and restores focus');
  });
});

// Finding #3
findings.push(async (browser, server, api) => {
  const date = '2026-12-18';
  const { value: day } = await api.get(`day:${date}`);
  const kinds = ['deep', 'shallow', 'meeting', 'overflow', 'personal'];
  const blocks = kinds.map((kind, i) => ({ id: `contrast-${kind}`, kind, label: kind, note: '', start: 540 + i * 60, end: 600 + i * 60 }));
  await api.put(`day:${date}`, { ...day, columns: [{ from: null, closedAt: null, blocks }] });
  for (const theme of ['light', 'dark']) {
    await withPage(browser, server, api, { colorScheme: theme }, async page => {
      await page.addInitScript(scheme => localStorage.setItem('sc-theme', scheme), theme);
      await page.goto(`${server.url}/week/${weekOf(today)}`);
      const labels = page.locator('[data-block-id^="contrast-"] .bt');
      await labels.last().waitFor();
      const measurements = await labels.evaluateAll(elements => {
        const luminance = channels => channels.reduce((sum, value, i) => {
          const s = value / 255;
          return sum + [0.2126, 0.7152, 0.0722][i] * (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
        }, 0);
        // a mixed colour computes to color(srgb 0.95 …), channels from 0 to 1
        const rgb = color => color.match(/[\d.]+/g).slice(0, 3).map(x => Number(x) * (color.startsWith('color(') ? 255 : 1));
        return elements.map(label => {
          const block = label.closest('.week-cal-block');
          const style = getComputedStyle(block);
          const ink = luminance(rgb(getComputedStyle(label).color));
          const fills = [luminance(rgb(style.backgroundColor))];
          const hatch = decodeURIComponent(style.backgroundImage).match(/stroke='#([a-f0-9]{6})'/i)?.[1];
          if (hatch) fills.push(luminance(hatch.match(/../g).map(x => Number.parseInt(x, 16))));
          const contrasts = fills.map(fill => (Math.max(ink, fill) + 0.05) / (Math.min(ink, fill) + 0.05));
          return { id: block.dataset.blockId, opacity: style.opacity, contrast: Math.min(...contrasts) };
        });
      });
      assert.equal(measurements.length, kinds.length);
      assert.ok(measurements.every(({ opacity, contrast }) => opacity === '1' && contrast >= 4.5), JSON.stringify(measurements));
      pass(`Week past block times meet 4.5:1 on every fill in ${theme} mode (min ${Math.min(...measurements.map(m => m.contrast)).toFixed(2)}:1)`);
    });
  }
});

// Finding #4
findings.push(async (browser, server, api) => {
  await withPage(browser, server, api, { viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false, serviceWorkers: 'block' }, async page => {
    let fail = true;
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await page.route(/\/api\/docs\?from=day%3A/i, async route => {
      if (fail) { await gate; await route.fulfill({ status: 503, json: { error: 'Unavailable' } }); }
      else await route.continue();
    });
    async function checkUnavailable() {
      assert.equal(await page.locator('.hv-summary strong').textContent(), '—');
      for (const selector of ['.hv-next', '.hv-card-footer', '.hv-mini-wrap', '.hv-page-menu', '.hv-amount']) {
        assert.equal(await page.locator(selector).count(), 0, selector);
      }
      assert.equal(await page.locator('.hv-primary-add').isEnabled(), true);
    }
    try {
      await page.goto(`${server.url}/habits/${today.slice(0, 7)}`);
      await page.getByRole('status').filter({ hasText: 'Loading habit history' }).waitFor();
      await page.locator('.hv-habit').first().waitFor();
      await checkUnavailable();
    } finally {
      release();
    }
    const failure = page.getByRole('alert').filter({ hasText: 'load the days' });
    await failure.waitFor();
    await checkUnavailable();
    fail = false;
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await page.locator('.hv-summary strong').filter({ hasText: '1 / 3' }).waitFor();
    await page.locator('.hv-page-menu').waitFor();
    assert.equal(await failure.count(), 0);
    assert.ok(!(await page.locator('.hv-next').textContent()).includes(WORDS.en.exercise));
    pass('Habits withholds progress and export during loading and failure, then restores actual history on retry');
  });
});

// Finding #6
findings.push(async (browser, server, api) => {
  await withPage(browser, server, api, {}, async page => {
    const scroll = page.locator('.week-cal-scroll');
    const todayLink = scroll.locator(`.week-cal-dayhead a[href="/day/${today}"]`);
    const showToday = page.getByRole('button', { name: 'Show today' });
    await page.goto(`${server.url}/week/${weekOf('2026-12-12')}`);
    await scroll.waitFor();
    assert.equal(await scroll.evaluate(el => el.scrollLeft), 0);
    assert.equal(await showToday.count(), 0);
    await page.goto(`${server.url}/week/${weekOf(today)}`);
    await todayLink.waitFor();
    assert.ok(await scroll.evaluate(el => el.scrollLeft > 0));
    assert.equal(await showToday.count(), 0);
    await scroll.evaluate(el => { el.scrollLeft = 0; });
    await showToday.tap();
    await showToday.waitFor({ state: 'hidden' });
    assert.equal(await todayLink.evaluate(el => el === document.activeElement), true);
    assert.ok(await scroll.evaluate(el => el.scrollLeft > 0));
    pass('The phone Week calendar opens on today and offers a return after scrolling away');
  });
});

// Finding #7
findings.push(async (browser, server, api) => {
  await withPage(browser, server, api, {}, async page => {
    await page.goto(`${server.url}/month/${today.slice(0, 7)}`);
    const reminder = page.getByRole('link', { name: /28 December.*1 reminder/ });
    await reminder.locator('.cal-reminder-dot').waitFor();
    const marker = await reminder.locator('.cal-reminder-dot').boundingBox();
    assert.ok(marker && marker.width >= 4 && marker.height >= 4);
    assert.equal(await page.locator('.cal-day[href="/day/2026-12-27"] .cal-reminder-dot').count(), 0);
    assert.equal(await reminder.getByText(WORDS.en.dates[1]).isVisible(), false);
    pass('The phone Month grid shows a visible dot and announces the date and reminder count');
  });
});

// Finding #8
findings.push(async (browser, server) => {
  const api = await demoAccount(client(server.url), { lang: 'tr', today: now, history: 0 });
  await withPage(browser, server, api, {}, async page => {
    await page.goto(`${server.url}/personalize`);
    const index = page.getByRole('navigation', { name: 'Bölümler' });
    const features = index.getByRole('link', { name: 'Özellikler' });
    await features.waitFor();
    assert.equal(await index.getByRole('link').count(), 7);
    assert.ok(await index.evaluate(nav => nav.scrollWidth <= nav.clientWidth && document.documentElement.scrollWidth <= innerWidth));
    await features.press('Enter');
    const heading = page.getByRole('heading', { name: 'Özellikler', exact: true, level: 2 });
    assert.equal(await heading.evaluate(el => el === document.activeElement && el.tabIndex === -1), true);
    assert.ok(await heading.evaluate(el => el.getBoundingClientRect().top >= document.querySelector('.settings-index').getBoundingClientRect().bottom));
    await page.waitForFunction(() => document.querySelector('.settings-index [aria-current]')?.hash === '#personalize-features');
    await page.keyboard.press('Tab');
    assert.ok(await heading.evaluate(el => el.nextElementSibling.contains(document.activeElement)));
    pass('Personalize wraps Turkish index chips and puts keyboard focus on the selected, visible heading');
  });
});

// Finding #10
findings.push(async (browser, server, api) => {
  await api.put('boards', { projects: [{ id: 'audit-project', name: 'Thesis', created: today, boards: [{
    id: 'audit-board', name: 'Research', created: today, labels: [], lists: [
      { id: 'audit-todo', name: 'To do', cards: [{ id: 'audit-card', title: 'Send draft', description: '', labels: [], checklist: [], created: today, due: today }] },
      { id: 'audit-done', name: 'Done', cards: [] },
    ],
  }] }] });
  await withPage(browser, server, api, {}, async page => {
    await page.goto(`${server.url}/boards`);
    const due = page.getByRole('heading', { name: 'Due soon' });
    const search = page.getByRole('searchbox', { name: 'Search projects and boards' });
    const empty = page.getByRole('status').filter({ hasText: 'No project matches.' });
    await due.waitFor();
    await search.fill('Research');
    await page.getByRole('link', { name: 'Thesis' }).waitFor();
    assert.equal(await due.count(), 0);
    await search.fill('cant-match-891');
    await empty.waitFor();
    assert.equal(await page.getByText('No project matches.', { exact: true }).count(), 1);
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await due.waitFor();
    assert.equal(await search.inputValue(), '');
    assert.equal(await search.evaluate(el => el === document.activeElement), true);
    const favourites = page.getByRole('button', { name: 'Favourites' });
    await favourites.click();
    await empty.waitFor();
    assert.equal(await due.count(), 0);
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await due.waitFor();
    assert.equal(await favourites.getAttribute('aria-pressed'), 'false');
    pass('Boards shows one no-match status, clears either filter, and hides Due soon while filtering');
  });
});

// Finding #11
findings.push(async (browser, server, api) => {
  await withPage(browser, server, api, {}, async page => {
    await page.goto(`${server.url}/year/2026`);
    const months = page.locator('.year-bar');
    await months.last().waitFor();
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      // let the resize settle: under load the chart can still be re-laying out when it is measured
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const sizes = await months.evaluateAll(buttons => buttons.map(el => el.getBoundingClientRect().width));
      assert.equal(sizes.length, 12);
      assert.ok(sizes.every(size => size >= 24), `${width}: ${sizes}`);
      assert.ok(await page.locator('.year-plot-scroll .year-axis span').evaluateAll(ticks => ticks.length === 3 && ticks.every(tick => {
        const text = document.createRange();
        text.selectNodeContents(tick);
        const label = text.getBoundingClientRect();
        const plot = tick.closest('.year-plot-scroll').getBoundingClientRect();
        const firstMonth = tick.closest('.year-bars').querySelector('.year-bar').getBoundingClientRect();
        return label.width > 0 && label.top >= plot.top && label.bottom <= plot.bottom && label.right <= firstMonth.left;
      })));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      for (const edge of [months.last(), months.first()]) {
        await edge.focus();
        assert.ok(await edge.evaluate(el => {
          const view = el.closest('.year-plot-scroll').getBoundingClientRect();
          const box = el.getBoundingClientRect();
          return el.matches(':focus-visible') && box.left >= view.left - 1 && box.right <= view.right + 1
            && getComputedStyle(el).outlineStyle !== 'none';
        }));
      }
    }
    pass('Year month targets are at least 24px at 390px and 320px and both ends retain visible focus');
  });
});

// Run findings
const server = await startServer();
let browser;
try {
  const api = await demoAccount(client(server.url), { today: now, history: 5 });
  browser = await launch();
  for (const test of findings) await test(browser, server, api);
} finally {
  await browser?.close();
  await server.stop();
}
