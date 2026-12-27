// Habits UX pass 2: starter drafts, keyboard contract, statistics explained, archive collection, milestone line.
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {launch} from '../lib/browser.mjs';
import {startServer,client} from '../lib/server.mjs';
import {demoAccount,iso} from '../lib/demo.mjs';
import {shift} from '../../client/src/lib/habits.ts';

// The keyboard checks move between four enabled cells in the current week.
const fixtureNow = new Date(2026, 10, 29, 12);
const t=iso(fixtureNow), first=shift(t,-89);
const check=(id,name,extra={})=>({id,name,kind:'check',target:null,unit:'',since:first,...extra});
const metrics=[check('read','20 sayfa oku'),check('walk','Yürüyüş'),check('old','Eski alışkanlık',{archived:true}),check('swim','Yüzme',{frequency:{mode:'weekly',count:3},pauseRanges:[{from:shift(t,-20),to:shift(t,-10)}]})];
const shots=process.env.HABITS_UX2_SHOTS??`${process.env.TEMP ?? '/tmp'}/habits-ux2`;mkdirSync(shots,{recursive:true});
const s=await startServer({env:process.env.HABITS_TEST_DIST?{STATIC_DIR:process.env.HABITS_TEST_DIST}:{}}),b=await launch();
try {
 const api=await demoAccount(client(s.url),{lang:'tr',today:fixtureNow}),settings=(await api.get('settings')).value;
 await api.put('settings',{...settings,metrics:[]});
 const base=(await api.get('day:'+t)).value;
 for(let i=0;i<90;i++){const d=shift(first,i);await api.put('day:'+d,{...base,metrics:{read:d!==t&&i%3!==0,walk:i%2===0,old:i%4===0,swim:i%5===0},skippedHabits:i%11===0?['walk']:[]});}
 const c=await b.newContext({locale:'tr',reducedMotion:'reduce',viewport:{width:1440,height:900}});
 await c.addCookies([{name:'sc_session',value:api.cookie.split('=')[1],url:s.url}]);
 const p=await c.newPage();await p.clock.setFixedTime(fixtureNow);const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const open=async()=>{await p.goto(s.url+'/habits');await p.locator('.hv-ledger[aria-busy=false]').waitFor();};
 const saved=async()=>(await api.get('settings')).value.metrics;
 await open();

 // 6: a suggestion opens an editable draft; nothing is saved until Add
 await p.locator('.hv-suggestions button').first().click();
 await p.locator('.hv-draft-note').waitFor();
 assert.equal(await p.locator('#habit-name').inputValue(),'20 sayfa oku');
 assert.equal(await p.evaluate(()=>document.activeElement?.id),'habit-name','draft name is focused');
 await p.waitForTimeout(700);assert.equal((await saved()).length,0,'nothing saved by a chip');
 await p.screenshot({path:`${shots}/draft-1440-light.png`});
 await p.locator('.hv-add-actions button[type=button]').click();
 assert.equal(await p.locator('.hv-draft-note').count(),0);assert.equal(await p.locator('#habit-name').count(),0);
 await p.locator('.hv-suggestions button').last().click();
 assert.equal(await p.locator('#habit-name').inputValue(),'Su iç');
 assert.equal(await p.locator('.habit-add input[type=number]').inputValue(),'8');
 assert.equal(await p.locator('.habit-add input[placeholder=Birim]').inputValue(),'bardak');
 await p.locator('#habit-name').fill('Su iç (taslak düzenlendi)');
 await p.locator('.habit-add button[type=submit]').click();await p.waitForTimeout(900);
 let m=await saved();assert.equal(m.length,1);assert.equal(m[0].name,'Su iç (taslak düzenlendi)');assert.equal(m[0].target,8);
 console.log('PASS 6 starter drafts: chips only fill the form, cancel leaves nothing, edited draft saves with its amount');

 await api.put('settings',{...(await api.get('settings')).value,metrics});
 await open();

 // 7: keyboard contract
 const read=p.locator('#habit-read');
 assert.equal(await p.locator('.hv-keys-hint').count(),0,'no F2 hint while no day cell is focused');
 const cells=read.locator('.hcell:not(:disabled)');
 await cells.nth(2).focus();
 assert.match(await cells.nth(2).getAttribute('title') ?? await cells.nth(2).getAttribute('data-tip-title'),/F2/);
 assert.equal(await p.locator('.hv-keys-hint:visible').count(),0,'keyboard help stays in the tooltip');
 await p.keyboard.press('ArrowRight');
 const idx=async()=>read.locator('.hcell:not(:disabled)').evaluateAll(es=>es.findIndex(e=>e===document.activeElement));
 assert.equal(await idx(),3,'arrow right moves one day');
 await p.keyboard.press('ArrowLeft');assert.equal(await idx(),2);
 await p.keyboard.press('Space');await p.waitForTimeout(500);
 await p.keyboard.press('Enter');await p.waitForTimeout(500);
 assert.equal(await idx(),2,'activation keeps focus on the cell');
 await p.keyboard.press('F2');
 const dlg=p.getByRole('dialog',{name:'Gün ayrıntıları',exact:true});await dlg.waitFor();
 await p.waitForTimeout(400);await p.keyboard.press('Escape');await dlg.waitFor({state:'detached'});
 await p.waitForTimeout(100);
 assert.equal(await idx(),2,'Esc closes the editor and returns focus to the day cell');
 await p.locator('h1').click();await p.waitForTimeout(200);
 assert.equal(await p.locator('.hv-keys-hint').count(),0,'hint leaves with the focus');
 await read.locator('.hv-row-menu button').click();await p.getByRole('button',{name:'Kaydı düzenle…',exact:true}).click();await dlg.waitFor();
 await p.waitForTimeout(400);await p.keyboard.press('Escape');await dlg.waitFor({state:'detached'});
 await p.waitForTimeout(100);
 assert.equal(await p.evaluate(()=>!!document.activeElement?.closest('.hv-row-menu')),true,'Esc returns focus to the menu button');
 console.log('PASS 7 keyboard contract: arrows, Space/Enter, F2 hint only on a focused cell, Esc closes and restores focus');

 await p.goto(s.url + '/habits/' + t.slice(0, 7) + '?view=month');
 const lastPlannedDay = read.locator('.hcell:enabled').last();
 await lastPlannedDay.focus();
 const monthAddress = p.url();
 await p.keyboard.press('ArrowRight');
 assert.equal(p.url(), monthAddress, 'an arrow past the last editable habit day leaves the month selected');
 assert.equal(await lastPlannedDay.evaluate(el => el === document.activeElement), true, 'the edge habit cell keeps focus');
 console.log('PASS keyboard arrows at the edge of the habit calendar stay in the grid');
 await open();

 // 8 + 10: statistics explained, milestone line
 await read.locator('.hv-disclosure').click();await read.locator('.hv-stats').waitFor();
 const dts=await read.locator('.hv-stats dt').allInnerTexts();
 assert.equal(dts[1],'En iyi seri');
 await read.locator('.hv-stat-help button').click();
 const stat30=await read.locator('.hv-stats > div').nth(2).innerText();
 assert.match(stat30,/Son 30 gün/);assert.match(stat30,/\d+ planlı gün içinde \d+/);assert.match(stat30,/hesap dışında kalan gün yok|dışarıda kalan gün yok|gün atlandı/);
 assert.ok(await read.locator('.hv-stat-note').isVisible());
 assert.match(await read.locator('.hv-stat-note').innerText(),/tamamlanan gün sayısının planlı gün sayısına/);
 const expectDone=Array.from({length:30},(_,i)=>shift(t,i-29)).filter(d=>{const n=Math.round((Date.parse(d)-Date.parse(first))/864e5);return d!==t&&n%3!==0}).length;
 const got=Number(stat30.match(/içinde (\d+)/)[1]);assert(Math.abs(got-expectDone)<=1,`numerator ${got} vs ${expectDone}`);
 assert.match(await read.locator('.hv-milestone').innerText(),/Gösterilen dönemde \d+ kez tamamlandı/);
 const month=read.locator('.hv-month').last();await month.focus();
 assert.match(await month.getAttribute('aria-label'),/ay henüz bitmedi/);
 assert.equal(await month.locator('.hv-month-detail').isVisible(),true,'monthly value shows on focus');
 await p.keyboard.press('Escape'); // the drawer is modal: it closes from its own controls, not the row behind it
 await p.locator('#habit-swim .hv-disclosure').click();
 await p.locator('#habit-swim .hv-stat-help button').click();
 const swim=await p.locator('#habit-swim .hv-stat-note').innerText();
 assert.match(swim,/hedef tamamlama/);
 assert.match(swim,/planlı değil ya da duraklatılmış/);
 await p.locator('.hv-drawer-close').click();
 console.log('PASS 8/10 statistics: period, numerator/denominator, excluded days, quota unit, best run in loaded history; factual milestone');

 // 9: archive as a readable collection
 assert.equal(await p.locator('#habit-old').count(),0,'archived habits stay out of the list');
 assert.match(await p.locator('.hv-archive > summary').innerText(),/Arşiv \(1\)/);
 await p.locator('.hv-archive > summary').click();
 const row=p.locator('.hv-archived').first();
 assert.match(await row.innerText(),/Eski alışkanlık/);assert.match(await row.innerText(),/Her gün/);
 await row.getByRole('button',{name:/Geçmişi gör/}).click();await row.locator('.hv-stats').waitFor();
 assert.equal(await row.locator('.hv-map-grid .hv-map-cell').count(),364,'history readable while archived');
 await row.getByRole('button',{name:/Geçmişi gizle/}).click();
 await p.goto(s.url+'/');await p.locator('.b-habits').waitFor();
 assert.equal(await p.locator('.b-habit-row',{hasText:'Eski alışkanlık'}).count(),0,'archived habit absent from Overview');
 await open();await p.locator('.hv-archive > summary').click();
 await p.locator('.hv-archived').first().getByRole('button',{name:'Eski alışkanlık / Kalıcı olarak sil'}).click();
 await p.getByRole('dialog').waitFor();assert.equal((await saved()).some(x=>x.id==='old'),true,'delete waits for confirmation');
 await p.keyboard.press('Escape');await p.waitForTimeout(300);
 assert.equal((await saved()).some(x=>x.id==='old'),true);
 await p.locator('.hv-archived').first().getByRole('button',{name:'Eski alışkanlık / Geri al'}).click();await p.waitForTimeout(800);
 assert.equal((await saved()).find(x=>x.id==='old').archived,false);assert.equal(await p.locator('#habit-old').count(),1);
 console.log('PASS 9 archive: counted summary, schedule, readable history, restore, confirmed delete, excluded from Overview');

 await api.put('settings',{...(await api.get('settings')).value,metrics:(await saved()).map(x=>x.id==='old'?{...x,archived:true}:x)});
 // screenshots
 const shot=async name=>{await p.evaluate(()=>window.scrollTo(0,0));await p.waitForTimeout(250);await p.screenshot({path:`${shots}/${name}.png`,fullPage:true});};
 for(const width of [1920,1440,390])for(const theme of ['light','dark']){
  await p.setViewportSize({width,height:width===390?844:1000});
  await p.addInitScript(th=>{localStorage.setItem('sc-theme',th);},theme);
  await open();await p.evaluate(th=>document.documentElement.setAttribute('data-theme',th),theme);
  await p.locator('#habit-read .hv-disclosure').click();await p.locator('#habit-read .hv-stats').waitFor();
  await shot(`detail-stats-${width}-${theme}`);
  await p.locator('.hv-drawer-close').click();
  await p.locator('.hv-archive > summary').click();await p.locator('.hv-archived-row').first().getByRole('button',{name:/Geçmişi gör/}).click();
  await shot(`archive-${width}-${theme}`);
 }
 assert.deepEqual(errors,[]);
 console.log('PASS screenshots written to '+shots);
} finally { await b.close();s.stop(); }
