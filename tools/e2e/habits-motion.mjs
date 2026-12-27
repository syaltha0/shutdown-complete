// Disclosure, motion preferences and month geometry against an isolated real app.
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {launch} from '../lib/browser.mjs';
import {startServer,client} from '../lib/server.mjs';
import {demoAccount,iso} from '../lib/demo.mjs';
import {shift} from '../../client/src/lib/habits.ts';
const out=process.env.TOGETHER_SHOTS ?? `${process.env.TEMP ?? '/tmp'}/habits-motion`;mkdirSync(out,{recursive:true});
const s=await startServer({env:process.env.HABITS_TEST_DIST ? {STATIC_DIR:process.env.HABITS_TEST_DIST} : {}}),b=await launch();
try {
 const api=await demoAccount(client(s.url),{lang:'tr'}),settings=(await api.get('settings')).value;
 const t=iso(new Date()),first=shift(t,-83),names=['Su iç','Kitap oku','Yürüyüş yap','Esneme','İngilizce çalış','Günlük yaz'];
 const metrics=names.map((name,i)=>({id:'motion'+i,name,kind:i===0?'number':'check',trackAsHabit:true,target:i===0?8:null,unit:i===0?'bardak':'',since:first}));
 await api.put('settings',{...settings,metrics});const base=(await api.get('day:'+t)).value;
 for(let n=0;n<84;n++)await api.put('day:'+shift(first,n),{...base,metrics:Object.fromEntries(metrics.map((h,i)=>[h.id,i===0?(n===83?3:8):n===83?false:(n+i)%7<5])),skippedHabits:[],habitNotes:{}});
 const c=await b.newContext({reducedMotion:'no-preference'});await c.addCookies([{name:'sc_session',value:api.cookie.split('=')[1],url:s.url}]);
 const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
 const shot=async name=>{
  await p.mouse.move(0,0);
  const freeze=/-mid$|-check$/.test(name);
  if(freeze)await p.evaluate(()=>document.getAnimations().filter(a=>a.playState==='running').forEach(a=>a.pause()));
  await p.screenshot({path:`${out}/${name}.png`,fullPage:!/-detail$|-edit$|-mid$/.test(name)});
  if(freeze)await p.evaluate(()=>document.getAnimations().filter(a=>a.playState==='paused').forEach(a=>a.play()));
 };
 for(const layout of ['list','grid'])for(const [width,height,theme] of [[1920,1080,'light'],[1920,1080,'dark'],[1440,900,'light'],[390,844,'light'],[390,844,'dark']]){
  await p.setViewportSize({width,height});await p.goto(s.url+'/habits');await p.locator('.hv-ledger[aria-busy=false]').waitFor();
  await p.evaluate(theme=>{document.documentElement.dataset.motion='full';document.documentElement.dataset.theme=theme;return document.fonts.ready;},theme);
  await p.locator('.hv-layout-toggle button').nth(layout==='list'?1:0).click();await p.waitForTimeout(700);
  const toggle=p.locator('#habit-motion0 .hv-disclosure');await toggle.click();
  assert.equal(await toggle.getAttribute('aria-expanded'),'true');
  await p.waitForTimeout(80);await shot(`${layout}-${width}-${theme}-mid`);
  await p.waitForTimeout(220);assert(await p.locator('#detail-motion0 .hv-drawer-body').isVisible());
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${layout} ${width} overflow`);
  await shot(`${layout}-${width}-${theme}-amount-detail`);
  await p.locator('#detail-motion0 .hv-edit > summary').click();
  const currentBar=p.locator('#detail-motion0 .hv-bar-track .is-current');
  assert.equal(await currentBar.evaluate(el=>getComputedStyle(el).backgroundColor),await p.evaluate(()=>{const probe=document.createElement('i');probe.style.background='var(--hue)';document.body.append(probe);const value=getComputedStyle(probe).backgroundColor;probe.remove();return value;}),'current week bar keeps the theme data hue');
  // weekday breakdown: seven rows in week-start order, each labelled with its share of planned days
  const weekday=p.locator('#detail-motion0 .hv-weekday');await weekday.waitFor();
  assert.equal(await weekday.locator('.hv-wd-row').count(),7);
  assert.match(await weekday.locator('h3').innerText(),/Haftanın günlerine göre/);
  assert.match(await weekday.locator('.hv-wd-row').first().getAttribute('aria-label'),/^\S+: (\d+%|—)/);
  await weekday.scrollIntoViewIfNeeded();await p.screenshot({path:`${out}/weekday-breakdown.png`});
  await p.locator('#detail-motion0 .hv-edit').evaluate(el=>el.scrollIntoView({block:'start'}));
  await shot(`${layout}-${width}-${theme}-amount-edit`);
  await p.locator('#detail-motion0 input').first().focus();await p.keyboard.press('Escape');
  assert.equal(await toggle.getAttribute('aria-expanded'),'false');assert(await toggle.evaluate(el=>el===document.activeElement));
  await p.waitForTimeout(180);
  await p.locator('#habit-motion1 .hv-disclosure').click();
  await p.waitForTimeout(250);await shot(`${layout}-${width}-${theme}-plain-detail`);
  await p.locator('#detail-motion1 .hv-edit > summary').click();
  await p.locator('#detail-motion1 .hv-edit').evaluate(el=>el.scrollIntoView({block:'start'}));
  await shot(`${layout}-${width}-${theme}-plain-edit`);
  await p.locator('.hv-drawer-close').click();await p.waitForTimeout(180);
  await p.locator('#habit-motion1 .hv-today').click();await p.waitForTimeout(60);await shot(`${layout}-${width}-${theme}-check`);
  await p.waitForTimeout(200);
  const recentHeight=(await p.locator('#habit-motion0 .hrow').boundingBox()).height;
  await p.getByRole('button',{name:'Ay',exact:true}).click();await p.waitForTimeout(350);
  if(width!==1440 && !(width===390 && theme==='dark'))await shot(`${layout}-${width}-${theme}-month`);
  if(layout==='list') {
   const row=await p.locator('#habit-motion0 .hrow').boundingBox();assert(row.height<=recentHeight+16,`month row remains compact: ${row.height}, recent ${recentHeight}`);
   const cells=await p.locator('#habit-motion0 .hv-calendar .hcell').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().y));assert.equal(new Set(cells).size,1,'all month days share one line');
   assert.equal(await p.locator('.hv-list-head .hv-week-labels > span').count(),cells.length,'shared month day headers');
  } else assert.equal(await p.locator('#habit-motion0 .hv-calendar-spacer:visible').count(),0);
 }
 const firstToggle=p.locator('.hv-disclosure').first();await firstToggle.focus();await p.keyboard.press('Space');assert.equal(await firstToggle.getAttribute('aria-expanded'),'true');
 await p.keyboard.press('Escape');assert.equal(await firstToggle.getAttribute('aria-expanded'),'false');
 await p.locator('.hv-name').nth(1).click();assert.equal(await p.locator('.hv-disclosure[aria-expanded=true]').count(),1);
  await p.keyboard.press('Escape');assert.equal(await p.locator('.hv-disclosure[aria-expanded=true]').count(),0);
 for(const preference of ['attribute','system']) {
  await p.emulateMedia({reducedMotion:preference==='system'?'reduce':'no-preference'});
  await p.evaluate(mode=>document.documentElement.dataset.motion=mode,preference==='attribute'?'reduce':'full');
  if (await p.locator('.hv-drawer-close').isVisible()) await p.locator('.hv-drawer-close').click();
  await p.locator('.hv-disclosure').first().click();await p.waitForTimeout(30);
  assert.equal(await p.evaluate(()=>document.getAnimations().filter(a=>a.playState==='running' && a.effect?.target?.closest?.('.habits-v2')).length),0,preference+' disables motion');
 }
 assert.deepEqual(errors,[]);console.log('PASS habits-motion: drawer semantics, Escape/focus, 40 detail and edit screenshots, month row geometry, attribute/system reduced motion; '+out);
}finally{await b.close();await s.stop();}
