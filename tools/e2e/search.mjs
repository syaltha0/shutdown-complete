import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';
const s = await startServer(), b = await launch();
mkdirSync('reports/search',{recursive:true});
try {
  const other = await demoAccount(client(s.url), {email:'private@search.test', history:0});
  await other.put('day:2026-11-20',{notes:'PrivateSearchSecret',tasks:[],columns:[]});
  for (const lang of ['en','tr']) {
    const api = await demoAccount(client(s.url), {lang, history:730});
    const billName = 'Fibre Internet SearchBill';
    await api.put('bills', {currency:'EUR', items:[{
      id:'search-bill', name:billName, amount:10, cycle:'monthly', anchor:'2026-11-01', kind:'bill', paid:[],
    }]});
    assert.deepEqual((await api.call('/api/search?q=SearchBill')).body, []);
    const {value:settings} = await api.get('settings');
    await api.put('settings', {...settings, features:{...settings.features, bills:true}});
    for (const key of ['week:2026-W48', 'month:2026-11', 'quarter:2026-Q4', 'year:2026']) {
      await api.put(key, { goals: [{ id: 'period', text: 'SearchPeriodNeedle', done: false }] });
    }
    await api.put('day:2026-11-19',{notes:'ŞİŞLİ çalışma SearchNeedle',tasks:[],columns:[]});
    const samples=[];
    for(let i=0;i<8;i++) { const start=performance.now(); const r=await api.call('/api/search?q=chapter'); assert.equal(r.status,200); samples.push(performance.now()-start); }
    writeFileSync(`reports/search/performance-${lang}.json`,JSON.stringify({history:730,roundTripMs:samples,maxMs:Math.max(...samples)},null,2));
    assert.equal((await api.call('/api/search?q=PrivateSearchSecret')).body.length,0);
    assert.equal((await api.call('/api/search?q=x')).status,400);
    const hits=(await api.call('/api/search?q=sisli%20calisma')).body;
    assert.ok(hits.some(r=>r.key==='day:2026-11-19'));
    for(const theme of ['light','dark']) for(const width of [1440,390]) {
      const context=await b.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
      await context.addInitScript(theme=>localStorage.setItem('sc-theme',theme),theme);
      await context.addCookies([{name:'sc_session',value:api.cookie.split('=')[1],url:s.url}]);
      const p=await context.newPage(); await p.goto(s.url+'/search');
      await p.locator('.history-search').waitFor();
      await p.evaluate(theme=>{document.documentElement.dataset.theme=theme;},theme);
      await p.keyboard.press('Control+k');
      await p.locator('.command-palette input').fill('sisli calisma');
      await p.locator('.command-palette .history-result').first().waitFor();
      assert.ok(await p.locator('.command-palette mark').count());
      const resultIndex = await p.locator('.command-palette [role="option"]').evaluateAll(options=>options.findIndex(el=>el.querySelector('.history-result')));
      for(let i=0;i<resultIndex;i++) await p.keyboard.press('ArrowDown');
      await p.keyboard.press('Enter'); await p.waitForURL('**/day/2026-11-19');
      await p.goto(s.url+'/search?q=sisli%20calisma');
      await p.locator('.history-link').first().waitFor();
      assert.equal(await p.locator('.history-filters button').first().innerText(),lang==='tr'?'Tümü':'All');
      assert.ok((await p.locator('.history-link small').first().innerText()).startsWith(lang==='tr'?'Gün notu':'Day note'));
      assert.ok((await p.locator('.history-search').innerText()).includes('ŞİŞLİ'));
      assert.equal(await p.locator('.history-search').getByText('PrivateSearchSecret').count(),0);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await p.screenshot({path:`reports/search/${lang}-${theme}-${width}.png`,fullPage:true});
      await p.goto(s.url+'/search?q=SearchPeriodNeedle');
      await p.locator('.history-link').first().waitFor();
      const headings = await p.locator('.history-search section h2').allTextContents();
      assert.equal(headings.length, 4);
      assert.ok(headings.every(title => !title.includes('Invalid Date')), headings.join(' | '));
      assert.ok(headings.includes(lang === 'tr' ? '48. hafta, 2026' : 'Week 48, 2026'), headings.join(' | '));
      const billKind = lang === 'tr' ? 'Faturalar' : 'Bills';
      const billFilter = p.locator('.history-filters').getByRole('button', {name:billKind, exact:true});
      await billFilter.click();
      assert.equal(await p.locator('.history-link').count(),0);
      await p.locator('.history-message button').click();
      assert.equal(await p.locator('.history-link').count(), 4);
      const field = p.locator('.history-field input');
      await p.locator('.history-field button').click();
      assert.equal(await field.inputValue(), '');
      assert.equal(new URL(p.url()).searchParams.has('q'), false);
      assert.ok(await field.evaluate(el => el === document.activeElement));
      await billFilter.click();
      assert.ok(await field.evaluate(el => el === document.activeElement));
      await field.fill('SearchBill');
      const bill = p.locator('.history-link').filter({hasText:billName});
      await bill.waitFor();
      assert.equal(await billFilter.getAttribute('aria-pressed'), 'true');
      assert.equal(await bill.locator('strong').innerText(), billName);
      assert.equal(await bill.locator('.history-result > span').count(), 0);
      assert.ok(await bill.locator('mark').count());
      assert.equal(await bill.locator('small').innerText(),billKind);
      assert.equal(await bill.getAttribute('href'),'/bills');
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if (lang === 'en') await p.screenshot({path:`reports/search/bill-${theme}-${width}.png`,fullPage:true});
      await bill.click();
      await p.waitForURL('**/bills');
      await context.close(); console.log(`PASS search ${lang} ${theme} ${width}`);
    }
  }
} finally { await b.close(); s.stop(); }
