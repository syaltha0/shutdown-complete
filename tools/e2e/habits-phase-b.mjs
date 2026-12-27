// Habits phase B: time-of-day sections and filter, avoid goals, cue line, several reminders, CSV export.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync} from 'node:fs';
import {launch} from '../lib/browser.mjs';
import {startServer,client} from '../lib/server.mjs';
import {demoAccount,iso} from '../lib/demo.mjs';
import {shift} from '../../client/src/lib/habits.ts';
import {habitsDue} from '../../server/src/push.mjs';

const t=iso(new Date()), first=shift(t,-40);
const check=(id,name,extra={})=>({id,name,kind:'check',target:null,unit:'',since:first,...extra});
const metrics=[
 check('read','20 sayfa oku',{slot:'morning',after:'Kahveden sonra',smallest:'1 sayfa',why:'Okuyan biri olmak'}),
 {id:'coffee',name:'Kahve',kind:'number',trackAsHabit:true,direction:'avoid',target:2,unit:'kahve',since:first,slot:'morning'},
 check('walk','Yürüyüş',{slot:'noon'}),
 check('stretch','Esneme',{slot:'evening'}),
 check('journal','Günlük'),
 check('sweets','Tatlı yemedim',{direction:'avoid',slot:'evening'}),
 check('old','Eski alışkanlık',{archived:true})
];
const shots=process.env.HABITS_UX2_SHOTS??`${process.env.TEMP ?? '/tmp'}/habits-ux2`;mkdirSync(shots,{recursive:true});
const s=await startServer({env:process.env.HABITS_TEST_DIST?{STATIC_DIR:process.env.HABITS_TEST_DIST}:{}}),b=await launch();
try {
 const api=await demoAccount(client(s.url),{lang:'tr'}),settings=(await api.get('settings')).value;
 await api.put('settings',{...settings,metrics});
 const base=(await api.get('day:'+t)).value;
 for(let i=0;i<40;i++){const d=shift(first,i);
  const m={read:i%2===0,walk:i%3===0,stretch:i%4===0,journal:i%5===0,old:true};
  if(d===shift(t,-1))m.coffee=3;else if(d===shift(t,-2))m.coffee=1;else if(d===shift(t,-3))m.coffee=0;
  await api.put('day:'+d,{...base,metrics:m,habitNotes:d===shift(t,-1)?{read:'=HYPERLINK("http://x")',coffee:'üç, kahve "çift"'}:{}});}
 await api.put('day:'+t,{...base,metrics:{}});
 const c=await b.newContext({locale:'tr',reducedMotion:'reduce',acceptDownloads:true,viewport:{width:1440,height:900}});
 await c.addCookies([{name:'sc_session',value:api.cookie.split('=')[1],url:s.url}]);
 const p=await c.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const open=async()=>{await p.goto(s.url+'/habits');await p.locator('.hv-ledger[aria-busy=false]').waitFor();};
 const saved=async()=>(await api.get('settings')).value.metrics;
 const day=async d=>(await api.get('day:'+d)).value;
 await open();

 // sections and the time-of-day filter
 const names=async()=>p.locator('.hv-habit .hname').allInnerTexts();
 assert.deepEqual(await p.locator('.hv-section-head').allInnerTexts().then(a=>a.map(x=>x.replace(/\s+/g,' '))),['Sabah 2','Öğle 1','Akşam 2','Gün boyu 1']);
 assert.deepEqual(await names(),['20 sayfa oku','Kahve','Yürüyüş','Esneme','Tatlı yemedim','Günlük'],'manual order kept inside sections');
 const slotButtons=async()=>(await p.locator('.hv-slots button').allInnerTexts()).map(x=>x.replace(/\s+/g,' '));
 assert.deepEqual(await slotButtons(),['Tümü 6','Sabah 2','Öğle 1','Akşam 2']);
 await p.locator('.hv-slots button').nth(1).click();
 assert.deepEqual(await names(),['20 sayfa oku','Kahve']);assert.equal(await p.locator('.hv-section').count(),1);
 await p.locator('.hv-filter button').nth(1).click(); // Remaining composes with the time filter
 assert.deepEqual(await names(),['20 sayfa oku','Kahve']);
 await p.locator('.hv-filter button').first().click();
 await p.locator('.hv-slots button').first().click();
 // the setting lives in the detail: moving Günlük to the noon section
 await p.locator('#habit-journal .hv-disclosure').click(); await p.locator('.hv-edit > summary').click();
 await p.locator('#habit-journal').getByLabel('Günlük / Günün saati').selectOption('noon');await p.waitForTimeout(800);
 assert.equal((await saved()).find(x=>x.id==='journal').slot,'noon');
 assert.deepEqual(await slotButtons(),['Tümü 6','Sabah 2','Öğle 2','Akşam 2']);
 await p.locator('.hv-drawer-close').click();
 await p.locator('.hv-drawer[open]').waitFor({state:'hidden'});
 // Move down stays inside the section when opened from the keyboard.
 await p.locator('#habit-walk .hv-row-menu > button').press('Enter');
 const reordered=p.waitForResponse(r => r.url().endsWith('/api/doc/settings') && r.request().method() === 'PUT' && r.status() === 200);
 await p.getByRole('button',{name:'Aşağı taşı',exact:true}).click();await reordered;
 const order=(await saved()).map(x=>x.id);
 assert(order.indexOf('journal')<order.indexOf('walk'),'walk swapped with its section neighbour');
 assert.equal(order.indexOf('read'),0);

 console.log('PASS time of day: sections with counts, filter composes with Remaining, setting in detail, order kept inside sections');

 // avoid goals: never assume unlogged = success
 const coffee=p.locator('#habit-coffee');
 assert.match(await coffee.locator('.hv-name small').first().innerText(),/en fazla 2 kahve/);
 assert.equal(await coffee.locator('.hv-today').getAttribute('class').then(x=>x.includes(' on')),false,'unlogged is not success');
 assert.equal((await coffee.locator('.hv-progress > span').innerText()).trim(),'','unlogged avoidance has an empty ring');
 await p.waitForTimeout(500);assert.equal((await day(t)).metrics.coffee,undefined,'nothing written by viewing');
 await coffee.getByRole('button',{name:'Sınırda kaldım',exact:true}).click();await p.waitForTimeout(700);
 assert.equal((await day(t)).metrics.coffee,0);
 assert.equal(await coffee.locator('.hv-today').getAttribute('class').then(x=>x.includes(' on')),true);
 await coffee.getByRole('button',{name:'Kahve +',exact:true}).click();await coffee.getByRole('button',{name:'Kahve +',exact:true}).click();await p.waitForTimeout(600);
 assert.equal((await day(t)).metrics.coffee,2);assert.equal(await coffee.locator('.hv-today').getAttribute('class').then(x=>x.includes(' on')),true,'at the limit still within it');
 await coffee.getByRole('button',{name:'Kahve +',exact:true}).click();await p.waitForTimeout(600);
 assert.equal(await coffee.locator('.hv-today').getAttribute('class').then(x=>x.includes(' on')),false,'over the limit');
 assert.match(await coffee.locator('.hv-name small').first().innerText(),/Sınırı aştı/);
 assert.match(await coffee.locator('.hv-amount').innerText(),/3 \/ ≤ 2 kahve/);
 const sweets=p.locator('#habit-sweets');await sweets.locator('.hv-today').click();await p.waitForTimeout(600);
 assert.equal((await day(t)).metrics.sweets,true);assert.match(await sweets.locator('.hv-name small').first().innerText(),/Kaçın/);
 await p.locator('.undo-note').getByRole('button',{name:'Geri al',exact:true}).click().catch(()=>{});await p.waitForTimeout(600);
 // a record with a value over the limit reads as over_limit, a missing day as not_logged, in the export below
 console.log('PASS avoid goals: limit text, unlogged stays open, explicit within-limit record, limit boundary, over limit, check variant');

 // cue line
 const cue=p.locator('#habit-read .hv-cue');
 assert.equal((await cue.innerText()).trim(),'Kahveden sonra · 1 sayfa');
 await p.locator('#habit-read .hv-disclosure').click(); await p.locator('.hv-edit > summary').click();
 assert.equal(await p.locator('#habit-read .hv-cue-fields').getAttribute('open'),null,'cue fields collapsed by default');
 await p.locator('#habit-read .hv-cue-fields summary').click();
 assert.equal(await p.locator('#habit-read .hv-cue-fields label').first().innerText().then(x=>x.trim()),'Neden / olmak istediğim kişi');
 await p.locator('#habit-read .hv-cue-fields input').nth(2).fill('2 sayfa');await p.locator('#habit-read .hv-cue-fields input').nth(2).blur();await p.waitForTimeout(800);
 assert.equal((await saved()).find(x=>x.id==='read').smallest,'2 sayfa');
 assert.equal((await cue.innerText()).trim(),'Kahveden sonra · 2 sayfa');
 await p.locator('.hv-drawer-close').click();
 assert.equal(await p.locator('#habit-walk .hv-cue').count(),0,'no cue, no line');
 console.log('PASS cue line: one short line on the row, collapsed fields, editable smallest step');

 // several reminders
 await p.locator('#habit-stretch .hv-disclosure').click(); await p.locator('.hv-edit > summary').click();
 const rem=p.locator('#habit-stretch .hv-remind');
 await rem.getByRole('button',{name:'Saat ekle',exact:true}).click();await p.waitForTimeout(500);
 await rem.getByRole('button',{name:'Saat ekle',exact:true}).click();await p.waitForTimeout(500);
 await rem.locator('select').nth(1).selectOption('18:30');
 assert.equal(await rem.locator('select').count(),2);
 const reminderTimes = (habit) => [habit.remindAt, ...(habit.reminders ?? [])].sort();
 const deadline = Date.now() + 8000;
 let st = (await saved()).find(x => x.id === 'stretch');
 while (reminderTimes(st).join() !== '09:00,18:30' && Date.now() < deadline) {
  await p.waitForTimeout(150);
  st = (await saved()).find(x => x.id === 'stretch');
 }
 assert.deepEqual(reminderTimes(st), ['09:00', '18:30']);
 const dueAt=(h,m)=>habitsDue({metrics:[st]},t,h*60+m,()=>undefined).map(x=>x.remindAt);
 assert.deepEqual(dueAt(9,5),['09:00']);assert.deepEqual(dueAt(18,40),['18:30']);assert.deepEqual(dueAt(13,0),[]);
 assert.deepEqual(habitsDue({metrics:[st]},t,18*60+40,()=>({metrics:{stretch:true}})),[],'done: no more reminders');
 assert.deepEqual(habitsDue({metrics:[{...st,pauseRanges:[{from:t}]}]},t,18*60+40,()=>undefined),[],'paused: none');
 await Promise.all([
  p.waitForResponse(r=>r.url().endsWith('/api/doc/settings') && r.request().method()==='PUT' && r.ok()),
  rem.getByRole('button',{name:'09:00 saatini kaldır',exact:true}).click(),
 ]);
 st=(await saved()).find(x=>x.id==='stretch');assert.equal(st.remindAt,'18:30');assert.deepEqual(st.reminders,[]);
 await p.locator('.hv-drawer-close').click();
 console.log('PASS reminders: add/remove several times, saved as remindAt + reminders, decision rules per time, done/paused stop them');

 // CSV export
 await p.locator('.hv-page-menu button').click();
 await p.getByRole('button',{name:'Dışa aktar…',exact:true}).click();
 const dlg=p.getByRole('dialog',{name:'Alışkanlıkları dışa aktar',exact:true});await dlg.waitFor();
 await p.waitForTimeout(400);
 await p.screenshot({path:`${shots}/export-1440-light.png`});
 const fetchCsv=async()=>{const [dl]=await Promise.all([p.waitForEvent('download'),dlg.getByRole('button',{name:'CSV indir',exact:true}).click()]);
  assert.match(dl.suggestedFilename(),/^habits-\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.csv$/);return readFileSync(await dl.path(),'utf8');};
 await dlg.locator('input[type=date]').first().fill(shift(t,-5));
 let csv=await fetchCsv();
 assert(csv.startsWith('﻿habit_id,habit,direction,date,status,value,unit,target,schedule,note,archived'),csv.slice(0,80));
 let rows=csv.replace('﻿','').trim().split('\r\n');
 assert(!csv.includes('Eski alışkanlık'),'archived left out by default');
 const find=(id,d)=>rows.find(r=>r.startsWith(id+',')&&r.includes(','+d+','));
 assert.match(find('coffee',shift(t,-1)),/,avoid,[\d-]+,over_limit,3,kahve,2,daily,"üç, kahve ""çift""",no$/);
 assert.match(find('coffee',shift(t,-2)),/,done,1,kahve,2,daily,,no$/);
 assert.match(find('coffee',shift(t,-3)),/,done,0,kahve,2,/);
 assert.match(find('coffee',shift(t,-4)),/,not_logged,,kahve,2,/,'an unlogged day is never success');
 assert.match(find('read',shift(t,-1)),/'=HYPERLINK/,'formula-like note is neutralised');
 assert(!rows.some(r=>r.includes(','+shift(t,-6)+',')),'date range respected');
 assert(rows.every((r,i)=>i===0||r.split(',').length>=11),'columns present');
 await dlg.getByLabel('Arşivlenmiş alışkanlıkları da ekle').check();
 csv=await fetchCsv();rows=csv.replace('﻿','').trim().split('\r\n');
 assert(rows.some(r=>r.startsWith('old,')&&r.endsWith(',yes')),'archived included on request');
 assert.match(await dlg.locator('[role=status]').innerText(),/\d+ satır/);
 await p.waitForTimeout(100);await p.keyboard.press('Escape');await dlg.waitFor({state:'detached'});
 assert.equal(await p.evaluate(()=>!!document.activeElement?.closest('.hv-page-menu')),true,'focus returns to the page menu');
 console.log('PASS CSV export: header, status vocabulary, over limit, not_logged, formula-safe text, range, archived option');

 // screenshots
 const shot=async name=>{await p.evaluate(()=>window.scrollTo(0,0));await p.waitForTimeout(250);await p.screenshot({path:`${shots}/${name}.png`,fullPage:true});};
 for(const width of [1920,1440,390])for(const theme of ['light','dark']){
  await p.setViewportSize({width,height:width===390?844:1000});
  await p.addInitScript(th=>{localStorage.setItem('sc-theme',th);},theme);
  const tag=`${width}-${theme}`;
  for(const layout of ['grid','list']){
   await p.evaluate(l=>localStorage.setItem('sc-habits-layout',l),layout);
   await open();await p.evaluate(th=>document.documentElement.setAttribute('data-theme',th),theme);
   await shot(`${layout}-sections-${tag}`);
   if(layout==='list')continue;
   await p.locator('.hv-slots button').nth(1).click();await shot(`time-filter-${tag}`);await p.locator('.hv-slots button').first().click();
   await p.locator('#habit-read .hv-disclosure').click();await p.locator('.hv-edit > summary').click();await shot(`detail-controls-${tag}`);await p.locator('.hv-drawer-close').click();
  }
  await p.evaluate(()=>localStorage.setItem('sc-habits-layout','grid'));
  await open();await p.evaluate(th=>document.documentElement.setAttribute('data-theme',th),theme);
  await p.locator('.hv-page-menu button').click();await p.getByRole('button',{name:'Dışa aktar…',exact:true}).click();await p.waitForTimeout(400);await shot(`export-${tag}`);
  await p.keyboard.press('Escape');
 }
 assert.deepEqual(errors,[]);
 console.log('PASS screenshots written to '+shots);
} finally { await b.close();s.stop(); }
