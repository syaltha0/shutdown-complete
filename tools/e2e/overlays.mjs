import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount, iso, weekOf, WORDS } from '../lib/demo.mjs';

const staticDir = process.env.OVERLAY_STATIC_DIR ?? process.env.OVERLAY_BASE_BUILD;
const server = await startServer(staticDir ? { env: { STATIC_DIR: resolve(staticDir) } } : undefined);
let browser;
try {
  const date = iso(new Date());
  const day = '/day/'+date;
  const board = '/project/audit-project/audit-board';
  const accounts = {};
  const teams = {};
  const countdown = { id: 'exam', name: 'Research methods', date: iso(new Date(Date.now() + 86400000 * 24)), time: null, kind: 'exam' };
  for (const lang of ['en','tr']) {
    const api = await demoAccount(client(server.url), {lang,email:lang+'@overlay.test',history:5});
    const settings = (await api.get('settings')).value;
    await api.put('settings', {...settings, setupDone:true, metrics:settings.metrics.map(m=>({...m,trackAsHabit:true})), countdowns:[countdown]});
    const inbox = (await api.get('inbox')).value ?? {};
    await api.put('inbox', {...inbox, lists:[{id:'audit-tasks',name:'Research tasks'}],items:[{id:'audit-task',text:'Book flights for the workshop',done:false},{id:'deferred-task',text:'Review the manuscript',list:'audit-tasks',done:false,due:date,deferCount:3}],trash:[{item:{id:'trash',text:'Old task',done:false},deletedAt:new Date().toISOString()}]});
    await api.put('boards', {
      templates: [{ id: 'audit-template', name: 'Fieldwork', lists: [{ name: 'To do' }], labels: [] }],
      projects: [{
        id: 'audit-project', name: 'Research', created: date,
        boards: [{
          id: 'audit-board', name: 'Planning', created: date, labels: [],
          lists: [{
            id: 'audit-list', name: 'To do',
            cards: [{ id: 'audit-card', title: 'Prepare the interview', description: '', labels: [], checklist: [], created: date }],
          }],
        }],
      }],
    });
    const team = await api.call('/api/teams', { name: 'Research collaborators', description: '' });
    assert.equal(team.status, 200, 'team fixture failed');
    teams[lang] = team.body.id;
    accounts[lang]=api;
  }
  const welcome = await demoAccount(client(server.url), {email:'tour@overlay.test',tourDone:false});
  const welcomeSettings = (await welcome.get('settings')).value;
  const click = async (p,s)=>p.locator(s).first().click();
  const openAction = async (p,s) => {
    const toggle = p.locator('.day-actions-toggle');
    if (await toggle.isVisible()) await toggle.click();
    await click(p, s.split(',').map(selector => selector.trim() + ':visible').join(','));
  };
  const startTriage = 'button:text-matches("go through inbox|sırayla işle","i")';
  const importSchedule = 'button[aria-label]:text-matches("^Import$|^İçe aktar$","i")';
  const cases = [
   ['palette','/','Control+k','.command-palette'],
   ['keys','/','?','.keys-sheet[open]'],
   ['capture','/','.tabbar button[aria-label]','.quick-capture','phone'],
   ['more','/','.tabbar button[aria-expanded]','.more-card','phone'],
   ['confirm','/tasks/trash','.tk-trash-actions button','.confirm-dialog'],
   ['tools','/tasks','.tk-tools summary','.tk-tools-body'],
   ['task-menu','/tasks','.tk-list-menu','.kb-pop','desktop'],
   ['task-templates','/tasks','button:text-is("Task templates"),button:text-is("Görev şablonları")','.tk-template-dialog'],
   ['task-template-save', '/tasks', async (page, lang) => {
     const label = lang === 'tr' ? 'Seç' : 'Select';
     await page.getByRole('button', { name: label, exact: true }).click();
     await click(page, '.tk-open');
     await page.getByRole('button', { name: /^(Save as template|Şablon olarak kaydet)$/i }).click();
   }, '.tk-template-dialog'],
   ['triage', '/inbox/inbox', startTriage, '.triage'],
   ...['date', 'list'].map((step, index) => ['triage-' + step, '/inbox/inbox', async page => {
     await click(page, startTriage);
     await page.locator('.triage-acts button').nth(2 + index).click();
     await page.locator('.triage-step').waitFor();
     await page.locator(startTriage).evaluate(el => { window.overlayOpener = el; });
   }, '.triage']),
   ['task-drawer','/tasks','.tk-open','.tk-detail'],
   ['task-deferral', '/tasks/audit-tasks', async page => {
     await click(page, '.tk-open');
     const due = page.locator('.tk-detail input[type="date"]').nth(1);
     await due.evaluate(el => { window.overlayOpener = el; });
     await due.fill('2099-12-01');
   }, '.task-deferral-dialog'],
   ['habits','/habits','.hv-disclosure','.hv-drawer[data-open=true]'],
   ['habit-menu','/habits','.hv-row-menu button','.hv-row-menu .kb-pop'],
   ['habit-entry', '/habits', async page => {
     await click(page, '.hv-row-menu > button');
     await click(page, '.hv-row-menu .set-menu-item');
   }, '.hv-pop-anchor .kb-pop:has(.hv-entry)'],
   ['habit-pause', '/habits', async page => {
     await click(page, '.hv-row-menu > button');
     await page.locator('.hv-row-menu .set-menu-item').nth(2).click();
   }, '.hv-pop-anchor .kb-pop:has(.hv-entry)'],
   ['habit-export','/habits',async p=>{await click(p,'.hv-page-menu button');await click(p,'.hv-page-menu .kb-pop button');},'.hv-pop-anchor .kb-pop'],
   ['project-menu','/boards','.kb-tile button[aria-expanded], .kb-tile-wrap button[aria-expanded]','.kb-pop'],
   ['board-template-menu', '/boards', '.kb-tpl-tile button[aria-expanded]', '.kb-tpl-tile .kb-pop'],
   ['project-form','/boards','button.kb-first-project','dialog[open]'],
   ['project-actions',board,'.kb-bar-btn[aria-expanded]:visible','.kb-pop'],
   ['project-members', lang => '/team/' + teams[lang], '.kb-members-btn', '.kb-people-pop'],
   ['board-menu',board,'.kb-bar-btn[aria-expanded]:visible >> nth=-1','.kb-pop'],
   ['new-board',board,'.kb-tab.add','dialog.kb-board-sheet[open]'],
   ['list-menu',board,'.kb-list-more','.kb-pop'],
   ['card',board,'.kb-card[data-card="audit-card"]','.kb-card-sheet[open]'],
   ['countdown','/countdown','.title-row button.primary','dialog.sheet[open]'],
   ['exam','/countdown','button:text-is("Prepare for it"), button:text-is("Hazırlan")','.exam-sheet[open]'],
   ['block',day,p=>openAction(p,'.day-actions-list .primary, .day-tools .primary'),'dialog.block-editor-sheet[open]'],
   ['revise',day,p=>openAction(p,'button[data-tour="revise"]'),'dialog[aria-labelledby="rv-title"][open]'],
   ['day-actions',day,'.day-actions-toggle','.day-actions-pop, .day-actions-menu[open] .day-actions-list','phone'],
   ['schedule-template',day,async p=>{const s=p.locator('.plan-guide summary');if(!(await p.locator('.tpl-btn').isVisible())&&await s.isVisible())await s.click();await click(p,'.tpl-btn');},'dialog[aria-labelledby="tp-title"][open]'],
   ['inbox-picker',day,'.inbox-pull','dialog[aria-labelledby="ip-title"][open]'],
   ['calendar-event', day, '.cal-event', '.cal-event-wrap .kb-pop'],
   ['parent-plan', day, async page => {
     const row = page.locator('.day-tasks .check-row.grabbable').nth(1);
     await row.hover();
     await row.locator('.row-tools .link-wrap > button').first().click();
   }, '.link-pop'],
   ['child-plan', '/week/' + weekOf(date), async page => {
     const row = page.locator('[aria-labelledby="wp-h"] .check-row').first();
     await row.hover();
     await row.locator('.row-tools .link-wrap > button').last().click();
   }, '.link-pop'],
   ['month-exceptions','/month/'+date.slice(0,7),'button.card-link:text-matches("days? off|tatil|izin","i")','.exception-pop'],
   ['shutdown','/shutdown/'+date,'button:text-is("Schedule shutdown, complete"),button:text-is("Kapanış tamamlandı, günü kapat")','.shutdown-confirm[open]'],
   ['overview-add','/','button.b-today-add, button.b-round-action','.quick-capture'],
   ['card-labels',board,async p=>{await click(p,'.kb-card[data-card="audit-card"]');await click(p,'.kc-side .kb-pop-wrap > button');},'.kc-side-pop'],
   ['focus-config','/focus','.focus-config-anchor > button','.focus-settings-view'],
   ['focus-block','/focus','.bp-chip[aria-haspopup]','.bp-sheet'],
   ['focus-skip', '/focus', async (page, lang) => {
     await page.locator('.focus-secondary').getByRole('button', { name: lang === 'tr' ? 'Atla' : 'Skip', exact: true }).click();
   }, '.focus-card-body .skip-choice'],
   ['focus-room','/focus','.focus-room-btn','.focus-room'],
   ['focus-room-tasks', '/focus', async page => {
     await click(page, '.focus-room-btn');
     const trigger = page.locator('.room-task-tab');
     await trigger.evaluate(el => { window.overlayOpener = el; });
     await trigger.press('Space');
     await page.waitForFunction(() => document.activeElement?.closest('.room-task-drawer'));
   }, '.room-tasks.open .room-task-drawer'],
   ['tour',day,async (p, lang) => {
     await welcome.put('settings', { ...welcomeSettings, lang, setupDone: true, tourDone: false });
     await p.context().addCookies([{ name: 'sc_session', value: welcome.cookie.slice('sc_session='.length), url: server.url }]);
     await p.reload();
   },'.tour-card'],
   ['tour-settings', '/settings/data#s-getting-started', async (page, lang) => {
     const row = page.locator('[aria-labelledby="s-getting-started"]');
     await row.locator('.set-menu > button').click();
     await row.getByRole('button', { name: lang === 'tr' ? 'Turu yeniden göster' : 'Show the tour again', exact: true }).click();
   }, '.tour-card'],
   ['calendar','/week/'+weekOf(date),'.calendar-view button','.calendar-menu'],
   ['board-template',board,async p=>{await click(p,'.kb-tab.add');await click(p,'dialog.kb-board-sheet button:text-matches("make a template|create a template|şablon oluştur","i")');},'dialog.kt-sheet[open]'],
   ['schedule-import', '/settings/day#s-repeat', importSchedule, 'dialog.sched-import[open]'],
   ['schedule-import-preview', '/settings/day#s-repeat', async page => {
     await click(page, importSchedule);
     await page.locator('.sched-import [role="group"] > button').nth(1).click();
     await page.locator('.sched-text').fill(Array.from({ length: 30 }, (_, i) => 'Mon 09:00-10:00 Lesson ' + (i + 1)).join('\n'));
     await page.locator('.sched-slots li').nth(29).waitFor();
     await page.locator(importSchedule).first().evaluate(el => { window.overlayOpener = el; });
   }, 'dialog.sched-import[open]'],
   ['app-passwords-confirm', '/settings/account', async (page, lang) => {
     const label = lang === 'tr' ? 'Tüm uygulama parolalarını iptal et' : 'Revoke all app passwords';
     await page.getByRole('button', { name: label, exact: true }).click();
   }, '.confirm-dialog'],
   ['settings-search','/settings',async p=>{const t=p.locator('.settings-search-trigger');if(await t.isVisible())await t.click();await p.locator('.settings-search input').fill('a');await p.locator('.settings-search input').press('ArrowDown');},'.settings-search-results'],
   ['settings-actions', '/settings/data#s-getting-started', '[aria-labelledby="s-getting-started"] .set-menu > button', '[aria-labelledby="s-getting-started"] .kb-pop'],
   ['admin-actions', '/settings/server#server-users', '.user-actions > button', '.user-actions .kb-pop'],
   ['day-copy',day,async()=>{},'.day-tasks','desktop'],
  ];
  const screenshotDir = process.env.OVERLAY_SHOTS;
  if (screenshotDir) await mkdir(screenshotDir, { recursive: true });
  browser = await launch({args:['--mute-audio']});
  const combinations = [ [390,844], [1366,768], [1440,900] ].flatMap(([width,height])=>['light','dark'].flatMap(theme=>['en','tr'].map(lang=>({width,height,theme,lang}))));
  const requested = process.argv.slice(2);
  const failures = [];
  let checked = 0;
  const viewport = Number(process.env.OVERLAY_WIDTH) || null;
  for (const { width, height, theme, lang } of combinations) {
    if (viewport && width !== viewport) continue;
    const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme,
      reducedMotion: 'reduce', locale: lang === 'tr' ? 'tr-TR' : 'en-US', isMobile: width === 390, hasTouch: width === 390 });
    try {
      await context.addInitScript(({ theme, lang }) => {
        for (const [key, value] of Object.entries({ theme, lang, motion: 'reduce' })) localStorage.setItem('sc-' + key, value);
      }, { theme, lang });
      const cookie = api => ({ name: 'sc_session', value: api.cookie.slice('sc_session='.length), url: server.url });
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      if (process.env.OVERLAY_DETAILS) page.on('pageerror', error => console.error(error.stack));
      for (const [id, path, trigger, selector, scope] of cases) {
        if (requested.length && !requested.includes(id)) continue;
        if (scope === 'phone' && width !== 390 || scope === 'desktop' && width === 390) continue;
        if (id === 'admin-actions' && lang !== 'en') continue; // The first demo account is the server administrator.
        try {
          const account = accounts[id === 'admin-actions' ? 'en' : lang];
          if (id === 'app-passwords-confirm') {
            const credential = await account.call('/api/account/app-passwords', { name: 'Overlay audit device' });
            assert.equal(credential.status, 200, 'app-password fixture failed');
          }
          if (id === 'shutdown') {
            const currentDay = (await account.get('day:' + date)).value;
            await account.put('day:' + date, { ...currentDay, shutdown: { done: false, at: null, steps: {} } });
          }
          if (id === 'calendar-event') {
            const settings = (await account.get('settings')).value;
            await page.route('**/api/calendar?*', route => route.fulfill({ json: {
              days: { [date]: [{ uid: 'audit-event', title: 'Research interview', start: 840, end: 870, allDay: false, cal: 'audit-calendar' }] },
              errors: [],
            } }));
            await account.put('settings', { ...settings, calendars: [{ id: 'audit-calendar', name: 'Research', url: 'https://example.invalid/schedule.ics' }] });
          }
          if (id === 'focus-skip' || id === 'focus-room') {
            const currentDay = (await account.get('day:' + date)).value;
            const active = id === 'focus-skip' ? {
              phase: 'focus', plannedMin: 25, label: '', blockId: null,
              startedAt: new Date(Date.now() - 5 * 60000).toISOString(),
              endsAt: new Date(Date.now() + 20 * 60000).toISOString(),
            } : null;
            await account.put('day:' + date, {
              ...currentDay, focus: { sessions: [], ...currentDay.focus, active },
            });
          }
          if (id === 'countdown' || id === 'exam') {
            const settings = (await account.get('settings')).value;
            await account.put('settings', { ...settings, countdowns: [countdown] });
          }
          await context.addCookies([cookie(account)]);
          await page.goto(server.url + (typeof path === 'function' ? path(lang) : path));
          await page.locator('main h1').first().waitFor();
          await page.evaluate(() => document.fonts.ready);
          await page.evaluate(() => {
            window.overlayOpener = document.activeElement;
            document.addEventListener('pointerdown', event => {
              window.overlayOpener = event.target.closest('button, a, summary, input, [tabindex]') ?? document.activeElement;
              window.overlayScrollTop = document.scrollingElement.scrollTop;
              window.overlayDocumentHeight = document.scrollingElement.scrollHeight;
            }, true);
            window.overlayScrollTop = document.scrollingElement.scrollTop;
            window.overlayDocumentHeight = document.scrollingElement.scrollHeight;
          });
          if (id !== 'tour') assert.equal(await page.locator('html').getAttribute('lang').then(x => x?.slice(0, 2)), lang);
          if (typeof trigger === 'function') await trigger(page, lang);
          else if (trigger === 'Control+k' || trigger === '?') await page.keyboard.press(trigger);
          else await click(page, trigger);

          const surface = page.locator(selector).filter({ visible: true }).first();
          await surface.waitFor();
          await page.evaluate(() => document.fonts.ready);
          if (screenshotDir && (theme === 'dark' && lang === 'tr' || width === 1366 && theme === 'light' && lang === 'en')) {
            await page.screenshot({ path: resolve(screenshotDir, `${id}-${width}-${theme}-${lang}.png`), animations: 'disabled' });
          }
          if (id === 'day-copy') {
            const task = surface.locator('textarea').filter({ hasText: WORDS[lang].task2 }).first();
            assert(await task.evaluate(el => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1), 'Day task text clips');
            checked++;
            continue;
          }
          const fit = await surface.evaluate(el => {
            const r = el.getBoundingClientRect();
            const shell = el.matches('.overlay-surface');
            const combo = document.querySelector('input[aria-controls="settings-search-results"]');
            const activeOption = combo === document.activeElement && el.contains(document.getElementById(combo.getAttribute('aria-activedescendant')));
            const inside = box => box.top >= r.top - 1 && box.bottom <= r.bottom + 1 && box.left >= r.left - 1 && box.right <= r.right + 1;
            const pinned = [...el.querySelectorAll(':scope > .overlay-header, :scope > .overlay-layout > .overlay-header, :scope > .overlay-layout > .overlay-footer')];
            const body = el.querySelector(':scope > .overlay-body, :scope > .overlay-layout > .overlay-body');
            return {
              bounds: [r.left, r.top, r.right, r.bottom],
              visible: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
              focus: el.contains(document.activeElement) || activeOption,
              pinned: !shell || pinned.every(node => inside(node.getBoundingClientRect())),
              scroll: !body || !body.getClientRects().length || inside(body.getBoundingClientRect()) && getComputedStyle(body).overflowY === 'auto',
              documentHeight: document.scrollingElement.scrollHeight,
              scrolled: document.scrollingElement.scrollTop > (window.overlayScrollTop ?? 0) + 1,
            };
          });
          assert(fit.visible, `outside viewport (${fit.bounds.join(', ')})`);
          assert(fit.focus, 'initial focus outside');
          assert(fit.pinned, 'header or footer clipped');
          assert(fit.scroll, 'outer shell scrolls');
          const content = await surface.evaluate(el => {
            const body = el.querySelector(':scope > .overlay-body, :scope > .overlay-layout > .overlay-body');
            const primary = el.querySelector('.overlay-footer .primary, .overlay-footer [type=submit], .overlay-footer .danger');
            const labels = [...el.querySelectorAll('.overlay-header h2, .overlay-footer button, .calendar-menu button')]
              .filter(label => label.getClientRects().length);
            const clipped = labels.find(label => label.scrollWidth > label.clientWidth + 1 || label.scrollHeight > label.clientHeight + 1);
            let pinned = true;
            if (body && body.scrollHeight > body.clientHeight + 1 && body.clientHeight > 0) {
              const old = body.scrollTop;
              const actionTop = primary?.getBoundingClientRect().top;
              body.scrollTop = body.scrollHeight;
              pinned = body.scrollTop > 0 && (!primary || primary.getBoundingClientRect().top === actionTop);
              body.scrollTop = old;
            }
            return { clipped: clipped?.textContent, pinned };
          });
          assert(!content.clipped, `clipped label: ${content.clipped}`);
          assert(content.pinned, 'body cannot scroll independently of the primary action');
          if (id !== 'settings-search') assert(!fit.scrolled, 'opening scrolled the document');
          for (const key of id === 'settings-search' ? [] : ['Shift+Tab', 'Tab', 'Tab']) {
            await page.keyboard.press(key);
            assert(await surface.evaluate(el => el.contains(document.activeElement)), `focus left the overlay on ${key}`);
          }
          await page.keyboard.press('Escape');
          if (id === 'triage-date' || id === 'triage-list') {
            await surface.locator('.triage-step').waitFor({ state: 'detached' });
            await page.keyboard.press('Escape');
          }
          await surface.waitFor({ state: 'hidden' });
          if (id === 'tour-settings') {
            const trigger = page.locator('[aria-labelledby="s-getting-started"] .set-menu > button');
            await trigger.waitFor();
            await page.waitForFunction(el => document.activeElement === el, await trigger.elementHandle());
          }
          const backgroundHeight = await page.evaluate(() => Math.max(innerHeight, window.overlayDocumentHeight ?? 0, document.scrollingElement.scrollHeight));
          if (id !== 'settings-search') assert(fit.documentHeight <= backgroundHeight + 1, 'overlay increased document height');
          if (!['tour', 'settings-search'].includes(id)) assert(await page.evaluate(() => !window.overlayOpener?.isConnected
            || document.activeElement === window.overlayOpener), 'focus did not return to opener');
          checked++;
        } catch (error) {
          const failure = `${id} ${width}x${height} ${theme}/${lang} ${error.message.split('\n')[0]}`;
          if (process.env.OVERLAY_DETAILS) {
            console.error(error.message);
            console.error(new URL(page.url()).pathname, (await page.locator('body').innerText().catch(() => '')).slice(0, 260));
          }
          failures.push(failure);
          console.error(failure);
        } finally {
          if (id === 'calendar-event') {
            const account = accounts[lang];
            const settings = (await account.get('settings')).value;
            await account.put('settings', { ...settings, calendars: [] });
            await page.unroute('**/api/calendar?*');
          }
        }
      }
    } finally {
      await context.close();
    }
  }
  assert.equal(failures.length, 0, `${checked} passed, ${failures.length} failed`);
  console.log(`${checked} overlay cases passed`);
} finally {
  await browser?.close();
  server.stop();
}
