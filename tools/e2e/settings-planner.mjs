import { tmpdir } from 'node:os';
import { saveSettings } from '../lib/settings.mjs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';
const srv = await startServer();
const api = await demoAccount(client(srv.url), {lang:'en'});
const browser = await launch();
const ctx = await browser.newContext({viewport:{width:1440,height:900}, reducedMotion:'reduce'});
await ctx.addCookies([{name:'sc_session', value:api.cookie.split('=')[1], url:srv.url}]);
const page = await ctx.newPage();
const stage = process.argv.includes('--before') ? 'before' : 'after';
const dir = join(tmpdir(), 'settings-review/planner');
mkdirSync(dir,{recursive:true});
let passed=0;
const check=(name,ok)=>{if(!ok) throw new Error(name); passed++; console.log('PASS '+name);};
const load=async()=>{await saveSettings(page);await page.goto(srv.url+'/personalize'); await page.locator('#s-lang').waitFor();};
let current='';
const openEditor=async id=>{current=id; const paths={'s-autofocus':'/focus#s-focus','s-metrics':'/metrics#s-metrics','s-ritual':'/shutdown/2026-11-27#s-ritual','s-tpl':'/templates','s-focus':'/focus#s-focus'};await saveSettings(page);const target=srv.url+(paths[id] ?? (!id || ['s-features','s-theme','s-hours','s-carry','s-unified','s-start-screen'].includes(id) ? '/personalize' + (id ? '#' + id : '') : '/settings#' + id));if(page.url()===target)await page.reload();else await page.goto(target);await page.locator('#'+(id || 's-lang')).waitFor();if(id==='s-features')await card(id).locator('.set-toggle').click();};
const settle=async()=>{await page.waitForTimeout(1000);await openEditor(current);};
const card=id=>page.locator(id==='s-focus' ? '.focus-settings-view #s-focus' : `section[aria-labelledby="${id}"]`);
try {
 await load();
 for(const width of [1440,390]) for(const theme of ['light','dark']) {
  await page.setViewportSize({width,height:900});
  await page.evaluate(t=>localStorage.setItem('sc-theme',t),theme); await saveSettings(page);await page.reload(); await page.locator('#s-lang').waitFor();
  await page.screenshot({path:join(dir,`${stage}-${width}-${theme}.png`),fullPage:true});
  if(stage==='after') check(`no page overflow ${width} ${theme}`,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }
 if(stage==='before') process.exitCode=0;
 else {
  await page.setViewportSize({width:1440,height:900});
  // Exercise every enabled persistent form control, retaining selectors across reloads.
  const ids=['s-features','s-theme','s-hours','s-carry','s-unified','s-metrics','s-focus','s-remind','s-autofocus','s-tpl','s-ritual'];
  for(const id of process.argv.includes('--actions-only') ? [] : ids) {
   if(id==='s-metrics') {const v=(await api.get('settings')).value;await api.put('settings',{...v,features:{...v.features,metrics:true}});}
   await openEditor(id);
   const count=await card(id).locator('input, select').count();
   for(let i=0;i<count;i++) {
    let el=card(id).locator('input, select').nth(i);
    if(!await el.isEnabled()) continue; // Device push lives in its own row (s-push) and needs a real device and permission.
    const type=await el.getAttribute('type'); const tag=await el.evaluate(e=>e.tagName);
    if(type==='checkbox') {const expected=!await el.isChecked(); await el.setChecked(expected); await settle(); check(`${id} checkbox ${i} persists`,await card(id).locator('input, select').nth(i).isChecked()===expected);}
    else if(type==='range') {await el.press('Home'); await el.press('ArrowRight'); const expected=await el.inputValue(); await settle(); check(`${id} slider ${i} persists`,await card(id).locator('input, select').nth(i).inputValue()===expected);}
    else if(tag==='SELECT') {const values=await el.locator('option').evaluateAll(es=>es.map(e=>e.value)); const current=await el.inputValue(); const expected=values.find(v=>v!==current); if(expected===undefined)continue; await el.selectOption(expected); await settle(); check(`${id} select ${i} persists`,await card(id).locator('input, select').nth(i).inputValue()===expected);}
    else if(type!=='file' && type!=='hidden') {const expected=type==='number'?'7':'Review '+i; await el.fill(expected); await settle(); check(`${id} field ${i} persists`,await card(id).locator('input, select').nth(i).inputValue()===expected);}
   }
  }
  await openEditor('');
  for(const id of ['s-carry','s-start-screen']) {await openEditor(id);
   const group=card(id).locator('[role="group"]').first(); const button=group.locator('button').last(); await button.click(); await settle(); check(`${id} segmented choice persists`,await card(id).locator('[role="group"]').first().locator('button').last().getAttribute('aria-pressed')==='true');
  }
  check('install section removed',await card('s-install').count()===0);
  for(const id of ['s-sched','s-notif','s-tour','s-about','s-data','s-cal']) {await openEditor(id);check(`${id} card renders`,await card(id).count()===1);}
  await openEditor('s-theme');await card('s-theme').getByRole('button',{name:'Light',exact:true}).click(); await settle(); check('theme effect persists',await page.evaluate(()=>document.documentElement.dataset.theme==='light'));
  await openEditor('s-theme');await card('s-theme').getByRole('button',{name:'Reduced',exact:true}).click(); await settle(); check('reduced motion effect persists',await page.evaluate(()=>document.documentElement.dataset.motion==='reduce'));
  await card('s-lang').locator('button[lang=tr]').click(); await settle(); check('Turkish persists',await page.evaluate(()=>document.documentElement.lang.startsWith('tr')));
  await card('s-lang').getByRole('button',{name:'English',exact:true}).click(); await settle();
  const before=(await api.get('settings')).value;
  await openEditor('s-metrics');await card('s-metrics').getByRole('button',{name:/Add.*metric/i,exact:true}).click(); await settle(); check('metric creation persists',(await api.get('settings')).value.metrics.length===before.metrics.length+1);
  await openEditor('s-about');check('source link is external',!!await card('s-about').locator('a[target="_blank"]').getAttribute('href'));
  check('backup download endpoint responds',(await api.call('/api/export')).status===200);
  await card('s-data').locator('input[type=file]').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{}')}); await card('s-data').getByRole('alert').waitFor(); check('invalid restore reports an error',true);
  await openEditor('s-focus');
  const focusView = page.locator('.focus-settings-view');
  await focusView.locator('.fc-nav button').last().click();
  check('focus navigation scrolls to section', await focusView.evaluate(view => {
   const section = view.querySelector('.focus-config > section:last-child').getBoundingClientRect();
   const nav = view.querySelector('.fc-nav').getBoundingClientRect();
   return view.scrollTop > 0 && section.top >= nav.bottom - 1 && section.top < view.getBoundingClientRect().bottom;
  }));
  console.log(`Settings Planner: ${passed} checks passed (device install/push and external feeds require manual verification).`);
 }
} finally {await browser.close(); srv.stop();}

