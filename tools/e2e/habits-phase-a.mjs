import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {launch} from '../lib/browser.mjs';
import {startServer,client} from '../lib/server.mjs';
import {demoAccount,iso} from '../lib/demo.mjs';
import {habitStats,shift,habitState,planned} from '../../client/src/lib/habits.ts';
import {habitsDue} from '../../server/src/push.mjs';

const t=iso(new Date()), days=Array.from({length:30},(_,i)=>shift(t,i-29));
const habit={id:'water',name:'Su iç',kind:'number',trackAsHabit:true,target:8,unit:'bardak',since:days[0]};
const paused={...habit,kind:'check',id:'pause',name:'Yürüyüş',target:null,pauseRanges:[{from:shift(t,-3),to:shift(t,-1)}]};
const doc=()=>({metrics:{pause:true,water:8}});
assert.equal(habitStats(paused,days,doc,t).total,27);
assert.equal(habitStats(paused,days,doc,t).streak,27);
assert.equal(habitState(habit,{metrics:{water:7}}),'empty');
assert.equal(habitState(habit,{metrics:{water:8}}),'done');
const quota={...habit,frequency:{mode:'monthly',count:8}};
assert.equal(habitStats(quota,[t],doc,t).total,8);
const interval={...habit,frequency:{mode:'interval',count:3,anchor:shift(t,-1)}};
assert.equal(planned(interval,t),false);assert.equal(planned(interval,shift(t,2)),true);
const historic={...habit,target:10,ruleHistory:[{from:t,target:8}]};
assert.equal(habitState(historic,doc(),shift(t,-1)),'done');assert.equal(habitState(historic,doc(),t),'empty');
assert.equal(habitsDue({metrics:[{...habit,remindAt:'09:00'}]},t,540,doc).length,0);
console.log('PASS phase A rules: amount target, pause neutral/streak, monthly quota, anchored interval, effective target history, reminder eligibility');
const s=await startServer({env:process.env.HABITS_TEST_DIST?{STATIC_DIR:process.env.HABITS_TEST_DIST}:{}}),b=await launch();
const shots=process.env.HABITS_SCREENSHOTS??`${process.env.TEMP}/habits-cards`;mkdirSync(shots,{recursive:true});
try {
 const api=await demoAccount(client(s.url),{lang:'tr'}),settings=(await api.get('settings')).value;
 const check={id:'read',name:'20 sayfa oku',kind:'check',target:null,unit:'',since:days[0]};
 const metrics=[check,habit,paused,{...check,id:'month',name:'Yüzme',frequency:{mode:'monthly',count:8}},{...check,id:'interval',name:'Esneme',frequency:{mode:'interval',count:3,anchor:shift(t,-1)}}];
 await api.put('settings',{...settings,metrics});
 const base=(await api.get('day:'+t)).value;
 for(const [i,d] of days.entries())await api.put('day:'+d,{...base,metrics:{read:i%5!==0,water:3,pause:i%3!==0,month:i%6===0},habitNotes:i===28?{read:'Akşam okudum'}:{}});
 const c=await b.newContext({locale:'tr',reducedMotion:'reduce'});await c.addCookies([{name:'sc_session',value:api.cookie.split('=')[1],url:s.url}]);const p=await c.newPage();
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.goto(s.url+'/habits');await p.locator('.hv-ledger[aria-busy=false]').waitFor();
 const water=p.locator('#habit-water');
 for(let i=0;i<5;i++)await water.getByRole('button',{name:'Su iç +',exact:true}).click();
 assert.equal(await water.locator('.is-today').getAttribute('aria-pressed'),'true');
 await water.getByRole('button',{name:'Su iç / Değer',exact:true}).click();await p.locator('.hv-entry input[type=number]').fill('2');await p.locator('.hv-entry textarea').fill('İki bardak');await p.locator('.hv-entry button[type=submit]').click();
 assert.equal(await water.locator('.is-today').getAttribute('aria-pressed'),'false');assert.equal(await water.locator('.is-today .hv-note-dot').count(),1);
 await p.waitForTimeout(650);await p.reload();await p.locator('.hv-ledger[aria-busy=false]').waitFor();assert.match(await water.locator('.hv-amount').innerText(),/2 \/ 8/);
 await water.locator('.hv-disclosure').click();assert.match(await water.locator('.hv-notes').innerText(),/İki bardak/);await water.locator('.hv-disclosure').click();
 // Pause through the public editor, retaining the previous closed range.
 await p.locator('#habit-pause .hv-row-menu button').first().click();await p.getByRole('button',{name:'Duraklat',exact:true}).click();await p.locator('.hv-entry input[type=date]').last().fill(shift(t,4));await p.locator('.hv-entry button[type=submit]').click();
 assert.ok(await p.locator('#habit-pause .hv-today').isDisabled());await p.locator('#habit-pause .hv-disclosure').click();
 console.log('PASS phase A UI: increments to target, exact amount, dated note marker/detail/persistence, pause date editor disables today');
 for(const layout of ['Liste','Izgara']) {
  await p.getByRole('button',{name:layout,exact:true}).click();
  await p.reload();await p.locator('.hv-ledger[aria-busy=false]').waitFor();
  assert.equal(await p.getByRole('button',{name:layout,exact:true}).getAttribute('aria-pressed'),'true');
  const check=p.locator('#habit-read .hv-today'), before=await check.getAttribute('aria-pressed');await check.click();
  assert.notEqual(await check.getAttribute('aria-pressed'),before);
  await p.locator('#habit-read .hv-disclosure').click();await p.locator('#detail-read').waitFor();await p.locator('#habit-read .hv-disclosure').click();
 }
 console.log('PASS layout: grid/list persistence, today control and detail in both layouts');
 for(const [width,height] of [[1920,1080],[1440,900],[390,844]])for(const theme of ['light','dark']) {
  await p.setViewportSize({width,height});await p.emulateMedia({colorScheme:theme});await p.evaluate(theme=>{localStorage.setItem('sc-theme','system');document.documentElement.dataset.theme=theme;},theme);
  const shot=async name=>{await p.locator('.hv-ledger[aria-busy=false]').waitFor();await p.evaluate(()=>document.fonts.ready);await p.waitForTimeout(200);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' overflow');await p.screenshot({path:`${shots}/${name}-${width}-${theme}.png`,fullPage:true});};
  await shot('grid-amount-paused');
  assert.equal(await water.locator('.hv-texture-dot').count(),84);
  assert.equal(await water.locator('.hv-mini .hv-map-cell').count(),0);
  if(width===390)assert.ok((await p.locator('.hv-primary-add').boundingBox()).height<=64);
  await p.getByRole('button',{name:'Liste',exact:true}).click();await shot('list-amount-paused');await p.getByRole('button',{name:'Izgara',exact:true}).click();
  await water.locator('.hv-disclosure').click();await shot('detail');await water.locator('.hv-disclosure').click();
  await p.locator('.hv-primary-add').click();await shot('add');await p.reload();await water.locator('.hv-name').waitFor();
  await water.getByRole('button',{name:'Su iç / Değer',exact:true}).click();await shot('note');await p.getByRole('dialog').getByRole('button',{name:'Kapat',exact:true}).click();
  await p.getByRole('button',{name:'Ay',exact:true}).click();await shot('month');await p.reload();await water.locator('.hv-name').waitFor();
 }
 await api.put('settings',{...settings,metrics:[]});
 for(const [width,height] of [[1920,1080],[1440,900],[390,844]])for(const theme of ['light','dark']) {await p.setViewportSize({width,height});await p.emulateMedia({colorScheme:theme});await p.goto(s.url+'/habits');await p.locator('.hv-primary-add').waitFor();await p.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);await p.screenshot({path:`${shots}/empty-${width}-${theme}.png`,fullPage:true});}
 assert.deepEqual(errors,[]);await c.close();console.log('PASS phase A visual matrix: 42 screenshots, TR 1920/1440/390 light/dark, grid/list/amount/paused/detail/add/note/month/empty');
}finally{await b.close();await s.stop();}
