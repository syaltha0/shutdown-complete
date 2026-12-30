import assert from 'node:assert/strict';
import { saveSettings } from '../lib/settings.mjs';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';
const srv = await startServer();
const browser = await launch();
try {
 for (const lang of ['en','tr']) {
  const api = await demoAccount(client(srv.url), {lang});
  const original = (await api.get('settings')).value;
  await api.put('settings', {...original, features: undefined});
  const settings = (await api.get('settings')).value;
  const ctx = await browser.newContext({viewport:{width:390,height:844},locale:lang});
  await ctx.addCookies([{name:'sc_session',value:api.cookie.split('=')[1],url:srv.url}]);
  const page = await ctx.newPage();
  await page.goto(srv.url);
  await page.locator('.b-hello').waitFor();
  assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
  console.log('PASS '+lang+' home fits 390px');
  assert.deepEqual((await api.get('settings')).value, settings);
  for (const route of ['boards','metrics']) assert(await page.locator(`nav a[href="/${route}"]`).count() > 0);
  await page.goto(srv.url+'/focus');
  await page.locator('.friends').waitFor();
  console.log('PASS '+lang+' existing account settings preserved');
  const date=iso(new Date()), day=(await api.get('day:'+date)).value;
  await api.put('day:'+date,{...day,tasks:[{id:'a',text:'First',done:false},{id:'b',text:'Second',done:false}]});
  await page.goto(srv.url+'/day/'+date);
  const buttons=page.locator('.key-task'); await buttons.first().focus(); await buttons.first().press('Space'); await buttons.nth(1).focus(); await buttons.nth(1).press('Space');
  await page.waitForTimeout(1200);
  assert.equal((await api.get('day:'+date)).value.keyTaskId,'b');
  assert.equal(await page.locator('.key-task[aria-pressed="true"]').count(),1);
  await page.goto(srv.url); await page.locator('.b-today .key-task-selected').waitFor();
  assert.equal(await page.locator('.b-today .b-open-list li').first().textContent(),'Second');
  await page.goto(srv.url+'/shutdown/'+date); await page.locator('.carry.key-task-selected').waitFor();
  assert.equal(await page.locator('.carry').first().textContent(),'Second');
  const next = new Date(); next.setDate(next.getDate()+1);
  await page.goto(srv.url+'/day/'+iso(next));
  assert.equal(await page.locator('.key-task[aria-pressed="true"]').count(),0);
  console.log('PASS '+lang+' single key task leads overview and shutdown');
  await api.put('settings',{...settings,setupDone:false,setupAgain:false,tourDone:false,features:undefined});
  await page.evaluate(()=>{sessionStorage.setItem('sc-welcome-2',JSON.stringify({step:2,reached:2,person:'Robin',uses:['work']}));});
  await page.goto(srv.url);
  await page.locator('.profile-choice select').waitFor();
  assert.equal(await page.locator('.profile-choice select').inputValue(),'daily');
  await page.locator('.welcome-foot .btn.primary').click();
  await page.waitForTimeout(1800);
  const profile=(await api.get('settings')).value.features;
  assert.deepEqual(profile,{ inbox:true,longTerm:false,habits:true,values:false,metrics:true,routines:false,friends:false,sounds:true,exams:false,grades:false,countdown:false,boards:true,timeReport:true,bills:false });
  console.log('PASS '+lang+' first-run daily setup applies the Work preset');
  await page.goto(srv.url);
  await page.locator('nav a[href^="/week"]').first().waitFor({ state: 'attached', timeout: 8000 }); // the week stays in the daily profile
  assert.equal(await page.locator('nav a[href="/boards"]').count(),1);
  assert.equal(await page.locator('nav a[href="/time"]').count(),1);
  await page.goto(srv.url+'/focus');
  await page.locator('.focus-grid').waitFor();
  assert.equal(await page.locator('.friends').count(),0);
  await page.goto(srv.url+'/personalize#s-features');
  await page.locator('section.set-row').filter({ has: page.locator('#s-features') }).locator('button.set-toggle').click();
  for (const feature of ['friends','longTerm']) {
    await page.locator(`#s-features-editor [data-feature="${feature}"] input`).check();
    await saveSettings(page);
    await page.waitForTimeout(1200);
    assert.equal((await api.get('settings')).value.features[feature],true);
  }
  const sounds = page.locator('#s-features-editor [data-feature="sounds"] input');
  for (const on of [false,true]) {
    await sounds.setChecked(on);
    await saveSettings(page);
    await page.waitForTimeout(1200);
    assert.equal((await api.get('settings')).value.features.sounds,on);
    await page.goto(srv.url+'/focus');
    await page.getByRole('button',{name:lang==='tr'?/^Odak odası/:/^Focus room/}).first().click();
    await page.locator('.focus-room .room-tasks').waitFor();
    assert.equal(await page.locator('.focus-room .room-sound').count(),on?1:0);
    await page.goto(srv.url+'/personalize#s-features');
    if (!await sounds.isVisible()) await page.locator('section.set-row').filter({ has: page.locator('#s-features') }).locator('button.set-toggle').click();
  }
  console.log('PASS '+lang+' focus sounds leave the room when turned off');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
  console.log('PASS '+lang+' individual features restored from Settings without mobile overflow');
  assert.equal(await page.locator('.rail a[href="/boards"], .rail a[href="/metrics"]').count(),2);
  await page.goto(srv.url+'/focus');
  await page.locator('.friends').waitFor();
  if (lang === 'en') {
    await api.put('settings',{...settings,setupDone:false,setupAgain:false,tourDone:false,features:undefined});
    await page.evaluate(()=>{sessionStorage.setItem('sc-welcome-2',JSON.stringify({step:2,reached:2,person:'Robin',uses:['personal']}));});
    await page.goto(srv.url);
    await page.locator('.profile-choice select').selectOption('all');
    await page.locator('.welcome-foot .btn.primary').click();
    await page.waitForTimeout(1800);
    const flags = Object.values((await api.get('settings')).value.features);
    assert.equal(flags.length, 14);
    assert(flags.every(flag => flag === true));
    console.log('PASS Everything explicitly enables every feature');
  }
  await ctx.close();
 }
 console.log('all daily-profile checks passed (en, tr)');
} finally { await browser.close(); await srv.stop(); }
