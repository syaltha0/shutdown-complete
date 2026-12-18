import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { launch } from '../lib/browser.mjs';
import { demoAccount, iso, weekOf } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const shots = process.env.SHOTS_DIR;
if (shots) await mkdir(shots, { recursive: true });
const now = new Date();
const date = iso(now);
const week = weekOf(date);
const quarter = `${now.getFullYear()}-Q${Math.floor(now.getMonth() / 3) + 1}`;
const screens = [
  ['week', '/week/' + week, '.week-layout', '.week-layout > .panel, .week-summary > .panel'],
  ['plan', '/plan/' + week, '.week-plan-screen', '.plan-week, .welcome-step'],
  ['quarter', '/quarter/' + quarter, '.quarter-layout', '.quarter-layout > .panel'],
  ['boards', '/boards', '.boards-content', '.boards-content, .kb-soon'],
  ['board', '/project/fit-project/fit-board', '.kanban', '.kanban, .kb-list, .kb-cards'],
  ['shutdown', '/shutdown/' + date, '.shutdown-grid', '.shutdown-grid .panel'],
];
const cases = [
  [1920, 1080, 'en', 'light'], [1440, 900, 'en', 'light'],
  [1366, 768, 'en', 'light'], [1280, 800, 'en', 'light'],
  [1366, 768, 'tr', 'light'], [861, 600, 'en', 'light'], [390, 844, 'en', 'light'],
];
if (shots) cases.push([1440, 900, 'en', 'dark'], [1366, 768, 'en', 'dark']);

async function seed(lang, url) {
  const api = await demoAccount(client(url), { today: now, lang });
  const created = now.toISOString();
  const names = lang === 'tr' ? ['Yapılacak', 'Devam ediyor', 'Bitti'] : ['To do', 'Doing', 'Done'];
  const lists = names.map((name, index) => ({
    id: `list-${index}`, name,
    cards: Array.from({ length: index ? 2 : 24 }, (_, n) => ({
      id: `card-${index}-${n}`, title: `${name} ${n + 1}`, description: '', labels: [], checklist: [], created,
      ...(index === 0 && n < 3 ? { due: date } : {}),
    })),
  }));
  await api.put('boards', {
    projects: [{
      id: 'fit-project', name: lang === 'tr' ? 'Araştırma' : 'Research', created,
      boards: [{ id: 'fit-board', name: lang === 'tr' ? 'Pano' : 'Board', created, labels: [], lists }],
    }],
  });
  return api;
}

function measure(content, panelsSelector) {
  const root = document.documentElement;
  const panels = [...document.querySelectorAll(panelsSelector)];
  const frame = content.closest('.canvas');
  const clips = value => /^(hidden|clip)$/.test(value);
  const scrolls = value => /^(auto|scroll)$/.test(value);
  const names = elements => elements.map(el => el.getAttribute('aria-labelledby') || el.className);
  const clipped = [...frame.querySelectorAll('h1,h2,h3,button,label,p,span,td,th,a')].filter(el => {
    if (el.classList.contains('sr-only') || !el.clientWidth || !el.textContent.trim()) return false;
    const { overflowX, overflowY } = getComputedStyle(el);
    return (clips(overflowX) && el.scrollWidth > el.clientWidth + 1) ||
      (clips(overflowY) && el.scrollHeight > el.clientHeight + 1);
  });
  const overflowing = panels.filter(panel => {
    const { overflowX, overflowY } = getComputedStyle(panel);
    return (panel.scrollWidth > panel.clientWidth + 1 && !scrolls(overflowX)) ||
      (panel.scrollHeight > panel.clientHeight + 1 && !scrolls(overflowY));
  });
  return {
    width: root.scrollWidth - innerWidth,
    height: root.scrollHeight - innerHeight,
    bottom: content.getBoundingClientRect().bottom - (innerHeight - 32),
    panelsPastBottom: names(panels.filter(panel =>
      !panel.closest('.boards-content') && panel.getBoundingClientRect().bottom > innerHeight - 31)),
    laneScroll: content.classList.contains('kanban') ? content.scrollHeight - content.clientHeight : 0,
    lang: root.lang,
    theme: root.dataset.theme,
    overflowing: names(overflowing),
    clipped: names(clipped),
    listScroll: [...content.querySelectorAll('.kb-cards')].map(el => el.scrollHeight - el.clientHeight),
  };
}

const server = await startServer();
try {
  const accounts = { en: await seed('en', server.url), tr: await seed('tr', server.url) };
  const browser = await launch({ args: ['--force-color-profile=srgb'] });
  try {
    for (const [width, height, lang, theme] of cases) {
      const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
      try {
        await context.addCookies([{ name: 'sc_session', value: accounts[lang].cookie.split('=')[1], url: server.url }]);
        await context.addInitScript(({ lang, theme }) => {
          localStorage.setItem('sc-lang', lang);
          localStorage.setItem('sc-theme', theme);
        }, { lang, theme });
        const page = await context.newPage();
        for (const [name, path, selector, panels] of screens) {
          const label = `${name} ${width}x${height} ${lang} ${theme}`;
          await page.goto(server.url + path);
          const content = page.locator(selector);
          await content.waitFor();
          await page.waitForLoadState('networkidle');
          await page.evaluate(() => document.fonts.ready.then(() => {}));
          const layout = await content.evaluate(measure, panels);
          assert.ok(layout.lang.startsWith(lang), `${label}: resolved language ${layout.lang}`);
          assert.equal(layout.theme, theme, label);
          assert.ok(layout.width <= 1, `${label}: horizontal document overflow ${layout.width}px`);
          if (width > 860) {
            assert.equal(layout.height, 0, `${label}: vertical document overflow ${layout.height}px`);
            assert.ok(Math.abs(layout.bottom) <= 1, `${label}: content bottom offset ${layout.bottom}px`);
            assert.deepEqual(layout.panelsPastBottom, [], `${label}: panels below the bottom gutter`);
            assert.deepEqual(layout.overflowing, [], `${label}: overflowing panels`);
            assert.deepEqual(layout.clipped, [], `${label}: clipped text`);
            if (name === 'quarter') {
              const gap = await page.locator('.quarter-agenda').evaluate(panel =>
                panel.getBoundingClientRect().bottom - panel.querySelector('tbody tr:last-child').getBoundingClientRect().bottom);
              assert.ok(gap <= 2, label + ': unused space below the last week: ' + gap + 'px');
            }
            if (name === 'board') {
              assert.ok(layout.laneScroll <= 1, `${label}: the board lane scrolls vertically`);
              assert.ok(layout.listScroll[0] > 0, `${label}: long card list scrolls`);
              assert.equal(layout.listScroll[1], 0, `${label}: short card list fits`);
            }
          }
          if (shots && lang === 'en' && (width === 1440 || width === 1366)) {
            await page.screenshot({ path: join(shots, `${name}-${width}x${height}-${theme}.png`) });
          }
          console.log(`ok ${label}`);
        }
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
