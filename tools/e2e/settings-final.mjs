import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {launch} from '../lib/browser.mjs';
import {client,startServer} from '../lib/server.mjs';
import {demoAccount} from '../lib/demo.mjs';
const srv=await startServer(), browser=await launch();
const dir=(process.env.TEMP ?? '/tmp')+'/087b-visual'; mkdirSync(dir,{recursive:true});
try {
 const api=await demoAccount(client(srv.url),{lang:'tr',history:0});
 await api.put('inbox', { items: [{ id: 'first', text: 'İlk görev', done: false, created: '2026-01-01T09:00:00.000Z' }] }); // the list's tools come with the first task
 const ctx=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
 await ctx.addCookies([{name:'sc_session',value:api.cookie.split('=')[1],url:srv.url}]);
 const p=await ctx.newPage();
 for(const width of [1440,390]) {
  await p.setViewportSize({width,height:width===390?844:900});
  for(const route of ['settings/general','settings/day','settings/focus','settings/calendars','settings/data','settings/account','settings/server','tasks/all','focus#s-focus']) {
   await p.goto(srv.url+'/'+route); await p.waitForTimeout(800);
   if(route==='tasks/all')await p.locator('.tk-tools summary').click();
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),route+' fits');
   await p.screenshot({path:dir+'/'+width+'-'+route.replaceAll('/','-').replace('#','-')+'.png',fullPage:true});
  }
 }
 await p.goto(srv.url+'/tasks/all'); await p.locator('.tk-tools summary').click();
 await p.locator('[aria-labelledby="s-task-reminder"] select').selectOption('10');
 await p.waitForTimeout(1200); assert.equal((await api.get('settings')).value.defaultTaskReminder,10);
 await p.reload();await p.locator('.tk-tools summary').click();assert.equal(await p.locator('[aria-labelledby="s-task-reminder"] select').inputValue(),'10');
 await p.goto(srv.url+'/settings/data');
 const row=p.locator('[aria-labelledby="s-getting-started"]'); await row.locator('button').click();
 assert.equal(await row.locator('.set-menu-item').count(),2);
 await p.keyboard.press('Escape');
 await p.goto(srv.url+'/focus#s-focus');await p.locator('#s-autofocus').waitFor();
 await p.locator('[aria-labelledby="s-autofocus"]').getByRole('switch').check();await p.waitForTimeout(1200);
 assert.equal((await api.get('settings')).value.reminders.autoFocus,true);
 await p.goto(srv.url+'/settings/focus'); assert.equal(await p.locator('#s-autofocus').count(),0);
 await p.goto(srv.url+'/personalize#s-lang');await p.locator('button[lang=en]').click();await p.waitForTimeout(1200);
 await p.screenshot({path:dir+'/general-en.png',fullPage:true});
 console.log('PASS 19 responsive captures; default reminder persistence; two onboarding choices; scheduled focus location and persistence');
}finally{await browser.close();srv.stop();}
