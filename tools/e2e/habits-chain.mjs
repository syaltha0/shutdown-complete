// Habits chain view: a year of X's per habit, links across rest days, a miss breaks the chain, today extends it.
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {launch} from '../lib/browser.mjs';
import {startServer,client} from '../lib/server.mjs';
import {demoAccount,iso} from '../lib/demo.mjs';
import {shift} from '../../client/src/lib/habits.ts';

const fixtureNow = new Date(2026, 10, 29, 12);
const t=iso(fixtureNow), first=shift(t,-29);
const check=(id,name)=>({id,name,kind:'check',target:null,unit:'',since:first});
const shots=process.env.HABITS_CHAIN_SHOTS??`${process.env.TEMP ?? '/tmp'}/habits-chain`;mkdirSync(shots,{recursive:true});
const s=await startServer({env:process.env.HABITS_TEST_DIST?{STATIC_DIR:process.env.HABITS_TEST_DIST}:{}}),b=await launch();
try {
 const api=await demoAccount(client(s.url),{lang:'tr',today:fixtureNow}),settings=(await api.get('settings')).value;
 await api.put('settings',{...settings,metrics:[check('read','20 sayfa oku'),check('walk','Yürüyüş')],features:{...settings.features,habits:true}});
 const base=(await api.get('day:'+t)).value;
 for(let i=0;i<30;i++){const d=shift(first,i);await api.put('day:'+d,{...base,metrics:{read:d!==t&&d!==shift(t,-10)&&d!==shift(t,-5),walk:i%2===0},skippedHabits:d===shift(t,-5)?['read']:[]});}
 const c=await b.newContext({locale:'tr',reducedMotion:'reduce',viewport:{width:1440,height:900}});
 await c.addCookies([{name:'sc_session',value:api.cookie.split('=')[1],url:s.url}]);
 const p=await c.newPage();await p.clock.setFixedTime(fixtureNow);const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const day=d=>p.locator(`.hc-day[data-date="${d}"]`);
 await p.goto(s.url+'/habits?view=chain');await p.locator('.hc[aria-busy=false]').waitFor();

 assert.equal(await p.locator('.hc-pick select').inputValue(),'read','first habit is shown');
 assert.equal(await day(shift(t,-10)).getAttribute('data-state'),'miss','an unticked past day breaks the chain');
 assert.equal(await day(shift(t,-5)).getAttribute('data-state'),'rest','a skipped day is a rest day');
 assert.equal(await day(shift(t,-5)).getAttribute('data-left'),'true','the chain passes over the rest day');
 assert.equal(await day(shift(t,-5)).getAttribute('data-right'),'true');
 assert.equal(await day(shift(t,-11)).getAttribute('data-right'),null,'no link into a miss');
 assert.equal(await day(t).getAttribute('data-state'),'open','today is still open');
 assert.equal(await day(shift(t,-1)).getAttribute('data-right'),null,'today is not linked before it is marked');
 assert.equal(await p.locator('.hc-figure strong').first().textContent(),'8','current chain = the 8 days since the miss');
 assert.equal(await day(shift(t,1)).isDisabled(),true,'future days are locked');
 assert.equal(await day(first).getAttribute('data-left'),null,'a chain never starts on a rest day before the habit began');
 assert.equal(await day(shift(first,-1)).getAttribute("data-state"),"idle","days before the habit began carry no mark");
 console.log('PASS chain: X, rest, miss, open and links match the history');

 await p.screenshot({path:`${shots}/chain-1440-light.png`,fullPage:true});
 await p.locator('.hc-today').click();await p.waitForTimeout(900);
 assert.equal((await api.get('day:'+t)).value.metrics.read,true,'mark today writes the day');
 assert.equal(await day(t).getAttribute('data-state'),'done');
 assert.equal(await day(shift(t,-1)).getAttribute('data-right'),'true','today joins the chain');
 assert.equal(await p.locator('.hc-figure strong').first().textContent(),'9');
 await day(shift(t,-10)).click();await p.waitForTimeout(900);
 assert.equal((await api.get('day:'+shift(t,-10))).value.metrics.read,true,'a past day can be ticked from the calendar');
 assert.equal(await day(shift(t,-11)).getAttribute('data-right'),'true','the repaired day reconnects the chain');
 console.log('PASS chain: marking today and repairing a miss update the day and the links');

 await p.locator('.hc-pick select').selectOption('walk');await p.waitForTimeout(900);
 const views=(await api.get('settings')).value.views?.habits;
 assert.equal(views?.period,undefined,'a ?view=chain link does not change the saved period');
 assert.equal(views?.chain,'walk','the chosen habit is remembered');
 await p.goto(s.url+'/habits');await p.locator('.hv-toolbar').waitFor();
 await p.getByRole('button',{name:'Zincir'}).click();await p.locator('.hc[aria-busy=false]').waitFor();await p.waitForTimeout(900);
 assert.equal((await api.get('settings')).value.views.habits.period,'chain','the chain view is saved');
 assert.equal(await p.locator('.hc-pick select').inputValue(),'walk');
 await day(shift(t,-2)).focus();await p.keyboard.press('ArrowRight');
 assert.equal(await p.evaluate(()=>document.activeElement?.dataset.date),shift(t,-1),'arrow keys move by day');
 await p.locator('.hc-head .stepper button').first().click();await p.locator('.hc[aria-busy=false]').waitFor();
 assert.equal(await p.locator('.hc-day').first().getAttribute('data-date'),'2025-01-01','the calendar steps to last year');
 console.log('PASS chain: habit choice and view persist, keys move by day, the year steps back');

 for(const [w,h,theme] of [[1440,900,'dark'],[390,844,'light']]){
  await p.setViewportSize({width:w,height:h});await p.goto(s.url+'/habits');await p.locator('.hc[aria-busy=false]').waitFor();
  await p.evaluate(x=>document.documentElement.dataset.theme=x,theme);await p.waitForTimeout(300);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow at '+w);
  await p.screenshot({path:`${shots}/chain-${w}-${theme}.png`,fullPage:true});
 }
 // the months style: one table, days run down
 await p.setViewportSize({width:1440,height:900});await p.goto(s.url+'/habits');await p.locator('.hc[aria-busy=false]').waitFor();
 await p.locator('.hc-pick select').selectOption('read');
 await p.getByRole('button',{name:'Aylar',exact:true}).click();await p.locator('.hm').waitFor();await p.waitForTimeout(900);
 assert.equal((await api.get('settings')).value.views.habits.chainStyle,'months');
 assert.equal(await p.locator('.hm .hc-day').count(),365);
 const [a,z]=[await day(shift(t,-2)).boundingBox(),await day(shift(t,-1)).boundingBox()];
 assert.ok(Math.abs(a.x-z.x)<1&&Math.abs(a.y+a.height-z.y)<1,'the next day sits right below: the chain is unbroken and vertical');
 await day(shift(t,-2)).focus();await p.keyboard.press('ArrowDown');
 assert.equal(await p.evaluate(()=>document.activeElement?.dataset.date),shift(t,-1));
 await day('2026-11-05').focus();await p.keyboard.press('ArrowLeft');
 assert.equal(await p.evaluate(()=>document.activeElement?.dataset.date),'2026-11-05','a locked day is not reached');
 await p.evaluate(()=>{document.documentElement.dataset.theme='light';});await p.waitForTimeout(300);
 await p.screenshot({path:`${shots}/months-1440-light.png`,fullPage:true});
 await p.setViewportSize({width:390,height:844});await p.waitForTimeout(300);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'months fit the phone');
 const touch=await day(t).boundingBox();assert.ok(touch.width>=24&&touch.height>=24,'touch size '+JSON.stringify(touch));
 await p.screenshot({path:`${shots}/months-390-light.png`,fullPage:true});
 console.log('PASS chain months: a column per month, vertical links, keys, phone size');
 // one Tab stop for a year of days, wherever the arrows left it
 const stops=()=>p.locator('.hm [data-roving][tabindex="0"]').evaluateAll(es=>es.map(e=>e.dataset.date));
 assert.equal((await stops()).length,1,'the year is one Tab stop');
 await day(shift(t,-3)).focus();assert.deepEqual(await stops(),[shift(t,-3)],'and remembers where it was');
 // on paper: one upright A4 page, whichever style, with nothing of the app around it
 await p.setViewportSize({width:1440,height:900});
 for (const name of ['Takvim','Aylar']) {
  await p.getByRole('button',{name,exact:true}).click();await p.locator('.hc[aria-busy=false]').waitFor();await p.waitForTimeout(300);
  assert.equal(await p.getByRole('button',{name:'Bu yılı duvar posteri olarak yazdır'}).isVisible(),true);
  const pdf=await p.pdf({preferCSSPageSize:true,printBackground:true,path:`${shots}/poster-${name}.pdf`});
  const text=pdf.toString('latin1');
  assert.equal((text.match(/\/Type\s*\/Page\b(?!s)/g)??[]).length,1,name+' fits one page');
  const [,w,h]=text.match(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/);assert.ok(+h>+w,'upright');
  await p.emulateMedia({media:'print'});
  assert.equal(await p.locator('.hc-poster').isVisible(),true);assert.equal(await p.locator('.hc-head').isVisible(),false);
  await p.emulateMedia({media:null});
 }
 console.log('PASS chain poster: one upright A4 page in both styles');
 // the links style: a vertical chain, today on top
 const link=d=>p.locator(`.hl-day[data-date="${d}"]`),attr=(d,a)=>link(d).getAttribute(a);
 await p.setViewportSize({width:1440,height:900});await p.goto(s.url+'/habits');await p.locator('.hc[aria-busy=false]').waitFor();
 await p.locator('.hc-pick select').selectOption('read');
 await p.getByRole('button',{name:'Halkalar',exact:true}).click();await p.locator('.hl-day').first().waitFor();await p.waitForTimeout(900);
 assert.equal((await api.get('settings')).value.views.habits.chainStyle,'links','the style is saved');
 assert.equal(await p.locator('.hl-day').count(),30,'the chain starts on the first done day');
 assert.equal(await p.locator('.hl-day').first().getAttribute('data-date'),t,'today is on top');
 assert.notEqual(await attr(shift(t,-1),'data-side'),await attr(shift(t,-2),'data-side'),'links alternate front and side');
 assert.equal(await attr(shift(t,-5),'data-joined'),'true','a rest day inside a run stays a link');
 const [upper,lower]=[await link(shift(t,-1)).locator('rect').boundingBox(),await link(shift(t,-2)).locator('rect').boundingBox()];
 assert.ok(upper.y<lower.y&&upper.y+upper.height>lower.y,'neighbouring links overlap vertically');
 // two clicks: done -> skipped -> empty
 await link(shift(t,-10)).click();await link(shift(t,-10)).click();await p.waitForTimeout(900);
 assert.notEqual((await api.get('day:'+shift(t,-10))).value.metrics.read,true,'a link can be taken out');
 assert.equal(await attr(shift(t,-10),'data-joined'),null,'and leaves a gap');
 await p.locator('.hc-today').click();await p.waitForTimeout(900);
 assert.equal(await attr(t,'data-state'),'open');
 const kept=await attr(shift(t,-1),'data-side');
 await p.screenshot({path:`${shots}/links-1440-light.png`,fullPage:true});
 await p.locator('.hc-today').click();await p.waitForTimeout(900);
 assert.equal(await attr(t,'data-joined'),'true','today adds a link');
 assert.equal(await attr(shift(t,-1),'data-side'),kept,'without turning the others');
 await link(shift(t,-1)).focus();await p.keyboard.press('ArrowDown');
 assert.equal(await p.evaluate(()=>document.activeElement?.dataset.date),shift(t,-2));
 await p.setViewportSize({width:390,height:844});await p.evaluate(()=>document.documentElement.dataset.theme='dark');await p.waitForTimeout(300);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'links fit the phone');
 await p.screenshot({path:`${shots}/links-390-dark.png`,fullPage:true});
 console.log('PASS chain links: vertical, interlocked, gaps, marking and keys');
 assert.deepEqual(errors,[]);
 console.log('PASS chain: fits phone width, no page errors; screenshots in '+shots);
} finally {await b.close();s.stop();}
