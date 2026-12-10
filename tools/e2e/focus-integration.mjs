import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';
const s = await startServer();
const api = await demoAccount(client(s.url), {lang:'en'});
const b = await launch();
const c = await b.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
await c.addCookies([{name:'sc_session',value:api.cookie.split('=')[1],url:s.url}]);
const p = await c.newPage();
const date = iso(new Date());
const nextDate = iso(new Date(new Date(`${date}T12:00:00`).getTime() + 86_400_000));
await p.clock.setFixedTime(new Date(`${date}T12:00:00`));
const readDay = async () => (await api.get('day:' + date)).value;
async function waitForDay(predicate) {
 for (let i = 0; i < 40; i++) {
  const doc = await readDay();
  if (predicate(doc)) return doc;
  await new Promise(resolve => setTimeout(resolve, 150));
 }
 throw new Error('The expected day update did not persist');
}
const shots = 'reports/shots/focus-integration';
mkdirSync(shots,{recursive:true});
try {
 const d = (await api.get('day:'+date)).value;
 const block = d.columns.at(-1).blocks[0];
 d.focus = {active:null,sessions:[{id:'integration',blockId:'before-revision',label:block.label,kind:block.kind,start:new Date().toISOString(),end:new Date().toISOString(),minutes:25,note:'Integration session note',intent:'Integration intent',taskId:d.tasks[0]?.id,taskText:'Integration task'}]};
 await api.put('day:'+date,d);
 for (const route of ['/day/'+date,'/shutdown/'+date]) {
  await p.goto(s.url+route);
  await p.locator('.focus-log summary').click();
  for (const text of ['Integration session note','Integration intent','Integration task']) {
   if (!await p.locator('.focus-log').getByText(text,{exact:false}).isVisible()) throw Error(route+' missing '+text);
  }
  if (d.tasks[0]) {
   const taskLink = p.locator('.focus-log').getByRole('link', { name: /Integration task/ });
   assert.match(await taskLink.getAttribute('href'), new RegExp('&day=' + date + '$'));
  }
  console.log('PASS journal context '+route);
 }
 await p.goto(s.url+'/day/'+date);
 await p.locator('.col.active .block').filter({hasText:block.label}).first().click();
 await p.locator('dialog[open] .focus-log summary').click();
 if (!await p.locator('dialog[open] .focus-log').getByText('Integration session note').isVisible()) throw Error('revised block journal');
 console.log('PASS revised block label matches original session');
 await p.keyboard.press('Escape');
 const settings = (await api.get('settings')).value;
 for (const lang of ['en','tr']) {
  await api.put('settings',{...settings,lang});
  await p.goto(s.url+'/shutdown/'+date);
  await p.locator('.focus-log summary').click();
  for (const theme of ['light','dark']) {
   await p.evaluate(theme=>document.documentElement.setAttribute('data-theme',theme),theme);
   await p.screenshot({path:`${shots}/${lang}-${theme}-390.png`,fullPage:true});
   if (!await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)) throw Error('horizontal overflow');
  }
 }
 console.log('PASS TR/EN light/dark 390px');

 const task = { id: 'origin-task', text: 'Original task', done: false, spent: 4, estimate: 90 };
 const linked = { ...block, id: 'source-block', label: 'Renamed block', start: 900, end: 990, kind: 'deep', task: { id: task.id, list: 'day', day: date } };
 const free = { ...block, id: 'unlinked-block', label: 'Standalone block', start: 990, end: 1020, kind: 'deep', task: undefined };
 await api.put('settings', { ...settings, lang: 'en', dayStart: 0, wholeDay: false, startHour: 8, endHour: 17 });
 await api.put('day:' + date, { ...d, tasks: [task], columns: [{ from: null, closedAt: null, blocks: [linked, free] }], focus: { active: null, sessions: [] } });
 await p.goto(s.url + '/focus');
 await p.locator('.bp-chip').click();
 await p.locator('.bp-sheet').getByRole('option', { name: /Renamed block/ }).click();
 await p.getByRole('button', { name: 'Start focus', exact: true }).click();
 const started = await waitForDay(doc => doc.focus.active?.phase === 'focus');
 assert.deepEqual(started.focus.active.task, { id: task.id, text: task.text, day: true });

 // Redraw late enough that both blocks overflow while the original timer keeps running.
 await p.setViewportSize({ width: 1440, height: 900 });
 await p.goto(s.url + '/day/' + date);
 await p.locator('[data-tour="revise"]').click();
 const revise = p.locator('dialog[open][aria-labelledby="rv-title"]');
 await revise.locator('#rv-at').selectOption('1005');
 await revise.getByRole('button', { name: 'Push it later' }).click();
 await revise.locator('button[type=submit]').click();
 const revised = await waitForDay(doc => doc.columns.length === 2);
 assert.deepEqual(revised.tasks.map(t => t.text), [task.text, free.label]);
 assert.deepEqual(revised.columns[1].blocks, []);
 await p.getByRole('region', { name: /Revision 1, from 16:45/ }).waitFor();

 // Verify Focus Room task buttons have unique task-specific names and timer has role="timer".
 await p.goto(s.url + '/focus');
 await p.getByRole('button', { name: 'Focus room' }).click();
 await p.locator('.focus-room').getByRole('timer', { name: /Focus timer/ }).waitFor();
 await p.locator('.room-task-tab').click();
 await p.locator('.focus-room').getByRole('button', { name: `Focus on ${task.text}` }).waitFor();
 await p.locator('.focus-room').getByRole('button', { name: `Focus on ${free.label}` }).waitFor();
 await p.locator('.room-leave').click();
 console.log('PASS revision column start time and Focus Room accessible names');

 // Finish a carried timer after midnight and open its original day from Shutdown.
 await api.put('day:' + date, { ...revised, focus: { ...revised.focus, active: { ...revised.focus.active, startedAt: new Date(`${date}T23:53:00`).toISOString() } } });
 await p.clock.setFixedTime(new Date(`${nextDate}T00:03:00`));
 await p.goto(s.url + '/focus');
 await p.getByRole('button', { name: 'Skip', exact: true }).click();
 await p.getByRole('button', { name: /^Count the whole session/ }).click();
 const finished = await waitForDay(doc => doc.focus.sessions.length === 1);
 const [session] = finished.focus.sessions;
 assert.equal(session.taskId, task.id);
 assert.equal(session.taskDay, date);
 assert.equal(finished.tasks[0].spent, task.spent + session.minutes);
 await p.goto(s.url + '/shutdown/' + date);
 await p.locator(`header a[href="/day/${date}#focus-log"]`).click();
 await p.locator('#focus-log details[open]').waitFor();
 assert.match(p.url(), /#focus-log$/);
 const historicalTask = p.locator('#focus-log').getByRole('link', { name: /Original task/ });
 assert.equal(await historicalTask.getAttribute('href'), `/tasks/all?task=${task.id}&day=${date}`);
 await historicalTask.click();
 await p.getByText(task.text, { exact: true }).first().waitFor();
 console.log('PASS selected block credit, revision overflow, midnight carry, and historical task and focus links');
} finally { await b.close(); s.stop(); }
