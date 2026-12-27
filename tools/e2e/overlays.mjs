import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { openDb } from '../../server/src/db.mjs';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount, iso, weekOf, WORDS } from '../lib/demo.mjs';

function inspectSurface(surface) {
  const visible = el => el.getClientRects().length && getComputedStyle(el).visibility === 'visible';
  const describe = el => el.tagName.toLowerCase() + [...el.classList].map(name => '.' + name).join('.');
  const targets = [];
  const colours = new Set();
  const coarse = matchMedia('(pointer: coarse)').matches;
  const palette = document.createElement('canvas').getContext('2d');
  const grayscale = new Set();
  const checkColour = (value, el, property) => {
    palette.fillStyle = '#000000';
    palette.fillStyle = value;
    const hex = palette.fillStyle;
    const srgb = hex.match(/^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/);
    const rgb = srgb ? [...srgb.slice(1, 4).map(n => Math.round(Number(n) * 255)), Number(srgb[4] ?? 1)] : hex.startsWith('#')
      ? hex.slice(1).match(/../g).map(channel => parseInt(channel, 16))
      : hex.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/)?.slice(1).map(Number);
    if (!rgb || rgb[3] === 0 || rgb[0] === rgb[1] && rgb[1] === rgb[2]
      || rgb[0] === 29 && rgb[1] === 95 && rgb[2] === 191 || rgb[0] === 91 && rgb[1] === 147 && rgb[2] === 239) return; // the data hue, light and dark
    if ((surface.matches('.confirm-dialog') && el.closest('.overlay-footer button.danger')
      || el.closest('button.permanent-delete'))
      && rgb[0] > rgb[1] && rgb[0] > rgb[2]) return;
    if (el.closest('.focus-config') && (
      property === 'backgroundColor' && el.matches('.fc-cycle-bar i:is(.phase-short, .phase-long)')
      || property === 'backgroundColor::before' && el.matches('.fc-cycle-key li:is(.phase-short, .phase-long)')
    )) {
      palette.fillStyle = getComputedStyle(el).getPropertyValue('--phase-color').trim();
      if (palette.fillStyle === hex) return;
    }
    if (property === 'backgroundColor' && el.matches('.tk-tint')) return; // the colours a task list can be given
    if (el.closest('.focus-room .room-ring') && el.matches('.ring-fill')) return; // the focus phase colours (user rule)
    colours.add(`${describe(el)} ${property}=${value}`);
  };
  for (const el of [surface, ...surface.querySelectorAll('*')].filter(visible)) {
    const toggle = 'input:is([type=checkbox], [type=radio])';
    const control = el.matches('button, a[href], summary, input:not([type=hidden]), select, textarea, [role=button], [role=option], [contenteditable=true]');
    const largeEnough = element => {
      const { width, height } = element.getBoundingClientRect();
      return width >= 44 && height >= 44;
    };
    const hitTargets = el.matches(toggle) ? [el, ...el.labels] : [el];
    if (coarse && control && !hitTargets.some(largeEnough)) {
      const { width, height } = el.getBoundingClientRect();
      targets.push(`${describe(el)} ${width.toFixed(1)}×${height.toFixed(1)}`);
    }
    if (grayscale.has(el.parentElement) || getComputedStyle(el).filter === 'grayscale(1)') {
      grayscale.add(el);
      continue;
    }
    for (const pseudo of ['', '::before', '::after', ...(el.matches('dialog:modal') ? ['::backdrop'] : [])]) {
      const style = getComputedStyle(el, pseudo || null);
      if (pseudo && pseudo !== '::backdrop' && ['none', 'normal'].includes(style.content)) continue;
      const properties = ['color', 'backgroundColor', 'outlineColor', 'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor', 'fill', 'stroke', 'accentColor'];
      for (const property of properties) checkColour(style[property], el, property + pseudo);
      for (const property of ['backgroundImage', 'boxShadow', 'textShadow']) {
        for (const value of style[property]?.match(/(?:rgba?|color)\([^)]+\)/g) ?? []) checkColour(value, el, property + pseudo);
      }
    }
  }
  return { targets: [...new Set(targets)], colours: [...colours] };
}

async function checkBackdrop(page, surface) {
  const backdrop = await surface.evaluate(el => {
    if (!el.matches('dialog:modal') && !el.closest('[aria-modal=true]')) return null;
    if (el.closest('.room-task-drawer')) return null; // Nested nonmodal drawer.
    const { left, top, right, bottom } = el.getBoundingClientRect();
    return [[1, 1], [innerWidth - 2, 1], [1, innerHeight - 2], [innerWidth - 2, innerHeight - 2]]
      .find(([x, y]) => x < left || x > right || y < top || y > bottom) ?? [];
  });
  if (!backdrop?.length) return; // A full-viewport modal has no exposed backdrop.
  const opener = await page.evaluateHandle(() => window.overlayOpener);
  const [x, y] = backdrop;
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await page.evaluate(el => { window.overlayOpener = el; }, opener);
  await opener.dispose();
  assert(await surface.isVisible(), 'backdrop click dismissed the modal');
}

async function focused(locator) {
  assert(await locator.evaluate(el => el === document.activeElement), 'expected focus on ' + locator);
}

async function inertBackground(background) {
  assert(await background.evaluate(el => {
    el.focus();
    return document.activeElement !== el && getComputedStyle(document.documentElement).overflowY === 'hidden';
  }), 'background accepts focus or can scroll');
}

async function closeWithEscape(page, surface, opener) {
  await page.keyboard.press('Escape');
  await surface.waitFor({ state: 'hidden' });
  if (opener) await focused(opener);
}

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
    const exam = {
      ...countdown, id: 'planned-exam', name: 'Planned exam', subject: 'Research', topics: ['Methods'],
      review: 3, daily: 60, session: 30, days: [0, 1, 2, 3, 4, 5, 6], from: 540, to: 1020,
    };
    await api.put('settings', {...settings, setupDone:true, metrics:settings.metrics.map(m=>({...m,trackAsHabit:true})), countdowns:[countdown], exams:[exam]});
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
  const slowPhoneCases = new Set(['calendar-event', 'month-exceptions', 'focus-block', 'schedule-import', 'schedule-import-preview']);
  const decline = p => p.locator('[aria-labelledby="s-waiting"] .session-row').filter({ hasText: 'pending@overlay.test' }).getByRole('button', { name: 'Decline', exact: true });
  const openAction = async (p, selector) => {
    // The day heading renders before the document and its planning actions.
    await p.locator('.day-actions-menu').waitFor();
    const toggle = p.locator('.day-actions-toggle');
    if (await toggle.isVisible()) await toggle.click();
    await click(p, `${selector}:visible`);
  };
  const startTriage = 'button:text-matches("go through inbox|sırayla işle","i")';
  const importSchedule = 'section[aria-labelledby="s-sched"] button[aria-label]:text-matches("^Import$|^İçe aktar$","i")';
  const cases = [
   ['sync-details', day, async page => {
     await page.locator('.notes-area').waitFor();
     await page.context().setOffline(true);
     await page.locator('.notes-area').fill('Queued overlay check');
     await click(page, '.offline-queue .sync-details-trigger');
   }, 'dialog.sync-details[open]'],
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
   ['block',day,p=>openAction(p,'.day-actions-list .primary'),'dialog.block-editor-sheet[open]'],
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
     const row = page.locator('.plan-goals .check-row').first();
     await row.hover();
     await row.locator('.row-tools .link-wrap > button').last().click();
   }, '.link-pop'],
   ['month-exceptions','/month/'+date.slice(0,7),'button.card-link:text-matches("days? off|tatil|izin","i")','.exception-pop'],
   ['shutdown','/shutdown/'+date,'button:text-is("Schedule shutdown, complete"),button:text-is("Kapanış tamamlandı, günü kapat")','.shutdown-confirm[open]'],
   ['overview-add','/','button.b-today-add, button.b-round-action','.quick-capture'],
   ['card-labels',board,async p=>{await click(p,'.kb-card[data-card="audit-card"]');await click(p,'.kc-side .kb-pop-wrap > button');},'.kc-side-pop'],
   ['focus-config','/focus','.focus-config-anchor > button','.focus-panel[role=dialog]'],
   ['focus-block','/focus','.bp-chip[aria-haspopup]','.bp-sheet'],
   ['focus-skip', '/focus', async (page, lang) => {
     await page.locator('.focus-secondary').getByRole('button', { name: lang === 'tr' ? 'Atla' : 'Skip', exact: true }).click();
   }, '.focus-card-body .skip-choice'],
   ['focus-room','/focus','.focus-room-btn','.focus-room'],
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
   ['schedule-import', '/settings/day#s-sched', importSchedule, 'dialog.sched-import[open]'],
   ['schedule-import-preview', '/settings/day#s-sched', async page => {
     await click(page, importSchedule);
     const dialog = page.locator('dialog.sched-import[open]');
     await dialog.locator('[role="group"] > button').nth(1).click();
     await dialog.locator('.sched-text').fill(Array.from({ length: 30 }, (_, i) => 'Mon 09:00-10:00 Lesson ' + (i + 1)).join('\n'));
     await dialog.locator('.sched-slots li').nth(29).waitFor();
     await page.locator(importSchedule).first().evaluate(el => { window.overlayOpener = el; });
   }, 'dialog.sched-import[open]'],
   ['app-passwords-confirm', '/settings/account', async (page, lang) => {
     const label = lang === 'tr' ? 'Tüm uygulama şifrelerini iptal et' : 'Revoke all app passwords';
     await page.getByRole('button', { name: label, exact: true }).click();
   }, '.confirm-dialog'],
   ['settings-search','/settings',async p=>{const t=p.locator('.settings-search-trigger');if(await t.isVisible())await t.click();await p.locator('.settings-search input').fill('a');await p.locator('.settings-search input').press('ArrowDown');},'.settings-search-results'],
   ['settings-actions', '/settings/data#s-getting-started', '[aria-labelledby="s-getting-started"] .set-menu > button', '[aria-labelledby="s-getting-started"] .kb-pop'],
   ['settings-reset', '/settings/data#s-reset-settings', '#s-reset-settings button', '.confirm-dialog'],
   ['admin-actions', '/settings/server#server-users', '.user-actions > button', '.user-actions .kb-pop'],
   ['admin-decline', '/settings/server#server-signups', async page => { await decline(page).click(); }, '.confirm-dialog'],
   ['day-copy',day,async()=>{},'.day-tasks','desktop'],
  ];
  const keyboardCases = [
    ['room-escape-stack', '/focus', async page => {
      const opener = page.locator('.focus-room-btn');
      await opener.click();
      const room = page.locator('.focus-room');
      const start = room.locator('.room-controls .primary');
      await focused(start);
      await page.keyboard.press('Control+k');
      const palette = page.locator('dialog.command-palette[open]');
      await focused(palette.getByRole('combobox'));
      await closeWithEscape(page, palette, start);
      await inertBackground(opener);
      await closeWithEscape(page, room, opener);
      assert.equal(await page.locator('html').evaluate(el => getComputedStyle(el).overflowY), 'visible');
    }],
    ['tour-modality', day, async (page, lang) => {
      const account = accounts[lang];
      const settings = (await account.get('settings')).value;
      await account.put('settings', { ...settings, tourDone: false });
      await page.reload();
      try {
        const tour = page.locator('.tour');
        const background = page.locator('main button:visible').first();
        await focused(tour.locator('.tour-card'));
        await inertBackground(background);
        await page.keyboard.press('Control+k');
        await closeWithEscape(page, page.locator('dialog.command-palette[open]'), tour.locator('.tour-card'));
        await inertBackground(background);
        const saved = page.waitForResponse(res => res.url() === server.url + '/api/doc/settings'
          && res.request().method() === 'PUT' && res.ok());
        await Promise.all([saved, closeWithEscape(page, tour)]);
      } finally {
        const current = (await account.get('settings')).value;
        if (!current.tourDone) await account.put('settings', { ...current, tourDone: true });
      }
    }],
    ['focus-room-tasks', '/focus', async page => {
      await click(page, '.focus-room-btn');
      const toggle = page.locator('.room-task-tab');
      const drawer = page.locator('.room-task-drawer');
      const roomControls = page.locator('.room-controls button').first();
      await focused(roomControls);
      await toggle.focus();
      await page.keyboard.press('Space');
      assert.equal(await toggle.getAttribute('aria-controls'), await drawer.getAttribute('id'));
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
      await focused(toggle);
      await closeWithEscape(page, page.locator('.room-tasks.open'), toggle);
      await page.keyboard.press('Space');
      await page.keyboard.press('Tab');
      assert(await drawer.evaluate(el => el.contains(document.activeElement)), 'Tab did not enter the drawer');
      const submit = drawer.locator('button[type=submit]');
      await submit.focus();
      await page.keyboard.press('Control+k');
      await closeWithEscape(page, page.locator('dialog.command-palette[open]'), submit);
      await page.keyboard.press('Tab');
      await focused(roomControls);
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
        await toggle.hover();
        await page.locator('.room-tasks.open').waitFor();
        await closeWithEscape(page, page.locator('.room-tasks.open'), roomControls);
      }
      await closeWithEscape(page, page.locator('.focus-room'), page.locator('.focus-room-btn'));
    }],
    ['day-template-keyboard', day, async page => {
      const opener = page.locator('.tpl-btn:visible');
      const guide = page.locator('.plan-guide summary');
      if (!(await opener.isVisible()) && await guide.isVisible()) await guide.click();
      await opener.click();
      const sheet = page.locator('dialog[open]:has(.tpl-list)');
      await focused(sheet.locator('#tp-name'));
      await sheet.locator('.tpl-row button').first().press('Enter');
      await focused(sheet.locator('.overlay-header h2'));
      await page.keyboard.press('Shift+Tab');
      await focused(sheet.locator('.overlay-footer button:enabled').last());
      await closeWithEscape(page, sheet, opener);
    }],
    ['board-menu-template', board, async page => {
      const opener = page.locator('.kb-bar-end button.kb-bar-btn');
      await opener.click();
      await page.locator('.kb-bar-end .kb-pop button:has(svg)').nth(1).press('Enter');
      const sheet = page.locator('dialog.kt-sheet[open]');
      await focused(sheet.locator('#kt-name'));
      await closeWithEscape(page, sheet, opener);
      const add = page.locator('.kb-tab.add');
      await add.click();
      const parent = page.locator('dialog.kb-board-sheet[open]');
      const make = parent.locator('.kb-tpl-make');
      await make.press('Enter');
      await closeWithEscape(page, sheet, make);
      await closeWithEscape(page, parent, add);
    }],
    ['nested-habit-confirmation', '/habits', async page => {
      const opener = page.locator('.hv-disclosure').first();
      await opener.click();
      const drawer = page.locator('dialog.hv-drawer[open]');
      const remove = drawer.locator('.hv-actions button').last();
      await remove.press('Enter');
      const confirm = page.locator('dialog.confirm-dialog[open]');
      await focused(confirm.locator('.overlay-footer button').first());
      await inertBackground(remove);
      await closeWithEscape(page, confirm, remove);
      await inertBackground(opener);
      await closeWithEscape(page, drawer, opener);
    }],
    ['edit-form-focus', '/countdown', async page => {
      const countdownEdit = page.locator('.cd-card').filter({ hasText: countdown.name }).locator('button.ghost');
      await countdownEdit.press('Enter');
      const countdownSheet = page.locator('dialog.cd-dialog[open]');
      await focused(countdownSheet.locator('#cd-name'));
      await closeWithEscape(page, countdownSheet, countdownEdit);
      await page.goto(server.url + '/month/' + countdown.date.slice(0, 7));
      const examEdit = page.locator('.exam-row').filter({ hasText: 'Planned exam' }).locator('button.card-link');
      await examEdit.press('Enter');
      const examSheet = page.locator('dialog.exam-sheet[open]');
      await focused(examSheet.locator('#ex-name'));
      await closeWithEscape(page, examSheet, examEdit);
    }],
  ];
  const initialField = {
    block: '#be-label', revise: '#rv-at', 'project-form': '#kp-name', countdown: '#cd-name',
    exam: '#ex-name', 'schedule-import': 'input[type=file]', confirm: '.overlay-footer button:first-child',
  };
  const screenshotDir = process.env.OVERLAY_SHOTS;
  if (screenshotDir) await mkdir(screenshotDir, { recursive: true });
  browser = await launch({args:['--mute-audio']});
  const combinations = [ [390,844], [1366,768], [1440,900] ].flatMap(([width,height])=>['light','dark'].flatMap(theme=>['en','tr'].map(lang=>({width,height,theme,lang}))));
  const args = process.argv.slice(2);
  const keyboardOnly = args.includes('--keyboard');
  const requested = args.filter(arg => arg !== '--keyboard');
  const failures = [];
  let checked = 0;
  const viewport = Number(process.env.OVERLAY_WIDTH) || null;
  for (const { width, height, theme, lang } of combinations) {
    if (viewport && width !== viewport || keyboardOnly && width === 1440) continue;
    const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme,
      reducedMotion: 'reduce', locale: lang === 'tr' ? 'tr-TR' : 'en-US', isMobile: width === 390, hasTouch: width === 390 });
    try {
      await context.addInitScript(({ theme, lang }) => {
        for (const [key, value] of Object.entries({ theme, lang, motion: 'reduce' })) localStorage.setItem('sc-' + key, value);
      }, { theme, lang });
      const cookie = api => ({ name: 'sc_session', value: api.cookie.slice('sc_session='.length), url: server.url });
      const page = await context.newPage();
      const nativeDialogs = [];
      page.on('dialog', async dialog => {
        nativeDialogs.push(dialog.type());
        await dialog.dismiss();
      });
      if (process.env.OVERLAY_DETAILS) page.on('pageerror', error => console.error(error.stack));
      if (width !== 1440 && (!requested.length || keyboardOnly)) {
        page.setDefaultTimeout(8000);
        for (const [id, path, run] of keyboardCases) {
          if (requested.length && !requested.includes(id)) continue;
          await context.addCookies([cookie(accounts[lang])]);
          await page.goto(server.url + path);
          try {
            await run(page, lang);
            console.log(`PASS ${id} ${width}x${height} ${theme}/${lang}`);
            checked++;
          } catch (error) {
            const failure = `${id} ${width}x${height} ${theme}/${lang} ${error.message.split('\n')[0]}`;
            failures.push(failure);
            console.error(failure);
            if (process.env.OVERLAY_DETAILS) {
              console.error(error.message);
              console.error(new URL(page.url()).pathname, (await page.locator('body').innerText().catch(() => '')).slice(0, 400));
            }
          }
        }
      }
      for (const [id, path, trigger, selector, scope] of cases) {
        if (keyboardOnly && !initialField[id] || requested.length && !requested.includes(id)) continue;
        if (scope === 'phone' && width !== 390 || scope === 'desktop' && width === 390) continue;
        if (['admin-actions', 'admin-decline'].includes(id) && lang !== 'en') continue; // The first demo account is the server administrator.
        const slowPhoneCase = width === 390 && slowPhoneCases.has(id);
        page.setDefaultTimeout(slowPhoneCase ? 15000 : 8000);
        nativeDialogs.length = 0;
        let declinePath, declineRequests = 0;
        const trackDecline = request => {
          if (request.method() === 'DELETE' && new URL(request.url()).pathname === declinePath) declineRequests++;
        };
        try {
          const account = accounts[lang];
          if (id === 'admin-decline') {
            const db = openDb(join(server.dir, 'planner.db'));
            try {
              const pending = db.users.create({ email: 'pending@overlay.test', name: 'Pending sign-up', password: 'unused', approved: false });
              declinePath = '/api/admin/users/' + pending.id;
            } finally {
              db.close();
            }
            page.on('request', trackDecline);
          }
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
          if (id === 'focus-block' || id === 'focus-skip' || id === 'focus-room') {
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
          const destination = new URL(typeof path === 'function' ? path(lang) : path, server.url);
          const current = new URL(page.url());
          if (destination.pathname === current.pathname && destination.search === current.search
            && destination.hash !== current.hash) {
            // A fragment-only navigation would keep the previous screen's server data and overlay state.
            await page.goto('about:blank');
          }
          await page.goto(destination.href);
          await page.locator('main h1').first().waitFor();
          if (id === 'focus-block') await page.locator('.focus-setup button[type=submit]:enabled').waitFor();
          await page.evaluate(() => document.fonts.ready);
          // what a month loads after its title makes the page longer and moves it under the opened panel
          if (id === 'month-exceptions') await page.evaluate(async () => {
            const root = document.scrollingElement, until = performance.now() + 5000;
            for (let last = -1, still = 0; still < 20 && performance.now() < until; last = root.scrollHeight) {
              await new Promise(requestAnimationFrame);
              still = root.scrollHeight === last ? still + 1 : 0;
            }
          });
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
          assert.deepEqual(nativeDialogs, [], 'opened a browser-native dialog');

          const surface = page.locator(selector).filter({ visible: true }).first();
          await surface.waitFor();
          if (initialField[id]) await focused(surface.locator(initialField[id]).first());
          if (width === 390 && ['block', 'revise'].includes(id)) {
            await page.locator('.day-actions-toggle').evaluate(el => { window.overlayOpener = el; });
          }
          if (keyboardOnly) {
            await closeWithEscape(page, surface);
            // focus can come back a task after the close on a busy machine: wait up to 2 s instead of reading it at once
            assert(await page.waitForFunction(() => window.overlayOpener === document.activeElement, null, { timeout: 2000 }).then(() => true, () => false), 'focus did not return to opener');
            console.log(`PASS ${id} ${width}x${height} ${theme}/${lang}`);
            checked++;
            continue;
          }
          await page.evaluate(() => document.fonts.ready);
          if (slowPhoneCase) {
            // A visible surface may still be getting positioned by ResizeObserver or the mobile viewport.
            await page.waitForFunction(selector => [...document.querySelectorAll(selector)].some(el => {
              const r = el.getBoundingClientRect();
              return r.width > 0 && r.height > 0 && r.left >= -1 && r.top >= -1
                && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 && el.contains(document.activeElement);
            }), selector);
          }
          if (id !== 'day-copy') {
            const { targets, colours } = await surface.evaluate(inspectSurface);
            assert(!(targets.length || colours.length), [...targets, ...colours].join('; '));
          }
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
          // the desktop task detail is a nonmodal side panel (dialogs audit D04): Tab may leave it
          const nonmodal = id === 'task-drawer' && width >= 1024;
          for (const key of id === 'settings-search' || nonmodal ? [] : ['Shift+Tab', 'Tab', 'Tab']) {
            await page.keyboard.press(key);
            assert(await surface.evaluate(el => el.contains(document.activeElement)), `focus left the overlay on ${key}`);
          }
          await checkBackdrop(page, surface);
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
          if (!['tour', 'settings-search'].includes(id)) assert(await page.waitForFunction(() => !window.overlayOpener?.isConnected
            || document.activeElement === window.overlayOpener, null, { timeout: 2000 }).then(() => true, () => false), 'focus did not return to opener');
          if (id === 'admin-decline') {
            assert.equal(declineRequests, 0, 'Escape sent a decline request');
            await decline(page).click();
            await surface.waitFor();
            const response = page.waitForResponse(res => res.request().method() === 'DELETE' && new URL(res.url()).pathname === declinePath);
            await surface.locator('.overlay-footer').getByRole('button', { name: 'Decline', exact: true }).click();
            assert.equal((await response).status(), 200);
            await decline(page).waitFor({ state: 'detached' });
            assert.equal(declineRequests, 1);
          }
          assert.deepEqual(nativeDialogs, [], 'opened a browser-native dialog');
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
          if (id === 'sync-details') await context.setOffline(false);
          if (declinePath) {
            page.off('request', trackDecline);
            await accounts[lang].call(declinePath, undefined, 'DELETE');
          }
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
