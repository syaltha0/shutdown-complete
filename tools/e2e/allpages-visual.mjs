import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount, iso, weekOf } from '../lib/demo.mjs';

const output = process.env.TOGETHER_SHOTS ?? join(tmpdir(), 'allpages-tour');
await mkdir(output, { recursive: true });
const server = await startServer();
let browser;
const failures = [];

try {
  const now = new Date();
  const date = iso(now);
  const month = date.slice(0, 7);
  const year = now.getFullYear();
  const api = await demoAccount(client(server.url), { lang: 'tr', today: now });
  const settings = (await api.get('settings')).value;
  const exam = new Date(now);
  exam.setDate(exam.getDate() + 24);
  await api.put('settings', {
    ...settings,
    metrics: settings.metrics.map(metric => ({ ...metric, trackAsHabit: true })),
    countdowns: [{ id: 'visual-exam', name: 'Araştırma yöntemleri sınavı', date: iso(exam), kind: 'exam' }],
  });
  const inbox = (await api.get('inbox')).value ?? { items: [] };
  await api.put('inbox', {
    ...inbox,
    items: [{ id: 'visual-task', text: 'Saha çalışmasının sonuçlarını incele', done: false }],
    trash: [{ item: { id: 'visual-trash', text: 'Eski çalışma planını gözden geçir', done: false }, deletedAt: now.toISOString() }],
  });
  await api.put('boards', { projects: [{
    id: 'visual-project', name: 'Saha araştırması', description: 'Görüşme hazırlığı ve raporlama', created: date,
    boards: [{
      id: 'visual-board', name: 'Görüşmeler', created: date, labels: [],
      lists: [{ id: 'visual-list', name: 'Yapılacak', cards: [{
        id: 'visual-card', title: 'Görüşme sorularını hazırla', description: '', labels: [], checklist: [], created: now.toISOString(),
      }] }],
    }],
  }] });
  const welcome = await demoAccount(client(server.url), { lang: 'tr', email: 'welcome@kuzey.test', tourDone: false, history: 0 });
  const empty = await demoAccount(client(server.url), { lang: 'tr', email: 'empty@kuzey.test', history: 0 });

  const screens = [
    ['overview', '/'], ['day', '/day/' + date], ['week', '/week/' + weekOf(date)],
    ['month', '/month/' + month], ['quarter', `/quarter/${year}-Q${Math.floor(now.getMonth() / 3) + 1}`],
    ['year', '/year/' + year], ['tasks', '/tasks'], ['trash', '/tasks/trash', '.tk-trash-row'],
    ['trash-confirm', '/tasks/trash', '.confirm-dialog[open]', page => page.getByRole('button', { name: 'Çöpü boşalt' }).click()],
    ['boards', '/boards', '.kb-tile-link'], ['board', '/project/visual-project/visual-board', '.kb-card[data-card="visual-card"]'],
    ['focus', '/focus'], ['metrics', '/metrics'],
    ['shutdown', '/shutdown/' + date], ['search', '/search', '.history-empty'],
    ['search-results', '/search', '.history-link', page => page.getByRole('searchbox').fill('geçiş maliyeti')],
    ['inbox', '/inbox/inbox'], ['countdown', '/countdown', '.cd-lead'],
    ['exam-planner', '/countdown', 'dialog.exam-sheet[open]', page => page.getByRole('button', { name: 'Hazırlan', exact: true }).click()],
    ['settings-planner', '/settings', '.settings-frame'],
    ['settings-account', '/settings/account', '.settings-tabs a[href="/settings/account"][aria-current="page"]'],
    ['settings-server', '/settings/server', '.settings-tabs a[href="/settings/server"][aria-current="page"]'],
  ];
  for (const layout of ['grid', 'list']) {
    for (const period of ['recent', 'month']) {
      const name = `habits-${layout}-${period}`;
      const path = '/habits' + (period === 'month' ? '?view=month' : '');
      const ready = `.hv-layout-${layout}.hv-view-${period} .hv-ledger[aria-busy="false"]`;
      const selectLayout = async page => {
        const button = page.locator('.hv-layout-toggle button').nth(layout === 'grid' ? 0 : 1);
        if (await button.getAttribute('aria-pressed') !== 'true') await button.click();
        await page.locator(ready).waitFor();
      };
      screens.push([name, path, ready, selectLayout]);
      screens.push([name + '-detail', path, '.hv-drawer-body', async page => {
        await selectLayout(page);
        await page.locator('#habit-deep .hv-disclosure').click();
      }]);
    }
  }

  browser = await launch();
  await Promise.all([[1920, 1080], [1440, 900], [390, 844]].map(async ([width, height]) => {
    for (const theme of ['light', 'dark']) {
      const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme, reducedMotion: 'reduce', locale: 'tr-TR' });
      try {
        await context.addInitScript(theme => {
          localStorage.setItem('sc-theme', theme);
          localStorage.setItem('sc-lang', 'tr');
          localStorage.setItem('sc-motion', 'reduce');
        }, theme);
        const page = await context.newPage();
        const capture = async ([name, path, ready = 'main.canvas h1', prepare]) => {
          const label = `${name}-${width}-${theme}`;
          try {
            if (path !== null) await page.goto(server.url + path);
            if (prepare) await prepare(page);
            await page.locator(ready).first().waitFor({ timeout: 6000 });
            if (ready !== '.auth-form h1') await page.waitForLoadState('networkidle');
            await page.waitForFunction(theme => document.documentElement.dataset.theme === theme &&
              document.documentElement.lang === 'tr-TR' &&
              !document.querySelector('.canvas [aria-busy="true"], .loading-screen'), theme, { timeout: 6000 });
            await page.evaluate(() => document.fonts.ready);
            if (name === 'login') await page.getByRole('button', { name: 'Geçiş anahtarıyla giriş yap' }).waitFor();
            if (ready === '.auth-form h1') {
              await page.waitForFunction(() => {
                const video = document.querySelector('.showcase video');
                return video?.readyState >= 2;
              });
              assert(await page.locator('.showcase video').evaluate(video => video.paused && video.currentTime === 0),
                'the auth tutorial stays on its first frame with reduced motion');
            }
            if (name === 'settings-account') await page.getByText('Geçiş anahtarları', { exact: true }).waitFor();
            if (name === 'trash-empty') assert.equal(await page.getByRole('button', { name: 'Çöpü boşalt' }).count(), 0);
            await page.mouse.move(0, 0);
            await page.screenshot({ path: join(output, label + '.png'), fullPage: true, animations: 'disabled' });
            const defects = await page.evaluate(() => {
              const problems = [];
              if (document.documentElement.scrollWidth > innerWidth + 1) {
                problems.push(`document is ${document.documentElement.scrollWidth}px wide`);
              }
              const content = document.querySelector('dialog[open]') ?? document.querySelector('.canvas, .auth, .welcome');
              const statusText = content?.querySelector('.title-row .sub');
              const neutral = color => {
                const [red, green, blue] = color.match(/\d+/g).map(Number);
                return red === green && green === blue;
              };
              const palette = getComputedStyle(document.documentElement);
              // dark theme uses a lighter tint of the same blue for contrast
              if (document.documentElement.dataset.theme !== 'dark' && palette.getPropertyValue('--hue').trim() !== '#1d5fbf') problems.push('data accent differs from #1d5fbf');
              if (content?.matches('.confirm-dialog')) {
                const button = content.querySelector('.btn.danger');
                const [red, green, blue] = button ? getComputedStyle(button).backgroundColor.match(/\d+/g).map(Number) : [0, 0, 0];
                if (red <= Math.max(green, blue)) problems.push('permanent deletion confirmation lacks the danger colour');
              }
              for (const badge of content?.querySelectorAll('.cd-kind') ?? []) {
                const style = getComputedStyle(badge);
                if (!neutral(style.color) || !neutral(style.backgroundColor)) problems.push('coloured countdown category');
              }
              if (statusText?.textContent.includes('geridesin') && [...statusText.querySelectorAll('*')].some(element => !neutral(getComputedStyle(element).color))) {
                problems.push('coloured metric status');
              }
              for (const element of content?.querySelectorAll('h1, h2, h3, button, label, p') ?? []) {
                if (!element.clientWidth || !element.clientHeight || element.closest('[aria-hidden="true"], .sr-only')) continue;
                const style = getComputedStyle(element);
                if (style.visibility !== 'visible' || style.textOverflow === 'ellipsis' || style.webkitLineClamp !== 'none') continue;
                if (element.scrollWidth > element.clientWidth + 2 && /hidden|clip/.test(style.overflowX) && element.textContent.trim()) {
                  problems.push(`clipped text: ${element.textContent.trim().slice(0, 100)}`);
                }
              }
              return problems;
            });
            if (defects.length) failures.push(label + ' ' + defects.join('; '));
            console.log((defects.length ? 'FAIL ' : 'PASS ') + label);
          } catch (error) {
            failures.push(label + ' ' + error.message.split('\n')[0]);
            console.error('FAIL ' + label, error.message);
          }
        };
        for (const [name, path] of [['login', '/login'], ['sign-up', '/register'], ['forgot', '/forgot'], ['reset', '/reset?token=visual-test']]) {
          await capture([name, path, '.auth-form h1']);
        }
        const signIn = account => context.addCookies([{ name: 'sc_session', value: account.cookie.slice('sc_session='.length), url: server.url }]);
        await signIn(welcome);
        await capture(['welcome', '/', '.welcome-step h1']);
        const welcomeNext = () => page.locator('.welcome-foot .btn.primary').click();
        await capture(['welcome-hours', null, '.welcome-hours', async () => {
          await page.locator('.uses .wtile').first().click();
          await welcomeNext();
        }]);
        await capture(['welcome-metrics', null, '#w-numbers', welcomeNext]);
        await signIn(api);
        for (const screen of screens) await capture(screen);
        await signIn(empty);
        await capture(['trash-empty', '/tasks/trash', '.tk-empty.empty']);
      } finally {
        await context.close();
      }
    }
  }));
  assert.deepEqual(failures, [], `Visual regression failures. Screenshots: ${output}`);
} finally {
  try {
    await browser?.close();
  } finally {
    await server.stop();
  }
}
