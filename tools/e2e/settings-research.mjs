import { saveSettings } from '../lib/settings.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';
const srv = await startServer(), browser = await launch();
const dir = 'C:/Users/ulasn/AppData/Local/Temp/settings-review/research';
await mkdir(dir, { recursive: true });
try {
 const api = await demoAccount(client(srv.url), { lang: 'tr', history: 0 });
 const ctx = await browser.newContext({ viewport:{width:1440,height:900}, timezoneId:'Europe/Istanbul' });
 await ctx.addCookies([{name:'sc_session',value:api.cookie.split('=')[1],url:srv.url}]);
 const p = await ctx.newPage();
 await p.addInitScript(()=>localStorage.setItem('sc-motion','reduce'));
 const original=(await api.get('settings')).value;
 const settings={...original,defaultCaptureList:'chosen',newTaskPosition:'top',dailyWorkloadHours:1};
 await api.put('settings',settings);
 await api.put('inbox',{items:[{id:'old',text:'Existing',done:false,list:'chosen'}],lists:[{id:'chosen',name:'Chosen'}]});
 const saveShot=async(name)=>{for(const [w,h] of [[1440,900],[390,844]]) {await p.setViewportSize({width:w,height:h});if(name==='general')await p.locator('#s-date-format').evaluate(el=>el.scrollIntoView({block:'start'}));if(name==='day')await p.locator('#s-workload').evaluate(el=>el.scrollIntoView({block:'start'}));await p.waitForTimeout(500);await p.screenshot({path:`${dir}/${name}-${w}.png`});}await p.setViewportSize({width:1440,height:900});};
 await saveSettings(p);await p.goto(srv.url+'/tasks/all');
 await p.locator('.tk-tools summary').click();
 await saveShot('tasks');
 const capture=async(text)=>{await p.keyboard.press('Escape');await saveSettings(p);await p.goto(srv.url+'/tasks/all'); const input=p.locator('.tk-add input').first(); await input.fill(text);await input.press('Enter');await p.waitForTimeout(1000);};
 await capture('Captured top');
 let inbox=(await api.get('inbox')).value;
 assert.equal(inbox.items[0].text,'Captured top');assert.equal(inbox.items[0].list,'chosen');
 await saveSettings(p);await p.goto(srv.url+'/tasks/inbox');await p.locator('#tk-new').fill('Explicit Inbox');await p.locator('#tk-new').press('Enter');await p.waitForTimeout(1000);const explicit=(await api.get('inbox')).value.items.find(t=>t.text==='Explicit Inbox');assert(explicit);assert.equal(explicit.list,undefined);
 await api.put('settings',{...settings,newTaskPosition:'bottom'});await saveSettings(p);await p.reload();
 await capture('Captured bottom');inbox=(await api.get('inbox')).value;assert.equal(inbox.items.at(-1).text,'Captured bottom');
 await api.put('inbox',{...inbox,lists:[]});await saveSettings(p);await p.reload();await capture('Fallback');
 assert.equal((await api.get('inbox')).value.items.at(-1).list,undefined);
 const date='2026-12-03';
 await api.put('day:'+date,{columns:[{from:null,closedAt:null,blocks:[{id:'b',start:540,end:660,label:'Work',kind:'deep',note:''}]}],tasks:[],notes:'Spelling',metrics:{},shutdown:{done:false,at:null,steps:{}}});
 await saveSettings(p);await p.goto(srv.url+'/day/'+date);await p.locator('[data-testid=workload-warning]').waitFor();
 assert.equal(await p.locator('.notes-area').getAttribute('spellcheck'),'true');await saveShot('workload');
 await api.put('settings',{...settings,dailyWorkloadHours:2,spellcheckNotes:false});await saveSettings(p);await p.reload();await p.locator('.notes-area').waitFor();
 assert.equal(await p.locator('[data-testid=workload-warning]').count(),0);assert.equal(await p.locator('.notes-area').getAttribute('spellcheck'),'false');
 await saveSettings(p);await p.goto(srv.url+'/personalize');await saveShot('general');
 await saveSettings(p);await p.goto(srv.url+'/settings/day');await p.locator('#s-workload').scrollIntoViewIfNeeded();await saveShot('day');
 for(const [format,expected] of [['dmy','03.12.2026'],['mdy','12/03/2026'],['iso','2026-12-03'],['language','03.12.2026']]) {
  await api.put('settings',{...settings,dateFormat:format,exceptions:[{id:'test',from:date,to:date,label:'Date test',applies:'all'}]});await saveSettings(p);await p.reload();
  // The selected format is shown in the exceptions summary.
  await saveSettings(p);await p.goto(srv.url+'/day/'+date);await p.locator('.notes-area').waitFor();
  assert((await p.locator('body').innerText()).includes(expected));
 }
 const stored=await ctx.storageState();const next=await browser.newContext({storageState:stored,timezoneId:'America/New_York'});const q=await next.newPage();await q.goto(srv.url+'/day/'+date);await q.locator('[data-testid=zone-notice]').waitFor();assert((await q.locator('[data-testid=zone-notice]').innerText()).includes('Europe/Istanbul'));await next.close();
 await p.evaluate(()=>localStorage.setItem('sc-device-time-zone','America/New_York'));await saveSettings(p);await p.reload();await p.locator('[data-testid=zone-notice]').waitFor();await saveShot('zone');
 await p.locator('[data-testid=zone-notice] button').click();assert.equal(await p.locator('[data-testid=zone-notice]').count(),0);
 console.log('Research settings: capture destination and deletion fallback, top/bottom insertion, four date formats, workload boundary, time-zone notice dismissal and spellcheck toggling passed.');
} finally {await browser.close();srv.stop();}
