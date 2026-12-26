import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { launch } from '../lib/browser.mjs';
import { demoAccount, iso, weekOf } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const shots = process.env.SHOTS_DIR;
if (shots) await mkdir(shots, { recursive: true });
const server = await startServer();

try {
  const browser = await launch({ args: ['--force-color-profile=srgb'] });
  try {
    const now = new Date();
    const screens = [
      ['review', '/review/' + weekOf(iso(now)), '.review-screen > .wr'],
      ['year', '/year/' + now.getFullYear(), '.year-screen > .year-view'],
      ['metrics', '/metrics', '.metrics-screen > .metrics'],
      ['agenda', '/agenda', '.agenda-screen > .agenda-list'],
    ];
    const cases = [
      [1920, 1080, 'en', 'light'], [1440, 900, 'en', 'light'],
      [1366, 768, 'en', 'light'], [1366, 768, 'tr', 'light'],
      [861, 600, 'en', 'light'], [390, 844, 'en', 'light'],
    ];
    if (shots) cases.push([1440, 900, 'en', 'dark'], [1366, 768, 'en', 'dark']);
    const accounts = {
      en: await demoAccount(client(server.url), { today: now, lang: 'en' }),
      tr: await demoAccount(client(server.url), { today: now, lang: 'tr' }),
    };

    for (const [width, height, lang, theme] of cases) {
      const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
      try {
        await context.addCookies([{ name: 'sc_session', value: accounts[lang].cookie.split('=')[1], url: server.url }]);
        await context.addInitScript(({ lang, theme }) => {
          localStorage.setItem('sc-lang', lang);
          localStorage.setItem('sc-theme', theme);
        }, { lang, theme });
        const page = await context.newPage();
        for (const [name, path, selector] of screens) {
          const label = `${name} ${width}x${height} ${lang} ${theme}`;
          await page.goto(server.url + path);
          await page.locator(selector).waitFor();
          await page.waitForLoadState('networkidle');
          await page.evaluate(() => document.fonts.ready.then(() => {}));
          const layout = await page.locator(selector).evaluate(content => {
            const root = document.documentElement;
            const panels = [...content.querySelectorAll('.panel')];
            const names = elements => elements.map(el => el.getAttribute('aria-labelledby') || el.className);
            const clipped = [...content.parentElement.querySelectorAll('h1,h2,h3,button,label,p')].filter(el =>
              el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 &&
              /^(hidden|clip)$/.test(getComputedStyle(el).overflowX));
            const overflowing = panels.filter(panel => {
              const { overflowX, overflowY } = getComputedStyle(panel);
              return (panel.scrollWidth > panel.clientWidth + 1 && !/^(auto|scroll)$/.test(overflowX)) ||
                (panel.scrollHeight > panel.clientHeight + 1 && !/^(auto|scroll)$/.test(overflowY));
            });
            return {
              width: root.scrollWidth - innerWidth,
              height: root.scrollHeight - innerHeight,
              bottom: content.getBoundingClientRect().bottom - (innerHeight - 32),
              panelBottom: Math.max(content.getBoundingClientRect().bottom, ...panels
                .filter(panel => !panel.closest('.agenda-list, .year-quarters'))
                .map(panel => panel.getBoundingClientRect().bottom)) - (innerHeight - 32),
              lang: root.lang,
              theme: root.dataset.theme,
              clipped: names(clipped),
              overflowing: names(overflowing),
            };
          });
          assert.ok(layout.lang.startsWith(lang), `${label}: resolved language ${layout.lang}`);
          assert.equal(layout.theme, theme, label);
          assert.ok(layout.width <= 1, `${label}: horizontal document overflow ${layout.width}px`);
          // the review and the metrics fit one window only where it is tall enough to show their cards whole
          if (width > 860 && (height >= 940 || !['review', 'metrics'].includes(name))) {
            assert.equal(layout.height, 0, `${label}: vertical document overflow ${layout.height}px`);
            assert.ok(Math.abs(layout.bottom) <= 1, `${label}: content bottom offset ${layout.bottom}px`);
            assert.ok(layout.panelBottom <= 1, `${label}: panel bottom offset ${layout.panelBottom}px`);
            assert.deepEqual(layout.overflowing, [], `${label}: overflowing panels`);
            assert.deepEqual(layout.clipped, [], `${label}: clipped text`);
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
