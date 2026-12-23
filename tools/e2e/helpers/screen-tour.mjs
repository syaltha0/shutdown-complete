import { launch } from '../../lib/browser.mjs';
import { demoAccount, weekOf } from '../../lib/demo.mjs';
import { client, startServer } from '../../lib/server.mjs';

export const date = '2026-11-18';
const week = weekOf(date);
const routes = [
  '/', '/day/' + date, '/week/' + week, '/plan/' + week, '/review/' + week,
  '/month/2026-11', '/quarter/2026-Q4', '/year/2026', '/agenda/' + date,
  '/focus', '/tasks', '/habits/2026-11', '/habits/2026-11?view=month', '/habits/2026-11?view=chain',
  '/metrics', '/shutdown/' + date, '/templates', '/search', '/countdown',
  '/boards', '/board/legacy', '/project/project', '/project/project/board',
  '/grades', '/time', '/routines', '/values/' + week, '/bills',
  '/personalize', '/settings', '/settings/account', '/settings/server',
];

export const controls = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [tabindex], [contenteditable=true]';

export async function tour(viewport, languages, visit) {
  const server = await startServer();
  let browser;
  try {
    browser = await launch();
    const api = await demoAccount(client(server.url), { today: new Date(date + 'T12:00:00'), history: 10 });
    const settings = (await api.get('settings')).value;
    const day = (await api.get('day:' + date)).value;
    day.columns[0].blocks.push(
      { id: 'short-first', start: 840, end: 855, label: 'First short block', kind: 'deep', note: '' },
      { id: 'short-second', start: 855, end: 870, label: 'Second short block', kind: 'deep', note: '' },
    );
    await api.put('day:' + date, day);
    const created = date;
    const lists = [{ id: 'list', name: 'Work', cards: [{ id: 'card', title: 'Draft', description: '', labels: [], checklist: [], created: date }] }];
    await api.put('boards', {
      projects: [{ id: 'project', name: 'Project', created, boards: [{ id: 'board', name: 'Board', lists, created, labels: [] }] }],
      boards: [{ id: 'legacy', name: 'Legacy', lists, created, labels: [] }],
    });
    const { status, body: team } = await api.call('/api/teams', { name: 'Shared project' });
    if (status !== 200 || !team?.id) throw new Error('Could not create the team project');
    await api.put('team:' + team.id, {
      name: team.name, created, boards: [{ id: 'shared', name: 'Shared board', lists, created, labels: [] }],
    });
    const resetAccount = await demoAccount(client(server.url), {
      email: 'tour-password@example.test', today: new Date(date + 'T12:00:00'), history: 0,
    });
    const resetUser = (await resetAccount.call('/api/auth/state')).body.user;
    const demoPassword = 'Demo-password-1';
    const reset = await api.call('/api/admin/users/' + resetUser.id + '/reset-password', { current: demoPassword });
    if (reset.status !== 200) throw new Error('Could not prepare the required password change');
    const login = await resetAccount.call('/api/auth/login', { email: resetUser.email, password: demoPassword });
    if (login.status !== 200) throw new Error('Could not sign in for the required password change');

    for (const lang of languages) {
      await api.put('settings', {
        ...settings, lang, features: { grades: true, timeReport: true, routines: true, values: true, bills: true },
        values: [{ id: 'patience', name: 'Patience' }],
      });
      const context = await browser.newContext({ viewport, hasTouch: viewport.width === 360, reducedMotion: 'reduce', locale: lang });
      await context.route('**/tutorial/**/*.webm', request => request.abort());
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      await page.clock.setFixedTime(new Date(date + 'T12:00:00'));
      async function open(route, label = route) {
        await page.goto(server.url + route, { waitUntil: 'networkidle' });
        if (route === '/board/legacy') await page.waitForURL(url => !url.pathname.startsWith('/board/'));
        if (route === '/project/project') await page.waitForURL('**/project/project/board');
        await page.locator('main').waitFor();
        await page.evaluate(() => document.fonts.ready);
        if ((await page.locator('html').getAttribute('lang'))?.split('-')[0] !== lang) throw new Error('Language did not load: ' + lang + ' ' + route);
        const failed = page.locator('.screen-failed pre');
        if (await failed.count()) throw new Error(await failed.textContent());
        if (label !== route) await page.locator('#current').waitFor();
        await visit(page, label, lang);
      }
      for (const route of ['/login', '/register', '/forgot', '/reset', '/verify']) await open(route);
      await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
      for (const route of [...routes, `/team/${team.id}/shared`]) await open(route);
      await context.clearCookies();
      await context.addCookies([{ name: 'sc_session', value: resetAccount.cookie.split('=')[1], url: server.url }]);
      await open('/', '/ (required password change)');
      await context.close();
    }
  } finally {
    await browser?.close();
    server.stop();
  }
}
