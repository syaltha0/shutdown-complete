import { saveSettings } from '../lib/settings.mjs';
// Real UI actions against a disposable account; API reads verify saved effects.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount, iso, weekOf } from '../lib/demo.mjs';
const date = iso(new Date());
const future = new Date(); future.setDate(future.getDate()+7);
const next = iso(future);
const weeksAfter = (weeks) => {
  const day = new Date(future);
  day.setDate(day.getDate() + weeks * 7);
  return iso(day);
};
const ics = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Settings E2E//EN\r\nBEGIN:VEVENT\r\nUID:settings-e2e\r\nDTSTAMP:20260101T000000Z\r\nDTSTART:${next.replaceAll('-','')}T100000\r\nDTEND:${next.replaceAll('-','')}T110000\r\nSUMMARY:Local feed meeting\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
let feedTitle = 'Local feed meeting';
const feed = createServer((req,res)=>{res.writeHead(200,{'content-type':'text/calendar'});res.end(ics.replace('Local feed meeting', feedTitle));});
await new Promise(r=>feed.listen(0,'127.0.0.1',r));
const srv = await startServer({env:{CALENDAR_ALLOW_PRIVATE:'on'}});
const api = await demoAccount(client(srv.url),{lang:'en',history:0});
const browser = await launch();
const ctx = await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
await ctx.addCookies([{name:'sc_session',value:api.cookie.split('=')[1],url:srv.url}]);
const page=await ctx.newPage(); page.setDefaultTimeout(10000);
let passed=0;
const check=(name,ok)=>{assert.ok(ok,name);console.log('PASS '+name);passed++;};
const go=async path=>{await saveSettings(page);await page.goto(srv.url+path);await page.locator('h1').first().waitFor();};
const settings=async(group='day')=>{await go('/settings/'+group);await page.locator('.settings-list').first().waitFor();};
const personalize=async(id)=>{await go('/personalize#'+id);await page.locator('#'+id).waitFor();};
const card=id=>page.locator(id==='s-focus' ? '.focus-settings-view #s-focus' : `section[aria-labelledby="${id}"]`);
const moved=async id=>{await go(({'s-metrics':'/metrics#s-metrics','s-ritual':'/shutdown/'+date+'#s-ritual','s-tpl':'/templates','s-focus':'/focus#s-focus'})[id]);await page.locator('#'+id).waitFor();};
const saved=async()=>{await saveSettings(page);await page.waitForTimeout(900);return (await api.get('settings')).value;};
try {
 await moved('s-focus');
 const focusView = page.locator('.focus-settings-view');
 const focusTabs = focusView.locator('.fc-nav button');
 await focusTabs.last().click();
 await focusTabs.last().and(page.locator('[aria-current="true"]')).waitFor();
 check('focus section click updates indicator', true);
 check('focus section click scrolls the settings panel', await focusView.evaluate(view => {
   const section = view.querySelector('.focus-config > section:last-child').getBoundingClientRect();
   const nav = view.querySelector('.fc-nav').getBoundingClientRect();
   return view.scrollTop > 0 && section.top >= nav.bottom - 1 && section.top < view.getBoundingClientRect().bottom;
 }));
 await focusView.evaluate(view => view.scrollTo({ top: 0, behavior: 'instant' }));
 await focusTabs.first().and(page.locator('[aria-current="true"]')).waitFor();
 check('focus indicator follows manual panel scroll', true);
 await personalize('s-hours');
 await page.locator('#s-end').selectOption('whole');check('end of day persists',(await saved()).wholeDay===true);await go('/day/'+next);await page.locator('.hours').first().waitFor();check('end of day shows full grid',(await page.locator('.hours').first().innerText()).includes('00:00')&&(await page.locator('.hours').first().innerText()).includes('23:00'));await personalize('s-hours');
 await page.locator('#s-start').selectOption('6'); await page.locator('#s-end').selectOption('22'); await saved();
 await go('/day/'+next); await page.locator('.hours').first().waitFor();
 check('work hours change day timeline', (await page.locator('.hours').first().innerText()).includes('06:00')&&(await page.locator('.hours').first().innerText()).includes('21:00'));
 await settings();
 await card('s-sched').getByRole('button',{name:'Import a timetable',exact:true}).click();
 const dialog=page.locator('dialog[open]');
 await dialog.getByRole('button',{name:'Paste a table',exact:true}).click();
 await dialog.locator('textarea').fill('Mon Tue Wed Thu Fri Sat Sun 18:00-19:00 E2E lesson');
 await dialog.getByRole('button',{name:'Add 1 to the weekly schedule',exact:true}).click();
 check('timetable text import persists',(await saved()).schedule.some(r=>r.label==='E2E lesson'));
 await card('s-sched').getByRole('button',{name:'Import a timetable',exact:true}).click();await dialog.getByRole('button',{name:'Calendar file',exact:true}).click();await dialog.locator('input[type=file]').setInputFiles({name:'timetable.ics',mimeType:'text/calendar',buffer:Buffer.from(ics.replace('Local feed meeting','E2E file lesson'))});await dialog.getByRole('button',{name:'Add 1 to the weekly schedule',exact:true}).click();check('ICS timetable import persists',(await saved()).schedule.some(r=>r.label==='E2E file lesson'));
 await go('/day/'+next);await page.getByText('E2E lesson',{exact:true}).first().waitFor();check('imported timetable appears on day',true);
 await go('/month/'+next.slice(0,7));await page.getByRole('button',{name:'Select days',exact:true}).click();await page.locator(`a.cal-day[href="/day/${next}"]`).click();await page.locator('#ex-label').fill('E2E holiday');
 await page.locator('#s-exceptions').getByRole('button',{name:'Mark as day off'}).click();await saved();
 await go('/day/'+next);await page.locator('.day-screen').waitFor();check('exception suppresses timetable on day',await page.getByText('E2E lesson',{exact:true}).count()===0);
 await page.getByRole('button',{name:'Holiday / day off',exact:true}).click();await page.getByRole('button',{name:'Remove day off',exact:true}).click();await saved();
 await go('/day/'+next);await page.getByText('E2E lesson',{exact:true}).first().waitFor();check('deleting exception restores timetable',true);
 await settings();
 const schedule = card('s-sched');
 await schedule.locator('.set-toggle').click();
 const originalLesson = schedule.locator('.repeat-item').filter({ has: page.locator('input[value="E2E lesson"]') });
 const weekday = (future.getDay() + 6) % 7; // Schedule entries index Monday as zero.
 const selectedDay = originalLesson.locator('.day-chips button').nth(weekday);
 await selectedDay.click();
 check('weekly timetable day edit persists', !(await saved()).schedule.find(r => r.label === 'E2E lesson').days.includes(weekday));
 // Schedule edits affect subsequent placements. Existing days keep their materialized blocks.
 await go('/day/'+weeksAfter(1));
 await page.getByText('E2E file lesson', { exact: true }).first().waitFor();
 await page.getByText('E2E lesson', { exact: true }).first().waitFor({ state: 'detached' });
 check('weekly timetable day edit suppresses the occurrence', true);
 await settings();
 await schedule.locator('.set-toggle').click();
 await selectedDay.click();
 await originalLesson.getByRole('textbox').fill('Renamed E2E lesson');
 await go('/day/'+weeksAfter(2));
 await page.getByText('Renamed E2E lesson', { exact: true }).first().waitFor();
 check('weekly timetable rename appears on day after reload', true);
 await settings();
 await schedule.locator('.set-toggle').click();
 await schedule.getByRole('button', { name: 'Stop repeating Renamed E2E lesson', exact: true }).click();
 check('weekly timetable removal persists', !(await saved()).schedule.some(r => r.label === 'Renamed E2E lesson'));
 await go('/day/'+weeksAfter(3));
 await page.getByText('E2E file lesson', { exact: true }).first().waitFor();
 await page.getByText('Renamed E2E lesson', { exact: true }).first().waitFor({ state: 'detached' });
 check('removed weekly timetable entry disappears on day', true);
 await moved('s-ritual');await card('s-ritual').getByRole('button',{name:/Add.*step/i}).click();await card('s-ritual').locator('input').last().fill('E2E shutdown step');await saved();
 await go('/shutdown/'+date);await page.getByText('E2E shutdown step',{exact:true}).waitFor();check('added ritual step appears in shutdown',true);
 await moved('s-ritual');await card('s-ritual').locator('.ritual-row').last().locator('button[aria-label^="Remove"]').click();await saved();await go('/shutdown/'+date);check('deleted ritual step disappears',await page.getByText('E2E shutdown step',{exact:true}).count()===0);
 await settings('calendars');await card('s-cal').locator('.set-toggle').click();await page.locator('#cal-name').fill('E2E local');await page.locator('#cal-url').fill(`http://127.0.0.1:${feed.address().port}/feed.ics`);await card('s-cal').locator('button[type=submit]').click();await card('s-cal').locator('.feed-item').waitFor();check('local calendar feed added',(await saved()).calendars.some(c=>c.name==='E2E local'));
 await go('/day/'+next);await page.getByText('Local feed meeting',{exact:true}).first().waitFor();check('calendar event appears on day',true);
 feedTitle = 'Refreshed local feed meeting';
 await settings('calendars');
 const feedRow = card('s-cal').locator('.feed-item');
 await feedRow.getByRole('button', { name: /refresh/i }).click();
 await card('s-cal').getByRole('status').waitFor();
 await go('/day/'+next);
 await page.getByText(feedTitle, { exact: true }).first().waitFor();
 await page.getByText('Local feed meeting', { exact: true }).first().waitFor({ state: 'detached' });
 check('calendar refresh replaces event on day', true);
 await settings('calendars');
 const originalCalendars = (await api.get('settings')).value.calendars;
 const removeFeed = feedRow.getByRole('button', { name: /^Remove/ });
 await removeFeed.click();
 check('calendar removal persists', (await saved()).calendars.length === 0);
 await page.locator('.undo-note').getByRole('button', { name: 'Undo', exact: true }).click();
 assert.deepEqual((await saved()).calendars, originalCalendars);
 await settings('calendars');
 await feedRow.getByText('E2E local', { exact: true }).waitFor();
 await go('/day/'+next);
 await page.getByText(feedTitle, { exact: true }).first().waitFor();
 check('undo restores the saved subscription and its day event after reload', true);
 await settings('calendars');
 await removeFeed.click();
 await settings('calendars');
 await feedRow.waitFor({ state: 'detached' });
 await go('/day/'+next);
 await page.locator('.hours').first().waitFor();
 await page.getByText(feedTitle, { exact: true }).first().waitFor({ state: 'detached' });
 check('removed calendar event disappears', true);
 await settings('data');await card('s-import').getByRole('button',{name:'Import',exact:true}).click();await card('s-import').getByRole('button',{name:'From another app',exact:true}).click();const imp=page.getByTestId('task-import');await imp.locator('input[type=file]').setInputFiles({name:'todoist.csv',mimeType:'text/csv',buffer:Buffer.from('TYPE,CONTENT,PROJECT\ntask,E2E imported task,E2E list\n')});await imp.getByTestId('task-import-preview').locator('button').click();await page.waitForTimeout(900);check('Todoist CSV import saves task',(await api.get('inbox')).value.items.some(t=>t.text==='E2E imported task'));
 await go('/tasks');await page.getByText('E2E imported task',{exact:true}).first().waitFor();check('imported task visible in tasks',true);
 await settings('data');const backup=(await api.call('/api/export')).body;const original=(await api.get('settings')).value;await moved('s-ritual');await card('s-ritual').locator('input').first().fill('Changed after backup');await saved();await settings('data');
 await card('s-data').locator('input[type=file]').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))});await page.getByTestId('restore-preview').getByRole('button',{name:'Restore',exact:true}).click();await page.waitForTimeout(1800);await personalize('s-lang');check('backup restore round-trip restores settings',JSON.stringify((await api.get('settings')).value)===JSON.stringify(original));
 await personalize('s-theme');await card('s-theme').getByRole('button',{name:'Light',exact:true}).click();await card('s-theme').getByRole('button',{name:'Reduced',exact:true}).click();await saved();await go('/day/'+date);check('theme and motion propagate outside settings',await page.evaluate(()=>document.documentElement.dataset.theme==='light'&&document.documentElement.dataset.motion==='reduce'));
 await personalize('s-lang');await card('s-lang').locator('button[lang=tr]').click();await saved();await go('/day/'+date);check('language propagates to navigation',await page.locator('a.rail-item[href="/settings"]').innerText().then(t=>t.includes('Ayarlar')));await personalize('s-lang');await card('s-lang').getByRole('button',{name:'English',exact:true}).click();await saved();
 const yesterday=new Date();yesterday.setDate(yesterday.getDate()-1);await api.put('day:'+iso(yesterday),{columns:[{from:null,closedAt:null,blocks:[]}],tasks:[{id:'carry-e2e',text:'E2E unfinished task',done:false}],notes:'',metrics:{},shutdown:{done:false,at:null,steps:{}}});
 await personalize('s-carry');await card('s-carry').getByRole('button',{name:'Offer them',exact:true}).click();await saved();await go('/day/'+date);await page.getByRole('button',{name:'Bring to today',exact:true}).waitFor();check('carry ask offers unfinished tasks',true);
 await personalize('s-carry');await card('s-carry').getByRole('button',{name:'Bring them by themselves',exact:true}).click();await saved();await go('/day/'+date);await page.getByText('E2E unfinished task',{exact:true}).first().waitFor();await page.waitForTimeout(900);check('carry auto moves unfinished task to today',(await api.get('day:'+date)).value.tasks.some(t=>t.id==='carry-e2e')&&!(await api.get('day:'+iso(yesterday))).value.tasks.some(t=>t.id==='carry-e2e'));
 await moved('s-metrics');await card('s-metrics').locator('input').first().fill('E2E metric');await saved();await go('/shutdown/'+date);await page.getByText('E2E metric',{exact:true}).first().waitFor();check('metric rename appears in shutdown',true);await go('/metrics');await page.getByText('E2E metric',{exact:true}).first().waitFor();check('metric rename appears in metrics',true);
 await moved('s-focus');const focusSlider=card('s-focus').locator('input[type=range]').first();await focusSlider.press('Home');await focusSlider.press('ArrowRight');await saved();await go('/focus');check('focus duration reaches timer',await page.getByRole('timer').innerText()==='06:00');
 await personalize('s-features');await card('s-features').locator('.set-toggle').click();const metricsFeature=card('s-features').locator('label').filter({hasText:'Your numbers over the weeks'}).locator('input');await metricsFeature.uncheck();await saved();check('disabled feature hides navigation',await page.locator('a.rail-item[href="/metrics"]').count()===0);await go('/metrics');await page.waitForTimeout(300);check('disabled feature route redirects',!page.url().endsWith('/metrics'));await personalize('s-features');await card('s-features').locator('.set-toggle').click();await card('s-features').locator('label').filter({hasText:'Your numbers over the weeks'}).locator('input').check();await saved();
 await go('/day/'+date);await page.getByRole('button',{name:'Templates',exact:true}).click();await page.locator('#tp-name').fill('E2E template');await page.locator('dialog[open]').getByRole('button',{name:'Save template',exact:true}).click();check('template created from day',(await saved()).templates.some(t=>t.name==='E2E template'));
 await moved('s-tpl');const template=card('s-tpl').locator('.tpl-set').filter({has:page.locator('input[value="E2E template"]')});await template.locator('.day-chips button[aria-pressed=true]').click();await saved();
 const target=new Date();target.setDate(target.getDate()+10);await go('/day/'+iso(target));await page.getByRole('button',{name:'Templates',exact:true}).click();await page.locator('dialog[open] .tpl-row').filter({hasText:'E2E template'}).getByRole('button').click();await page.locator('dialog[open] [data-testid=tpl-preview-list]').waitFor();await page.locator('dialog[open] button.btn.primary').click();await page.getByText('Chapter draft',{exact:true}).first().waitFor();check('template apply adds blocks to day',true);
 await moved('s-tpl');await card('s-tpl').locator('.tpl-set').filter({has:page.locator('input[value="E2E template"]')}).locator('button').first().click();check('template delete persists',!(await saved()).templates.some(t=>t.name==='E2E template'));
 await go('/day/'+iso(target));
 await page.getByRole('button', { name: 'Templates', exact: true }).click();
 await dialog.locator('#tp-name').waitFor();
 await dialog.getByText('E2E template', { exact: true }).waitFor({ state: 'detached' });
 check('deleted template disappears from day picker after reload', true);
 await personalize('s-start-screen');
 await card('s-start-screen').getByRole('button', { name: 'Today', exact: true }).click();
 await go('/');
 await page.waitForURL('**/day/' + date);
 check('Today start screen opens the current day', true);
 await personalize('s-start-screen');
 await card('s-start-screen').getByRole('button', { name: 'Overview', exact: true }).click();
 await go('/');
 await page.locator('.home.overview').waitFor();
 check('Overview start screen opens the overview', new URL(page.url()).pathname === '/');

 const tomorrow = iso(new Date(Date.now() + 86400000));
 await api.put('day:' + tomorrow, {
   columns: [{ from: null, closedAt: null, blocks: [{ id: 'clock-test', start: 540, end: 600, label: 'Tomorrow block', kind: 'deep', note: '' }] }],
   tasks: [], notes: '', metrics: {}, shutdown: { done: false, at: null, steps: {} },
 });
 // the grid hides the hour label beside the now line, so read an hour away from the current time
 const away = Math.abs(new Date().getHours() - 13) <= 1 ? 15 : 13;
 for (const [label, hour, overviewTime] of [['12-hour', `${away - 12} PM`, '9:00 AM'], ['24-hour', `${away}:00`, '09:00']]) {
   await personalize('s-time-format');
   await card('s-time-format').getByRole('button', { name: label, exact: true }).click();
   await go('/day/' + date);
   await page.locator('.hours').first().getByText(hour, { exact: true }).waitFor();
   check(label + ' appears on the day grid', true);
   await go('/');
   const ahead = page.locator('.b-ahead-tomorrow');
   await ahead.waitFor();
   check(label + ' appears on the overview tomorrow card', (await ahead.innerText()).includes(overviewTime));
 }
 const dateHeading = page.locator('.day-title time');
 for (const [format, expected] of [
   ['iso', date],
   ['dmy', date.split('-').reverse().join('.')],
   ['mdy', date.slice(5).replace('-', '/') + '/' + date.slice(0, 4)],
 ]) {
   await personalize('s-date-format');
   await card('s-date-format').locator('select').selectOption(format);
   await go('/day/' + date);
   check(format + ' appears in the day heading', await dateHeading.innerText() === expected);
 }

 const quarter = date.slice(0, 4) + '-Q' + Math.ceil(Number(date.slice(5, 7)) / 3);
 for (const enabled of [false, true]) {
   await settings('general');
   await card('s-spellcheck').getByRole('switch').click();
   for (const [path, selector] of [
     ['/day/' + date, '.notes-area'], ['/week/' + weekOf(date), '#wk-notes'],
     ['/month/' + date.slice(0, 7), '#m-notes'], ['/quarter/' + quarter, '#q-notes'],
   ]) {
     await go(path);
     const editor = page.locator(selector);
     await editor.waitFor({ state: 'attached' });
     check(path + ' notes spellcheck is ' + enabled, await editor.evaluate(el => el.spellcheck) === enabled);
   }
 }

 const dayKey = 'day:' + date;
 const workday = (await api.get(dayKey)).value;
 const [column, ...laterColumns] = workday.columns;
 await api.put(dayKey, { ...workday, columns: [
   { ...column, blocks: [{ id: 'long-work', start: 540, end: 840, label: 'Long work', kind: 'deep', note: '' }] },
   ...laterColumns,
 ] });
 for (const [limit, warned] of [['4', true], ['5', false], ['0', false]]) {
   await settings();
   await card('s-workload').locator('select').selectOption(limit);
   await go('/day/' + date);
   await page.locator('.day-screen').waitFor();
   const warning = page.getByTestId('workload-warning');
   if (warned) await warning.waitFor();
   check('workload warning is ' + warned + ' at limit ' + limit, await warning.isVisible() === warned);
 }
 const featureRoutes = [
   ['Tasks', ['/tasks']], ['Boards', ['/boards']], ['Countdown', ['/countdown']],
   ['Habits', ['/habits']], ['Metrics', ['/metrics']],
   ['Long-term plans', ['/month/' + date.slice(0, 7), '/quarter/' + quarter, '/year/' + date.slice(0, 4)]],
 ];
 const featureEditor = card('s-features');
 const toggle = name => featureEditor.locator('label').filter({ has: page.getByText(name, { exact: true }) }).getByRole('switch');
 for (const enabled of [false, true]) {
   await personalize('s-features');
   await featureEditor.locator('.set-toggle').click();
   for (const [name] of featureRoutes) await toggle(name).setChecked(enabled);
   await toggle('Focusing together').setChecked(enabled);
   await toggle('Exam planner').setChecked(enabled);
   await saved();
   for (const [name, routes] of featureRoutes) {
     for (const path of routes) {
       await go(path);
       if (!enabled) await page.waitForURL(srv.url + '/');
       const railLink = page.locator('a.rail-item[href="' + path + '"]');
       check(name + ' navigation and route at ' + path + ' are ' + enabled,
         (await railLink.count() > 0) === enabled && (new URL(page.url()).pathname === path) === enabled);
     }
   }
   await go('/');
   await page.locator('.home.overview:not(.is-loading)').waitFor();
   check('long-term overview links are ' + enabled, (await page.locator('.home a[href^="/year/"]').count() > 0) === enabled);
   if (!enabled) check('overview has no links to disabled Month routes', await page.locator('.home a[href^="/month/"]').count() === 0);
   await page.keyboard.press('Control+k');
   const palette = page.getByRole('combobox', { name: 'Command palette' });
   await palette.fill('month');
   check('Month command is ' + enabled, await page.getByRole('option', { name: 'Month M', exact: true }).isVisible() === enabled);
   await page.keyboard.press('Escape');
   await go('/week/' + weekOf(date));
   check('Week long-term links are ' + enabled, (await page.locator('.week-screen a[href^="/month/"]').count() > 0) === enabled);
   await page.locator('.calendar-view > button').click();
   check('Month calendar switch is ' + enabled, await page.locator('.calendar-menu').getByRole('button', { name: 'Month', exact: true }).isVisible() === enabled);
   await go('/focus');
   const friends = page.locator('#fr-h');
   if (enabled) await friends.waitFor();
   check('Focusing together panel is ' + enabled, await friends.isVisible() === enabled);
 }
 for (const enabled of [false, true]) {
   await personalize('s-features');
   await featureEditor.locator('.set-toggle').click();
   await toggle('Exam planner').setChecked(enabled);
   await go('/month/' + date.slice(0, 7));
   check('exam control in Month is ' + enabled,
     await page.getByRole('button', { name: 'Plan an exam', exact: true }).isVisible() === enabled);
 }
 console.log(`Settings Planner effects: ${passed} checks passed.`);
} finally {await browser.close();srv.stop();await new Promise(r=>feed.close(r));}
