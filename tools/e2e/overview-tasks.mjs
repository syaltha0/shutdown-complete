import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';
const s = await startServer(), b = await launch();
try {
 const api = await demoAccount(client(s.url));
 const context = await b.newContext({ reducedMotion: 'reduce' });
 await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
 const p = await context.newPage(), key = 'day:' + iso(new Date()), base = (await api.get(key)).value;
 mkdirSync('reports/shots/overview-tasks', { recursive: true });
 for (const [state, count, done] of [['empty',0,0],['partial',3,1],['complete',3,3],['many',24,2]]) {
  const tasks = Array.from({length:count},(_,i)=>({id:'task-'+i,text:i===done?'Review the project proposal and send the final detailed notes to the team':'Task '+(i+1),done:i<done}));
  await api.put(key,{...base,tasks});
  for (const [width,height] of [[1440,900],[390,844]]) for (const theme of ['light','dark']) {
   await p.setViewportSize({width,height}); await p.goto(s.url); const tile=p.locator('.b-today'); await tile.waitFor();
   await p.evaluate(t=>document.documentElement.dataset.theme=t,theme); await p.evaluate(()=>document.fonts.ready);
   if (count) {
   await p.waitForFunction(expected => document.querySelector('.b-today [role=progressbar]')?.getAttribute('aria-valuenow') === String(expected), done);
   // whole rows only: open tasks that do not fit wait behind one "+n more" row
   {const shown=await tile.locator('input[type=checkbox]').count(),open=count-done;if(shown<open){assert.ok(shown>=1);assert.ok((await tile.locator('.b-today-more').innerText()).includes('+'+(open-shown)));}else assert.equal(shown,open);}
   assert.equal(await tile.locator('[role=progressbar]').getAttribute('aria-valuenow'),String(done));
   } else assert.ok(await tile.locator(':is(.b-round-action, .b-today-add)').first().waitFor({timeout:10000}).then(()=>true,()=>false),'Empty tile offers one round add action');
   assert.ok(await tile.evaluate(e=>e.scrollHeight<=e.clientHeight+1 && e.scrollWidth<=e.clientWidth+1),'Tile fits '+state+' '+width);
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No horizontal overflow');
   await p.screenshot({path:`reports/shots/overview-tasks/${state}-${width}-${theme}.png`,fullPage:true});
  }
  if(state==='empty') {
   // the round action opens a small dialog that adds straight onto today's list
   await p.locator('.b-today :is(.b-round-action, .b-today-add)').click();
   const capture = p.locator('dialog.quick-capture').getByRole('textbox');
   await capture.fill('Round action task');
   await capture.press('Enter');
   await assertEventually(async()=>assert.deepEqual((await api.get(key)).value.tasks.map(x=>x.text),['Round action task']));
   await api.put(key,{...base,tasks:[]});
  }
  if(state==='partial') {
   await p.locator('.b-today input').first().click();
   await assertEventually(async()=>assert.equal((await api.get(key)).value.tasks[1].done,true));
   await p.getByRole('button',{name:'Undo',exact:true}).click();
   await assertEventually(async()=>assert.equal((await api.get(key)).value.tasks[1].done,false));
   await p.reload(); await p.locator('.b-today').waitFor();
   assert.equal(await p.locator('.b-today [role=progressbar]').getAttribute('aria-valuenow'),'1');
  }
  // Every task stays reachable: the ones that do not fit are behind the "+n more" row, which opens the day.
  if(count-done>5 && await p.locator('.b-today-more').count()){
   const more=p.locator('.b-today-more a');
   assert.ok(await more.isVisible(),'more row visible');
   assert.equal(await more.getAttribute('href'),'/day/'+iso(new Date()));
  }
 }
 console.log('PASS Tasks today: 16 screenshots, four states, completion persisted, undo persisted, full task list, internal scroll, fit');
} finally { await b.close(); s.stop(); }
async function assertEventually(check) { for(let i=0;i<30;i++){try{await check();return;}catch(e){if(i===29)throw e;await new Promise(r=>setTimeout(r,100));}} }
