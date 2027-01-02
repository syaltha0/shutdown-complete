import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {launch} from '../lib/browser.mjs';
import {startServer,client} from '../lib/server.mjs';
import {demoAccount} from '../lib/demo.mjs';
const s=await startServer(),b=await launch();
const shots='reports/overview-ahead/after';
mkdirSync(shots,{recursive:true});
try {
 const api=await demoAccount(client(s.url)), settings=(await api.get('settings')).value;
 const context=await b.newContext({reducedMotion:'reduce'});
 await context.addCookies([{name:'sc_session',value:api.cookie.split('=')[1],url:s.url}]);
 const p=await context.newPage();
 await p.clock.install({time:new Date('2026-11-14T12:00:00')});
 for(const state of ['empty','few','many','boundary']) {
  const date=state==='boundary'?'2026-11-28':'2026-11-14';
  await p.clock.setFixedTime(new Date(date+'T12:00:00'));
  const dates=state==='empty'?[]:Array.from({length:state==='many'?7:2},(_,i)=>({id:'date'+i,date:state==='boundary'?`2026-12-${String(i+1).padStart(2,'0')}`:`2026-11-${14+i}`,text:i===2?'Workshop summary and preparation for the international research presentation':'Milestone '+i}));
  if(state==='many') dates.push(...[26,27,28].map(day=>({id:'d'+day,date:`2026-11-${day}`,text:'Later milestone '+day})));
  await api.put('month:2026-11',{goals:[],notes:'',dates:dates.filter(x=>x.date.startsWith('2026-11'))});
  await api.put('month:2026-12',{goals:[],notes:'',dates:dates.filter(x=>x.date.startsWith('2026-12'))});
  await api.put('settings',{...settings,schedule:[],exams:[],countdowns:state==='many'?[{id:'launch',name:'Launch',date:'2026-11-16',repeat:'none'}]:[]});
  for(const [width,height] of [[1440,900],[1366,768],[1904,1015],[390,844]]) for(const theme of ['light','dark']) {
   await p.setViewportSize({width,height});await p.goto(s.url+'/');const tile=p.locator('.b-ahead');await tile.waitFor();await p.waitForTimeout(500);
   await p.evaluate(t=>document.documentElement.dataset.theme=t,theme);
   assert.equal(await tile.locator('.b-calendar>a').count(),14);
   assert.ok(await tile.evaluate(e=>e.scrollHeight<=e.clientHeight+1&&e.scrollWidth<=e.clientWidth+1),'fits '+state+' '+width);
   assert.equal(await tile.locator('.b-events>a').count(),state==='many'?2:0,'Only events outside the calendar appear below it');
   if(state==='few') assert.match(await tile.locator('.b-calendar').textContent(),/Milestone 0/);
   if(state==='many') {
    const day=tile.locator('a[href="/day/2026-11-16"]');
    assert.match(await day.textContent(),/\+1/);
    assert.match(await day.getAttribute('title'),/international research presentation.*Launch/);
   }
   for(const bar of await tile.locator('.b-calendar em').all()) assert.match(await bar.locator('..').getAttribute('title'),/planned blocks/);
   if(width>860) assert.ok(await tile.locator('.b-calendar a').evaluateAll(cells=>cells.every(cell=>{
    const label=cell.querySelector('.b-ahead-event'),bar=cell.querySelector('em');
    return !label || label.getBoundingClientRect().bottom <= (bar?.getBoundingClientRect().top ?? cell.getBoundingClientRect().bottom-2);
   })),'Event names stay inside cells and above load bars');
   assert.equal(await tile.locator('.b-ahead-over').count(),state==='empty'?1:0);
   if(width===390 && state!=='empty') assert.equal(await tile.locator('.b-calendar i.on').first().evaluate(e=>getComputedStyle(e).display),'block');
   await p.screenshot({path:`${shots}/${state}-${width}-${theme}.png`,fullPage:true});
  }
  const href=await p.locator('.b-calendar>a').first().getAttribute('href');await p.locator('.b-calendar>a').first().click();await p.waitForURL('**'+href);
 }
 for (const enabled of [true,false]) {
  await api.put('settings',{...settings,features:{...settings.features,exams:enabled},exams:[{id:'qa-exam',name:'QA visibility exam',date:'2026-11-29',subject:'QA',topics:[],daily:30,session:30,days:[0],from:540,to:1020,review:0}]});
  await p.goto(s.url+'/');await p.locator('.b-ahead').waitFor();
  // the settings document can land after the tile first paints: wait for the exam (or give it time to appear) before counting
  const exam=p.locator('.b-ahead').getByText('QA visibility exam',{exact:true});
  if(enabled) await exam.waitFor({state:'attached',timeout:10000}); else await p.waitForTimeout(1500);
  assert.equal(await exam.count(),enabled?1:0);
  await p.goto(s.url+'/countdown');await p.locator('h1').waitFor();
  assert.equal(await p.getByText('QA visibility exam',{exact:true}).count(),enabled?1:0);
 }
 // an event of several whole days is on each of them, those before today included, and gives way to what is on one day
 const event=(uid,title)=>({uid,title,start:0,end:1440,allDay:true,cal:'c'}),days={};
 for(let d=10;d<=29;d++) days[`2026-11-${d}`]=[event('finals','Finals')];
 days['2026-11-09']=[event('over','Already over')];
 days['2026-11-18'].push(event('trip','Trip'));
 await p.route('**/api/calendar?*',r=>{const q=new URL(r.request().url()).searchParams;return r.fulfill({json:{days:Object.fromEntries(Object.entries(days).filter(([d])=>d>=q.get('from')&&d<=q.get('to'))),errors:[]}});});
 await api.put('month:2026-11',{goals:[],notes:'',dates:[]});
 await api.put('settings',{...settings,schedule:[],exams:[],countdowns:[],calendars:[{id:'c',name:'Uni',url:'https://example.com/c.ics'}]});
 await p.clock.setFixedTime(new Date('2026-11-14T12:00:00'));await p.setViewportSize({width:1440,height:900});await p.goto(s.url+'/');
 await p.locator('.b-ahead').getByText('Finals',{exact:true}).first().waitFor();
 const labels=await p.locator('.b-calendar>a').evaluateAll(l=>l.map(a=>a.querySelector('.b-ahead-event')?.textContent??''));
 assert.deepEqual(labels,['',...Array(8).fill('Finals'),'Trip+1',...Array(4).fill('Finals')]);
 assert.equal(await p.locator('.b-events>a').count(),0,'An event already in the calendar is not listed below it');
 await p.screenshot({path:`${shots}/several-days.png`});
 console.log('PASS Ahead: 32 screenshots, four datasets, responsive fit and day routes');
} finally {await b.close();s.stop();}
