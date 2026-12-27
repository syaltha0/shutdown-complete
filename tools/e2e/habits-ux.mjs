// Habits UX pass 1: reversible check-in, compact list ledger, legible history, entry editor, Remaining filter and search.
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {launch} from '../lib/browser.mjs';
import {startServer,client} from '../lib/server.mjs';
import {demoAccount,iso} from '../lib/demo.mjs';
import {shift} from '../../client/src/lib/habits.ts';

const t=iso(new Date()), yesterday=shift(t,-1), first=shift(t,-89);
const check=(id,name,extra={})=>({id,name,kind:'check',target:null,unit:'',since:first,...extra});
const metrics=[
 check('read','20 sayfa oku'),
 {id:'water',name:'Su iç',kind:'number',trackAsHabit:true,target:8,unit:'bardak',since:first},
 check('walk','Yürüyüş'),check('stretch','Esneme'),check('journal','Günlük yaz'),check('vitamin','Vitamin'),
 check('swim','Yüzme',{frequency:{mode:'monthly',count:1}}),
 check('pause','Meditasyon',{pauseRanges:[{from:shift(t,-2),to:shift(t,5)}]}),
 check('code','Kod yaz'),check('plan','Yarını planla')
];
const shots=process.env.HABITS_UX_SHOTS??`${process.env.TEMP ?? '/tmp'}/habits-ux1`;mkdirSync(shots,{recursive:true});
const s=await startServer({env:process.env.HABITS_TEST_DIST?{STATIC_DIR:process.env.HABITS_TEST_DIST}:{}}),b=await launch();
try {
 const api=await demoAccount(client(s.url),{lang:'tr'}),settings=(await api.get('settings')).value;
 await api.put('settings',{...settings,metrics});
 const base=(await api.get('day:'+t)).value;
 for(let i=0;i<90;i++){const d=shift(first,i);await api.put('day:'+d,{...base,metrics:{read:d!==t&&i%4!==0,water:i%3===0?8:i%3===1?5:0,walk:i%2===0,stretch:i%5!==0,journal:i%7<3,vitamin:i%9!==0,code:i%3!==1,plan:i%6===0},habitNotes:d===t?{read:'Önce notu koru'}:{},skippedHabits:i%11===0?['plan']:[]});}
 // a monthly quota already met earlier this month leaves the habit out of Remaining
 const quotaMet=yesterday.slice(0,7)===t.slice(0,7);
 if(quotaMet){const d=await api.get('day:'+yesterday);await api.put('day:'+yesterday,{...d.value,metrics:{...d.value.metrics,swim:true}});}
 const dayDoc=async d=>(await api.get('day:'+d)).value;
 const waitForDay = async (date, matches) => {
  const deadline = Date.now() + 8000;
  let doc = await dayDoc(date);
  while (!matches(doc) && Date.now() < deadline) {
   await new Promise(resolve => setTimeout(resolve, 150));
   doc = await dayDoc(date);
  }
  return doc;
 };
 const c=await b.newContext({locale:'tr',reducedMotion:'reduce',viewport:{width:1440,height:900}});
 await c.addCookies([{name:'sc_session',value:api.cookie.split('=')[1],url:s.url}]);
 const p=await c.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const open=async()=>{await p.goto(s.url+'/habits');await p.locator('.hv-ledger[aria-busy=false]').waitFor();};
 await open();

 // C1: one tap, quiet status, Undo restores the exact entry (value, skip, note)
 const read=p.locator('#habit-read');
 await read.locator('.hv-today').click();
 const note=p.locator('.undo-note');await note.waitFor();
 assert.equal(await note.getAttribute('role'),'status');
 assert.match(await note.innerText(),/20 sayfa oku · Tamamlandı/);
 await p.waitForTimeout(700);
 let doc=await dayDoc(t);assert.equal(doc.metrics.read,true);assert.equal(doc.habitNotes.read,'Önce notu koru');
 await note.getByRole('button',{name:'Geri al',exact:true}).click();
 await p.waitForTimeout(700);
 doc=await dayDoc(t);assert.notEqual(doc.metrics.read,true);assert.equal(doc.habitNotes.read,'Önce notu koru');
 assert.equal(await read.locator('.hv-today').getAttribute('aria-pressed'),'false');
 await read.locator('.hv-today').click();await p.locator('.undo-note').waitFor();await p.waitForTimeout(6600);
 assert.equal(await p.locator('.undo-note').count(),0,'Undo offer lapses after about six seconds');
 await read.locator('.hv-today').click();await p.waitForTimeout(400); // back to not done
 // an amount habit: two steps, Undo returns to the previous step only
 const water=p.locator('#habit-water');
 await water.getByRole('button',{name:'Su iç +',exact:true}).click();await water.getByRole('button',{name:'Su iç +',exact:true}).click();
 await p.waitForTimeout(700);assert.equal((await dayDoc(t)).metrics.water,2);
 await p.locator('.undo-note').getByRole('button',{name:'Geri al',exact:true}).click();await p.waitForTimeout(700);
 assert.equal((await dayDoc(t)).metrics.water,1);
 // skip, then Undo, brings the empty day back
 await p.locator('#habit-walk .hv-row-menu button').first().click();await p.getByRole('button',{name:'Bugünü atla',exact:true}).click();
 const walkSkipped = doc => (doc.skippedHabits ?? []).includes('walk');
 assert(walkSkipped(await waitForDay(t, walkSkipped)));
 await p.locator('.undo-note').getByRole('button',{name:'Geri al',exact:true}).click();
 assert(!walkSkipped(await waitForDay(t, doc => !walkSkipped(doc))));
 console.log('PASS C1 reversible check-in: status, exact restore with note, six second window, amount step, skip');

 // C3: legible history
 const mini=read.locator('.hv-mini-wrap');
 assert.equal((await mini.locator('.hv-mini-label').innerText()),'Son 12 hafta');
 assert.match(await mini.getAttribute('aria-label'),/^Son 12 hafta: planlı \d+ günün \d+ günü tamamlandı\.$/);
 assert.equal(await mini.getAttribute('role'),'img');
 assert((await mini.locator('.hv-mini-months span').allInnerTexts()).filter(Boolean).length>=2,'month markers');
 await read.locator('.hv-disclosure').click();await read.locator('.hv-map-cell').first().waitFor();
 assert.equal(await read.locator('.hv-map-grid .hv-map-cell').count(),84);
 await read.getByRole('button',{name:'1 yıl',exact:true}).click();
 assert.equal(await read.locator('.hv-map-grid .hv-map-cell').count(),364);
 assert.match(await read.locator('.hv-heatmap').getAttribute('aria-label'),/^Son 52 hafta: \d+ planlı günün \d+ günü tamamlandı, \d+ günü kısmi, \d+ günü atlandı\.$/);
 const legend=(await read.locator('.hv-legend li').allInnerTexts()).map(x=>x.replace(/^\/\s+/,'').trim());
 assert.deepEqual(legend,['Tamamlandı','Atlandı','Planlı değil','Gelecek']);
 await p.locator('.hv-drawer-close').click();
 await water.locator('.hv-disclosure').click();assert.equal(await water.locator('.hv-legend li').count(),5);
 await p.locator('.hv-drawer-close').click();
 console.log('PASS C3 legible history: labelled miniature with summary, month markers, legend, textual year summary');

 // C4: entry editor from the menu, editable date, F2 on a day cell
 await water.locator('.hv-row-menu button').first().click();
 await p.getByRole('button',{name:'Kaydı düzenle…',exact:true}).click();
 const dlg=p.getByRole('dialog',{name:'Gün ayrıntıları',exact:true});await dlg.waitFor();
 assert.equal(await dlg.locator('input[type=date]').inputValue(),t);
 await dlg.locator('input[type=date]').fill(yesterday);await p.waitForTimeout(200);
 const yesterdayValue=Number((await dayDoc(yesterday)).metrics.water);
 assert.equal(Number(await dlg.locator('input[type=number]').inputValue()),yesterdayValue);
 await dlg.locator('input[type=number]').fill('6');await dlg.locator('textarea').fill('Düzeltildi');
 await dlg.locator('button[type=submit]').click();await p.waitForTimeout(800);
 doc=await dayDoc(yesterday);assert.equal(doc.metrics.water,6);assert.equal(doc.habitNotes.water,'Düzeltildi');
 await p.locator('.undo-note').getByRole('button',{name:'Geri al',exact:true}).click();await p.waitForTimeout(800);
 doc=await dayDoc(yesterday);assert.equal(doc.metrics.water,yesterdayValue);assert.notEqual(doc.habitNotes?.water,'Düzeltildi');
 // a skipped state and its undo on a check habit through the editor
 const cell=p.locator('#habit-stretch .hcell:not(:disabled)').first();await cell.focus();await cell.press('F2');
 const dlg2=p.getByRole('dialog',{name:'Gün ayrıntıları',exact:true});await dlg2.waitFor();
 await dlg2.locator('select').selectOption('skipped');await dlg2.locator('button[type=submit]').click();await p.waitForTimeout(800);
 assert.equal(await p.getByRole('dialog',{name:'Gün ayrıntıları',exact:true}).count(),0);
 console.log('PASS C4 entry editor: menu route, editable date, value and note, undo, F2 on a day cell');

 // C5: stable cards, Remaining filter with counts, search
 await p.reload();await p.locator('.hv-ledger[aria-busy=false]').waitFor();
 const labels=async()=>(await p.locator('.hv-filter button').allInnerTexts()).map(x=>x.replace(/\s+/g,' ').trim());
 let l=await labels();assert.equal(l[0],'Tümü 10');
 const remainingAtStart=Number(l[1].split(' ')[1]);assert(remainingAtStart>0&&remainingAtStart<10,l.join('|'));
 if(quotaMet){await p.locator('.hv-filter button').nth(1).click();assert.equal(await p.locator('#habit-swim').count(),0,'quota already met');await p.locator('.hv-filter button').first().click();}
 assert.equal(await p.locator('.hv-search').count(),1);
 const order=async()=>p.locator('.hv-habit .hname').allInnerTexts();
 const before=await order();
 await p.locator('.hv-filter button').nth(1).click();
 const remainingNames=await order();
 assert.equal(remainingNames.length,remainingAtStart);
 assert.deepEqual(remainingNames,before.filter(n=>remainingNames.includes(n)),'filter keeps the relative order');
 const target=p.locator('.hv-habit').first();const targetName=await target.locator('.hname').innerText();
 await target.locator('.hv-today').click();await p.waitForTimeout(500);
 assert.equal((await order())[0],targetName,'a checked card stays where it is while focus remains');
 l=await labels();assert.equal(Number(l[1].split(' ')[1]),remainingAtStart-1);
 await p.locator('h1').click();await p.waitForTimeout(300);
 assert(!(await order()).includes(targetName),'it leaves once focus has left');
 await p.locator('.hv-search').fill('zzz');assert.equal(await p.locator('.hv-filter-empty').count(),1);
 await p.locator('.hv-filter-empty button').click();assert.equal((await order()).length,10);assert.equal(await p.locator('.hv-search').inputValue(),'');
 await p.locator('.hv-search').fill('su');assert.deepEqual(await order(),['Su iç']);
 await p.locator('.hv-search').fill('');
 console.log('PASS C5 stable cards: counts, quota-aware Remaining, deferred removal, relative order, search, empty recovery');

 // C2/B: compact list ledger
 await p.locator('.hv-layout-toggle button').nth(1).click();
 await p.waitForTimeout(200);
 for(const width of [1920,1440]){
  await p.setViewportSize({width,height:900});await p.waitForTimeout(250);
  const rows=await p.locator('.hv-layout-list .hv-habit .hrow').evaluateAll(es=>es.map(e=>{
   const r=e.getBoundingClientRect(),q=sel=>e.querySelector(sel)?.getBoundingClientRect();
   return {h:r.height,boxEnd:q('.hv-days .hcell:last-child').right,streak:q('.hv-card-footer > span:first-child'),pct:q('.hv-card-footer > span + span'),mini:q('.hv-mini-wrap'),menu:q('.hv-row-menu'),name:q('.hv-ident')};
  }));
  const heights=rows.map(r=>Math.round(r.h));
  assert(Math.min(...heights)>=64,`legible row heights at ${width}: ${heights}`);
  for(const r of rows){
   assert(r.streak.left-r.boxEnd>=20,`streak keeps its distance from the week at ${width}`);
   assert(r.pct.left>=r.streak.right+16,'columns do not touch');
   assert(Math.abs(r.mini.width-70)<=1,`compact history texture at ${width}: ${r.mini.width}`);
   assert(r.menu.left-r.mini.right<=40,`no empty band before the menu at ${width}: ${r.menu.left-r.mini.right}`);
   assert(r.name.width>=140,'identity uses the fluid column');
  }
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }
 console.log('PASS C2/B ledger columns: readable row heights, separated statistics, fluid identity, compact 12-week texture');
 await p.setViewportSize({width:390,height:844});await p.waitForTimeout(250);
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'phone fits');
 assert(await p.locator('.hv-layout-list .hv-mini-wrap').first().isVisible(),'phone keeps the compact history texture');
 assert((await p.locator('#habit-walk .hcell:not(:disabled)').first().boundingBox()).height>=44);
 assert((await p.locator('#habit-walk .hv-today').boundingBox()).height>=44);
 console.log('PASS C2 compact ledger on a phone: history retained, 44px controls kept');

 // screenshots
 const shot=async(name)=>{await p.evaluate(()=>window.scrollTo(0,0));await p.waitForTimeout(250);await p.screenshot({path:`${shots}/${name}.png`,fullPage:true});};
 for(const width of [1920,1440,390])for(const theme of ['light','dark']){
  await p.addInitScript(th=>{localStorage.setItem('sc-theme',th);localStorage.setItem('sc-motion','reduce');},theme);
  await p.setViewportSize({width,height:width===390?844:1000});
  const tag=`${width}-${theme}`;
  await p.evaluate(th=>localStorage.setItem('sc-theme',th),theme);
  await open();await p.evaluate(th=>document.documentElement.setAttribute('data-theme',th),theme);
  await p.locator('.hv-layout-toggle button').nth(1).click();
  await p.locator('.hv-layout-list').waitFor();
  await p.locator('.hv-filter button').first().click();
  await shot(`list-${tag}`);
  await p.locator('.hv-layout-toggle button').first().click();await shot(`grid-${tag}`);
  await p.locator('#habit-read .hv-today').click();await p.locator('.undo-note').waitFor();await shot(`undo-${tag}`);
  await p.locator('.undo-note').getByRole('button',{name:'Geri al',exact:true}).click();await p.waitForTimeout(500);
  await p.locator('#habit-water .hv-row-menu button').first().click();await p.getByRole('button',{name:'Kaydı düzenle…',exact:true}).click();
  await p.getByRole('dialog',{name:'Gün ayrıntıları',exact:true}).waitFor();await shot(`entry-${tag}`);
  await p.keyboard.press('Escape');await p.waitForTimeout(250);
  await p.locator('.hv-filter button').nth(1).click();await shot(`remaining-${tag}`);
 }
 assert.deepEqual(errors,[]);
 console.log('PASS screenshots written to '+shots);
} finally { await b.close();s.stop(); }
