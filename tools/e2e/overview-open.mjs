import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';
const s = await startServer(), b = await launch();
const dir = 'reports/shots/overview-open';
mkdirSync(dir, { recursive: true });
try {
 const api = await demoAccount(client(s.url), { lang: 'en' });
 const ctx = await b.newContext({ reducedMotion: 'reduce' });
 await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
 const p = await ctx.newPage();
 const time = new Date(); time.setHours(20,0,0,0);
 await p.clock.install({ time });
 const key = 'day:' + iso(time), original = (await api.get(key)).value;
 const settings = (await api.get('settings')).value;
 await api.put('settings', { ...settings, schedule: [], metrics: [{id:'measure',name:'Deep focus',kind:'number'}], features:{...settings.features,metrics:true,inbox:true} });
 for (const state of ['empty','one','done','few','many','shutdown','inbox']) {
  const count = state === 'few' ? 3 : state === 'many' ? 12 : state === 'one' ? 1 : 0;
  await api.put(key, {...original, columns:[{id:'main',blocks:[]}], tasks:Array.from({length:state==='done'?3:count},(_,i)=>({id:'task'+i,text:'Review the next step '+i,done:state==='done'})),metrics:state==='few'?{}:{measure:0},shutdown:{done:state!=='shutdown',at:null,steps:{}}});
  await api.put('inbox',{items:state==='inbox'?[{id:'done',text:'Finished task',done:true,due:iso(time)},{id:'future',text:'Future task',done:false,due:'2099-12-31'},{id:'incoming',text:'Due task',done:false,due:iso(time)}]:[]});
  for (const [width,height] of [[1440,900],[390,844]]) for (const theme of ['light','dark']) {
   await p.setViewportSize({width,height}); await p.goto(s.url+'/');
   const tile=p.locator('.b-today'); await tile.waitFor(); await p.waitForTimeout(300);
   await p.evaluate(t=>document.documentElement.dataset.theme=t,theme);
   assert.ok(await tile.evaluate(e=>e.scrollWidth<=e.clientWidth+1&&e.scrollHeight<=e.clientHeight+1),state+' fits '+width);
   // whole rows only: tasks that do not fit wait behind one "+n more" row
   {const shown=await tile.locator('input.check').count();if(shown<count){assert.ok(shown>=1);assert.ok((await tile.locator('.b-today-more').innerText()).includes('+'+(count-shown)));}else assert.equal(shown,count);}
   if(state==='done') {
    assert.match(await tile.innerText(),/All done for today/);
    assert.equal(await tile.locator('.b-open-done s').count(),3);
   }
   if(state==='empty') assert.equal(await tile.locator('.b-round-action[data-layout=stack]').count(),1);
   if(state==='few') {
    assert.equal(await tile.locator('.b-tasks-ring').count(),0);
    for(const link of await tile.locator('.b-open-go').all()) assert.ok((await link.getAttribute('aria-label')).length>8);
    const gap=await tile.evaluate(e=>e.querySelector('.b-today-add').getBoundingClientRect().top-e.querySelector('.b-today-content').getBoundingClientRect().bottom);
    assert.ok(gap<=8,'Add action follows content');
   }
   if(state==='shutdown') assert.equal(await tile.locator('.due').count(),1);
   if(state==='inbox') {
    assert.match(await tile.innerText(),/Tasks: 1 due today/);
    assert.equal(await p.locator('a.rail-item[href="/tasks"] .count').innerText(),'1');
    await tile.locator('a[href="/tasks/today"]').click();
    await p.waitForURL('**/tasks/today');
    // the Tasks screen loads on demand; wait for it before checking the selected view
    await p.locator('.tk-views button[data-drop="today"][aria-current="page"]').waitFor({ state: 'attached' });
    assert.equal(await p.locator('.tk-views button[data-drop="today"][aria-current="page"]').count(),1);
    await p.goto(s.url+'/');
    await tile.waitFor();
   }
   await p.screenshot({path:`${dir}/${state}-${width}-${theme}.png`,fullPage:true});
  }
  if(state==='few') {
   await p.locator('.b-today input.check').first().click();
   await p.getByRole('button',{name:'Undo',exact:true}).click();
   assert.equal(await p.locator('.b-today input.check').count(),3);
   await p.locator('.b-today :is(.b-round-action, .b-today-add)').click();
   const capture = p.locator('dialog.quick-capture').getByRole('textbox');
   await capture.fill('Captured from overview'); await capture.press('Enter');
   await p.clock.runFor(1500); await p.waitForTimeout(400);
   assert.ok((await api.get(key)).value.tasks.some(x=>x.text==='Captured from overview'));
   await p.locator('.b-today input.check').first().click(); await p.clock.runFor(1500); await p.waitForTimeout(400);
   assert.equal((await api.get(key)).value.tasks[0].done,true);
   await p.getByRole('button',{name:'Undo',exact:true}).click(); await p.clock.runFor(1500); await p.waitForTimeout(400);
   assert.equal((await api.get(key)).value.tasks[0].done,false);
  }
 }
 console.log('PASS Today open items: seven states, 28 screenshots, fit, completion, undo and capture');
} finally { await b.close(); s.stop(); }


