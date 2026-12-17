import { saveSettings } from '../lib/settings.mjs';
import assert from 'node:assert/strict';
import {launch} from '../lib/browser.mjs';
import {client,startServer} from '../lib/server.mjs';
import {demoAccount} from '../lib/demo.mjs';
const srv=await startServer(), browser=await launch();
let checks=0;
const equal=(a,b)=>{assert.deepEqual(a,b);checks++;};
try {
 const api=await demoAccount(client(srv.url),{lang:'en',history:0});
 await api.put('week:2026-W48',{items:[{id:'old',text:'Existing Monday plan',done:false}],notes:''});
 const ctx=await browser.newContext({viewport:{width:1440,height:1000}});
 await ctx.addCookies([{name:'sc_session',value:api.cookie.split('=')[1],url:srv.url}]);
 await ctx.clock.install({time:new Date('2026-11-29T12:00:00')});
 const p=await ctx.newPage();
 const go=async path=>{await saveSettings(p);await p.goto(srv.url+(path === '/settings' ? '/personalize#s-week-start' : path));await p.locator(path === '/settings' ? '#s-week-start' : 'h1').first().waitFor();};
 const choose=async name=>{await go('/settings');await p.locator('[aria-labelledby=s-week-start]').getByRole('button',{name,exact:true}).click();await saveSettings(p);await p.waitForTimeout(900);};
 for(const [name,start,monthFirst,order] of [
  ['Monday','2026-11-30','2026-10-26',['Mon','Tue','Wed','Thu','Fri','Sat','Sun']],
  ['Sunday','2026-11-29','2026-11-01',['Sun','Mon','Tue','Wed','Thu','Fri','Sat']],
  ['Saturday','2026-11-28','2026-10-31',['Sat','Sun','Mon','Tue','Wed','Thu','Fri']],
 ]) {
  await choose(name);
  equal((await api.get('settings')).value.weekStart ?? 1, name==='Monday'?1:name==='Sunday'?0:6);
  await go('/week/2026-W49');
  equal(await p.locator('.dayrow:not(.head) .d b').allTextContents(),order);
  const days=await p.locator('a.dayrow').evaluateAll(es=>es.map(e=>e.getAttribute('href').slice(-10)));
  equal(days[0],start);equal(days.length,7);
  const a=new Date(start+'T12:00:00'),z=new Date(days[6]+'T12:00:00');
  const left=a.toLocaleDateString('en-GB',a.getMonth()===z.getMonth()?{day:'numeric'}:{day:'numeric',month:'long'});
  const right=z.toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'});
  assert((await p.locator('.title-row .sub').innerText()).includes(left+'\u2013'+right));checks++;
  await go('/month/2026-11');
  equal(await p.locator('.cal-row.head > span:not(.wk)').allTextContents(),order);
  equal(await p.locator('a.cal-day').first().getAttribute('href'),'/day/'+monthFirst);
  await go('/metrics');await p.getByRole('button',{name:'Exercise',exact:true}).click();
  const heads=p.locator('.daygrid .dg-head .dg-cells').first();
  // Check metrics supplies the habit month grid using the same weekday order.
  await heads.waitFor(); equal((await heads.innerText()).replace(/\s/g,''),order.map(x=>x.slice(0,2)).join(''));
  await go('/habits/2026-11');await p.locator('.hv-name').first().click();await p.locator('.hv-map-cell').first().waitFor();
  equal((await p.locator('.hv-map-cell').first().getAttribute('title')).startsWith(name),true);
 }
 await choose('Sunday');
 await p.locator('a.rail-item[href="/week/2026-W49"]').first().click();
 await p.waitForURL('**/week/2026-W49');equal(new URL(p.url()).pathname,'/week/2026-W49');
 await go('/plan/2026-W49');
 await p.locator('.welcome-foot .primary').click();
 await p.locator('.welcome-foot .primary').click();
 const adder=p.locator('.checklist .adder input').first();await adder.fill('Sunday saved plan');await adder.press('Enter');
 await p.locator('.welcome-foot .primary').click();await p.locator('.welcome-foot .primary').click();await p.waitForURL('**/week/2026-W49');await p.waitForTimeout(1000);
 equal((await api.get('week:2026-W49')).value.items.some(x=>x.text==='Sunday saved plan'),true);
 await go('/week/2026-W49');await saveSettings(p);await p.reload();await p.locator('.checklist').first().waitFor();equal(await p.locator('.checklist textarea').evaluateAll(es=>es.some(e=>e.value==='Sunday saved plan')),true);
 await choose('Monday');await go('/week/2026-W48');
 equal((await api.get('week:2026-W48')).value.items[0].text,'Existing Monday plan');
 equal(await p.locator('.checklist textarea').first().inputValue(),'Existing Monday plan');
 console.log(`Week start: ${checks} checks passed (Monday, Sunday, Saturday; ISO keys preserved).`);
} finally {await browser.close();srv.stop();}
