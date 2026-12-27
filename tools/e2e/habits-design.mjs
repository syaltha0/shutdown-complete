// Real-app visual contract for the approved Ledger and Rings compositions.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync} from 'node:fs';
import {launch} from '../lib/browser.mjs';
import {startServer,client} from '../lib/server.mjs';
import {demoAccount,iso} from '../lib/demo.mjs';
import {shift} from '../../client/src/lib/habits.ts';
const out=`${process.env.TEMP ?? '/tmp'}/habits-impl2`;mkdirSync(out,{recursive:true});
const s=await startServer({env:process.env.HABITS_TEST_DIST ? {STATIC_DIR:process.env.HABITS_TEST_DIST} : {}}),b=await launch();
try {
 const api=await demoAccount(client(s.url),{lang:'tr'}),settings=(await api.get('settings')).value;
 const t=iso(new Date()),first=shift(t,-83),names=['Su iç','Kitap oku','Yürüyüş yap','Esneme','İngilizce çalış','Günlük yaz','Ekransız akşam','Günü planla','Meditasyon'];
 const metrics=names.map((name,i)=>({id:'design'+i,name,kind:i===0?'number':'check',trackAsHabit:true,target:i===0?8:null,unit:i===0?'bardak':'',since:first,...(i===0?{after:'Kahvaltıdan sonra'}:i===1?{after:'Yatmadan önce'}:i===8?{pauseRanges:[{from:t,to:shift(t,5)}]}:{})}));
 await api.put('settings',{...settings,metrics});
 const base=(await api.get('day:'+t)).value;
 for(let n=0;n<84;n++){const date=shift(first,n);await api.put('day:'+date,{...base,metrics:Object.fromEntries(metrics.map((h,i)=>[h.id,i===0?(n===83?3:8):n===83?[1,2,4,7].includes(i):(n+i)%7<5])),skippedHabits:[],habitNotes:{}});}
 const c=await b.newContext({reducedMotion:'reduce'});await c.addCookies([{name:'sc_session',value:api.cookie.split('=')[1],url:s.url}]);
 const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
 for(const layout of ['list','grid'])for(const [width,height,theme] of [[1920,1080,'light'],[1920,1080,'dark'],[1440,900,'light'],[390,844,'light'],[390,844,'dark']]){
  await p.setViewportSize({width,height});await p.goto(s.url+'/habits');await p.locator('.hv-ledger[aria-busy=false]').waitFor();
  await p.locator('.hv-layout-toggle button').nth(layout==='list'?1:0).click();
  await p.evaluate(theme=>{document.documentElement.dataset.theme=theme;return document.fonts.ready;},theme);
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${layout} ${width} overflow`);
  assert.equal(await p.locator('.hv-habit').count(),9);
  assert.equal(await p.locator('#habit-design0 .hv-texture-dot').count(),84);
  if(width===390)assert((await p.locator('.hv-search').boundingBox()).width>=150,'phone search keeps a readable width');
  await p.mouse.move(0,0);await p.waitForTimeout(150);await p.screenshot({path:`${out}/${layout}-${width}-${theme}.png`,fullPage:true});
  assert.equal(await p.locator('.habit-add').count(),0);
  assert.equal(await p.locator('#habit-design0 .hv-today').count(),1);
  await p.locator('.hv-primary-add').click();
  await p.locator('#habit-name').scrollIntoViewIfNeeded();
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'add form overflow');
  await p.screenshot({path:`${out}/${layout}-add-${width}-${theme}.png`,fullPage:true});
  await p.locator('.hv-add-actions button[type=button]').click();
 }
 await p.setViewportSize({width:1440,height:900});await p.evaluate(()=>document.documentElement.dataset.theme='light');
 await p.locator('.hv-disclosure').first().click();await p.screenshot({path:`${out}/detail.png`,fullPage:true});await p.locator('.hv-drawer-close').click();
 await p.locator('.hv-primary-add').click();await p.screenshot({path:`${out}/add.png`,fullPage:true});
 await p.locator('#habit-design1 .hv-row-menu > button').click();
 const menu=p.locator('.set-menu-pop');assert.equal(await menu.locator('.kb-pop-head').count(),0);
 assert((await menu.boundingBox()).width<=240);assert.equal(await menu.locator('.set-menu-icon').count(),4);
 assert((await menu.locator('.set-menu-icon svg').first().boundingBox()).width>=15,'leading icons have a readable size');
 assert((await menu.locator('.set-menu-icon svg').first().boundingBox()).height>=15,'leading icons have a readable height');
 await p.screenshot({path:`${out}/menu.png`});await p.keyboard.press('Escape');assert.equal(await menu.count(),0);
 await p.locator('#habit-design1 .hcell.is-today').click();await p.locator('.undo-note').waitFor();
 assert.equal(await p.locator('.undo-note:visible').count(),1);assert.equal(await p.locator('.hv-keys-hint:visible').count(),0);
 await p.screenshot({path:`${out}/undo.png`});
 await p.locator('.hv-page-menu > button').click();assert.equal(await menu.locator('.set-menu-item').count(),1);await p.keyboard.press('Escape');
 await p.goto(s.url+'/settings');await p.locator('.settings .set-menu > button').first().waitFor();
 await p.locator('.settings .set-menu > button').first().click();await menu.waitFor();
 assert.equal(await menu.locator('.kb-pop-head').count(),0);assert((await menu.boundingBox()).width<=240);
 await p.screenshot({path:`${out}/settings-menu.png`});await p.keyboard.press('Escape');assert.equal(await menu.count(),0);
 assert.deepEqual(errors,[]);
 for(const layout of ['list','grid'])for(const [width,theme] of [[1920,'light'],[1920,'dark'],[1440,'light'],[390,'light'],[390,'dark']]){
  const reference=`${process.env.TEMP ?? '/tmp'}/habits-designs/option-${layout==='list'?1:2}-${width===390?'390-light':`1920-${theme}`}.png`;
  const sources=[reference,`${out}/${layout}-${width}-${theme}.png`].map(path=>'data:image/png;base64,'+readFileSync(path).toString('base64'));
  await p.setViewportSize({width:1920,height:1080});await p.setContent(`<html><body style="margin:0;background:#ddd;font:16px sans-serif"><div style="display:grid;grid-template-columns:1fr 1fr;gap:12px"><section>Approved reference<img style="display:block;width:100%" src="${sources[0]}"></section><section>Real app: ${layout}, ${width}, ${theme}<img style="display:block;width:100%" src="${sources[1]}"></section></div></body></html>`);
  await p.screenshot({path:`${out}/compare-${layout}-${width}-${theme}.png`,fullPage:true});
 }
 console.log('PASS design: 15 screenshots and 10 side-by-side comparisons, 10 layout/theme/size combinations, 84 daily dots, compact menu, export/settings menus, single status toast; '+out);
}finally{await b.close();await s.stop();}
