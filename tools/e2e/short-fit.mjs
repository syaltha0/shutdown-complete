import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';

// a fixed Sunday morning: the review notice is up and a block is running, the least room the overview ever has
const NOW = new Date(2026, 11, 20, 9, 10);
const screens = [
  ['overview', '/', '.home.overview.bento', '.b-open-row, .b-habit-row'],
  ['tasks', '/tasks', '.tk', '.tk-row, .tk-views li'],
  ['trash', '/tasks/trash', '.tk', '.tk-row, .tk-views li'],
  ['focus', '/focus', '.focus-grid', '.session, .friends, .focus-byblock'],
  ['habits', '/habits', '.habits-v2', '.hv-habit, .hv-add-row'],
];
const server = await startServer();
const browser = await launch();
try {
  const api = await demoAccount(client(server.url), { today: NOW });
  const items = Array.from({ length: 15 }, (_, i) => ({
    id: 'open-' + i, text: i % 2 ? 'Review the notes and update the task before handing it off' : 'Review the notes', done: false,
  }));
  await api.put('inbox', { items, trash: items.map(item => ({
    item: { ...item, id: 'trash-' + item.id }, deletedAt: NOW.toISOString(),
  })) });
  const key = 'day:' + iso(NOW);
  const day = (await api.get(key)).value;
  await api.put(key, { ...day, focus: { ...day.focus, sessions: items.map((item, i) => ({
    id: item.id, blockId: null, label: item.text, minutes: 25,
    start: new Date(+NOW - 3600000 - i * 1800000).toISOString(),
    end: new Date(+NOW - 2100000 - i * 1800000).toISOString(),
  })) } });
  const settings = (await api.get('settings')).value;
  await api.put('settings', { ...settings, metrics: [
    ...settings.metrics, ...items.slice(0, 6).map(item => ({ ...settings.metrics[1], id: item.id, name: item.text })),
  ] });

  const failures = [];
  for (const [width, height] of [[1366, 657], [1280, 600], [861, 600]]) {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
    await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    const page = await context.newPage();
    await page.clock.setFixedTime(NOW);
    for (const [name, route, screen, rows] of screens) {
      await page.goto(server.url + route);
      await page.locator(screen).waitFor();
      await page.waitForLoadState('networkidle');
      await page.evaluate(() => document.fonts.ready);
      const issues = await page.evaluate(({ screen, rows, name }) => {
        const root = document.documentElement;
        const content = document.querySelector(screen);
        const bottom = innerHeight - 32;
        const issues = [];
        if (root.scrollHeight !== innerHeight || root.scrollWidth !== innerWidth) {
          issues.push('document overflow ' + root.scrollWidth + 'x' + root.scrollHeight);
        }
        if (Math.abs(content.getBoundingClientRect().bottom - bottom) > 1) issues.push('content gutter');

        for (const row of content.querySelectorAll(rows)) {
          if (getComputedStyle(row).opacity === '0') continue;
          const box = row.getBoundingClientRect();
          for (let panel = row.parentElement; panel && panel !== content; panel = panel.parentElement) {
            if (!['auto', 'scroll', 'hidden'].includes(getComputedStyle(panel).overflowY)) continue;
            const edge = panel.getBoundingClientRect().top + panel.clientTop;
            const end = edge + panel.clientHeight;
            if (box.bottom <= edge + 1 || box.top >= end - 1) break;
            if (box.height <= panel.clientHeight && box.top < end - 1 && box.bottom > end + 1) {
              issues.push('partial ' + row.className + ' in ' + panel.className);
            }
          }
        }
        const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode;
          const label = node.textContent.trim();
          const parent = node.parentElement;
          if (!label || parent.closest('svg, .sr-only, [role="tooltip"], [data-partial-row]')) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          const card = name === 'overview' ? parent.closest('.home > .panel') : null;
          for (const rect of range.getClientRects()) {
            if (!rect.height) continue;
            let top = -Infinity, end = Infinity;
            for (let panel = parent; panel && panel !== content; panel = panel.parentElement) {
              if (!['auto', 'scroll', 'hidden', 'clip'].includes(getComputedStyle(panel).overflowY)) continue;
              const edge = panel.getBoundingClientRect().top + panel.clientTop;
              top = Math.max(top, edge);
              end = Math.min(end, edge + panel.clientHeight);
            }
            if (rect.bottom <= top + 1 || rect.top >= end - 1) continue;
            if (rect.top < top - 2 || rect.bottom > end + 2 ||
                (card && rect.bottom > card.getBoundingClientRect().bottom + 1)) {
              issues.push('clipped text (' + label + ') in ' + parent.className + ' [' + [rect.top, rect.bottom, top, end].map(Math.round).join(', ') + ']');
            }
          }
        }

        for (const [selector, viewport] of [
          ['.tk-head', '.tk-rows'], ['.hv-toolbar', '.hv-rows'], ['.focus-sessions > header', '.session-scroll'],
        ]) {
          const header = content.querySelector(selector);
          const list = content.querySelector(viewport);
          if (header && list && header.getBoundingClientRect().bottom > list.getBoundingClientRect().top + 1) {
            issues.push('header overlaps the scrollport');
          }
        }
        return [...new Set(issues)];
      }, { screen, rows, name });
      if (width === 1366) {
        for (const theme of ['light', 'dark']) {
          await page.emulateMedia({ colorScheme: theme });
          await page.waitForFunction(theme => document.documentElement.dataset.theme === theme, theme);
          await page.screenshot({ path: 'reports/shots/short-fit/' + name + '-' + theme + '.png' });
        }
        await page.emulateMedia({ colorScheme: 'light' });
      }
      const label = name + ' ' + width + 'x' + height;
      if (issues.length) failures.push(label + ' ' + issues.join(', '));
      else console.log('PASS ' + label);
    }
    await context.close();
  }
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
  await server.stop();
}
