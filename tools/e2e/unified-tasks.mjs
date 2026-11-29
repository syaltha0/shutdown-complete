import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';
const s = await startServer(), b = await launch();
try {
 const api = await demoAccount(client(s.url), {lang:'en'});
 const date = iso(new Date()), key = 'day:'+date;
 const day = (await api.get(key)).value, settings = (await api.get('settings')).value;
 await api.put(key,{...day,tasks:[{id:'daily',text:'Day task',done:false}]});
 await api.put('inbox',{items:[{id:'listed',text:'Listed task',done:false,due:date},{id:'repeat',text:'Weekly task',done:false,due:date,repeat:{every:1,unit:'week'}}]});
 const ctx = await b.newContext();
 await ctx.addCookies([{name:'sc_session',value:api.cookie.split('=')[1],url:s.url}]);
 const p = await ctx.newPage();
 await api.put('settings',{...settings,unifiedTasks:false,features:{...settings.features,inbox:true}});
 await p.goto(s.url+'/'); await p.locator('.b-today').waitFor();
 // the inbox document loads after the day card; wait for its count instead of reading the first paint
 await p.locator('.b-today').getByText(/Tasks: 2 due today/).waitFor({timeout:10000}).catch(()=>{});
 assert.match(await p.locator('.b-today').innerText(),/Tasks: 2 due today/);
 assert.equal(await p.locator('.b-today input.check').count(),1);
 await api.put('settings',{...settings,unifiedTasks:true,features:{...settings.features,inbox:true}});
 await p.reload(); await p.locator('.b-today').waitFor(); await p.waitForFunction(()=>document.querySelectorAll('.b-today input.check').length===3,null,{timeout:10000}).catch(()=>{});
 assert.equal(await p.locator('.b-today input.check').count(),3);
 assert.doesNotMatch(await p.locator('.b-today').innerText(),/Tasks: .*due today/);
 await p.getByRole('checkbox',{name:'Listed task',exact:false}).click();
 await p.getByRole('button',{name:'Undo',exact:true}).click();
 assert.equal(await p.locator('.b-today input.check').count(),3);
 await p.goto(s.url+'/day/'+date); await p.locator('.unified-tasks').waitFor();
 assert.match(await p.locator('.day-tasks').innerText(),/0\/3|0 of 3/);
 await p.getByRole('checkbox',{name:'Listed task',exact:false}).click();
 await p.waitForTimeout(1800);
 assert.equal((await api.get('inbox')).value.items.find(x=>x.id==='listed').done,true);
 assert.equal((await api.get(key)).value.tasks.length,1);
 await p.getByRole('checkbox',{name:'Weekly task',exact:false}).click(); await p.waitForTimeout(1800);
 const repeat=(await api.get('inbox')).value.items.find(x=>x.id==='repeat');
 assert.ok(repeat.due>date); assert.equal(repeat.doneCount,1);
 const tomorrow=new Date();tomorrow.setDate(tomorrow.getDate()+1);
 await p.goto(s.url+'/day/'+iso(tomorrow)); await p.locator('.day-tasks').waitFor();
 assert.equal(await p.locator('.unified-tasks').count(),0);
 console.log('Unified tasks: all checks passed');
} finally {await b.close(); s.stop();}


