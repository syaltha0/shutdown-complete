import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';
const s = await startServer({env:process.env.HABITS_TEST_DIST ? {STATIC_DIR:process.env.HABITS_TEST_DIST} : {}}), b = await launch();
try {
 const api = await demoAccount(client(s.url), {lang:'en'});
 const settings = (await api.get('settings')).value;
 await api.put('settings', {...settings, metrics:[...settings.metrics, {id:'qa-archived',name:'QA archived',kind:'check',unit:'',target:null,archived:true}]});
 const ctx = await b.newContext({reducedMotion:'reduce',viewport:{width:1280,height:900}});
 await ctx.addCookies([{name:'sc_session',value:api.cookie.split('=')[1],url:s.url}]);
 const p = await ctx.newPage();
 const consoleErrors = []; p.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
 p.on('dialog', () => { throw Error('Native confirmation is forbidden'); });
 await p.goto(s.url+'/metrics'); await p.locator('.metric-seg').waitFor();
 assert.equal(await p.getByText('QA archived',{exact:true}).count(),0);
 await p.goto(s.url+'/day/2026-11-17'); await p.locator('.metrics-box').waitFor();
 assert.equal(await p.locator('.metrics-box').getByText('QA archived',{exact:true}).count(),0);
 console.log('PASS archived habit absent from metric selectors and daily metrics');
 await p.goto(s.url+'/habits');
 const cell = p.locator('.hcell').first(); assert.match(await cell.getAttribute('aria-label'), /: (done|skipped|not yet)$/);
 assert.ok(!(await cell.getAttribute('aria-label')).includes('/'));
 await cell.press('F2');await p.getByRole('dialog',{name:'Day details',exact:true}).waitFor();
 await p.locator('.hv-entry textarea').fill('Historical check-in');await p.locator('.hv-entry button[type=submit]').click();
 // the note dot appears once the save re-renders the cell; on a loaded machine that takes a moment
 await cell.locator('.hv-note-dot').waitFor().catch(async (error) => {
   // rare in the full suite (2026-12-20, twice) and not reproduced alone: say what the page and the server held
   const label = await cell.getAttribute('aria-label').catch(() => '?');
   const month = new Date().toISOString().slice(0, 7), prev = new Date(Date.now() - 31 * 864e5).toISOString().slice(0, 7);
   const days = (await api.call(`/api/docs?from=day:${prev}-01&to=day:${month}-31`)).body ?? [];
   const notes = days.filter((d) => d.value?.habitNotes && Object.keys(d.value.habitNotes).length).map((d) => `${d.key} v${d.version} ${JSON.stringify(d.value.habitNotes)}`);
   console.log('DIAG cell', label, 'notes on the server', JSON.stringify(notes), 'dialog open', await p.getByRole('dialog').count(), 'console errors', JSON.stringify(consoleErrors.slice(-5)));
   throw error;
 });
 assert.equal(await cell.locator('.hv-note-dot').count(),1);
 await p.locator('.hv-disclosure').first().click();
 await p.getByRole('button',{name:'Archive',exact:true}).click();
 await p.getByRole('button',{name:'Undo',exact:true}).click();
 assert.ok(await p.locator('.hv-name').count());
 await p.locator('details').last().locator('summary').click();
 await p.getByRole('button',{name:/QA archived \/ Delete for good/}).click();
 await p.getByRole('dialog').getByRole('button',{name:'Cancel',exact:true}).click();
 assert.ok((await api.get('settings')).value.metrics.some(m=>m.id==='qa-archived'));
 console.log('PASS localized single habit state, archive undo and cancelled in-app deletion');
 await p.goto(s.url+'/tasks');
 const input = p.locator('.tk-add input').first(); await input.fill('QA tomorrow 9 #Missing !1');
 await p.getByText('#Missing list does not exist', {exact:false}).waitFor();
 console.log('PASS unknown list preview');
 await p.setViewportSize({width:390,height:844}); await p.goto(s.url+'/year/2026');
 await p.locator('.year-mobile-month').first().waitFor();
 assert.equal(await p.locator('.year-mobile-month').count(),12);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=390));
 assert.ok(await p.locator('.year-mobile-month').first().evaluate(e=>e.getBoundingClientRect().height>=44));
 mkdirSync('reports/shots/manual-qa-habits',{recursive:true});
 await p.screenshot({path:'reports/shots/manual-qa-habits/year-phone.png',fullPage:false});
 console.log('PASS year phone layout and accessible month targets');
 await ctx.close();
} finally { await b.close(); await s.stop(); }
