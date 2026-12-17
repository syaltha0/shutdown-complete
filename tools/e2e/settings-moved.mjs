import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';
const srv=await startServer(), browser=await launch();
try {
 const api=await demoAccount(client(srv.url),{lang:'tr'}),ctx=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
 await ctx.addCookies([{name:'sc_session',value:api.cookie.split('=')[1],url:srv.url}]);
 await ctx.addInitScript(()=>localStorage.setItem('sc-theme','light'));
 const p=await ctx.newPage(),dir='C:/Users/ulasn/AppData/Local/Temp/settings-review/moved';await mkdir(dir,{recursive:true});
 const date=iso(new Date());
 for(const width of [1440,390]) {
  await p.setViewportSize({width,height:900});
  for(const [name,path,id] of [['settings','/settings','s-task-settings'],['metrics','/metrics#s-metrics','s-metrics'],['shutdown','/shutdown/'+date+'#s-ritual','s-ritual'],['templates','/templates','s-tpl']]) {
   await p.goto(srv.url+path);await p.locator('#'+id).waitFor();
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' overflow '+width);
   if(name==='settings') {assert.equal(await p.locator('#s-focus,#s-metrics,#s-ritual,#s-tpl,.settings-section-search,.settings-section-select').count(),0);if(width===1440)console.log('Settings height: '+await p.evaluate(()=>document.documentElement.scrollHeight));}
   await p.screenshot({path:dir+'/'+name+'-'+width+'.png',fullPage:true});
  }
 }
 await p.setViewportSize({width:1440,height:900});
 for(const [label,id] of [['Metrikleri d\u00fczenle','s-metrics'],['Ad\u0131mlar\u0131 d\u00fczenle','s-ritual'],['\u015eablonlar\u0131 d\u00fczenle','s-tpl'],['Odak ayarlar\u0131','s-focus']]) {
  await p.goto(srv.url+'/settings');await p.locator('#s-task-settings').waitFor();await p.keyboard.press('Control+k');await p.locator('dialog[open] [role=combobox]').fill(label);await p.getByRole('option',{name:label,exact:true}).click();await p.locator('#'+id).waitFor();
 }
 console.log('Command palette: all four moved editors open.');
 console.log('Moved screens: eight Turkish light screenshots; no overflow; removed sections and search absent.');
} finally {await browser.close();srv.stop();}
