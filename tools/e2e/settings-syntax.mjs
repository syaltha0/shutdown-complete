import { saveSettings } from '../lib/settings.mjs';
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';
const srv = await startServer(), browser = await launch();
try {
  const api = await demoAccount(client(srv.url), {lang:'en', history:0});
  await api.put('inbox', { items: [{ id: 'first', text: 'First task', done: false, created: '2026-01-01T09:00:00.000Z' }] }); // the list's tools come with the first task
  const ctx = await browser.newContext({viewport:{width:390,height:844}});
  await ctx.addCookies([{name:'sc_session',value:api.cookie.split('=')[1],url:srv.url}]);
  const p = await ctx.newPage();
  await saveSettings(p);await p.goto(srv.url+'/tasks/all');
  await p.locator('.tk-tools summary').click();
  await p.locator('[aria-labelledby="s-smart-syntax"]').getByRole('switch').click();
  await p.waitForTimeout(1200);
  assert.equal((await api.get('settings')).value.smartTaskSyntax,false);
  await saveSettings(p);await p.reload();
  await p.locator('#tk-new').fill('Plain #');
  assert.equal(await p.locator('.capture-lists').count(), 0, 'no list suggestions with recognition disabled');
  await p.locator('#tk-new').fill('');
  const save = async (text, kind) => {
    if (kind === 'tasks') { await p.locator('#tk-new').fill(text); await p.locator('#tk-new').press('Enter'); }
    else if (kind === 'quick') {
      await p.locator('.tabbar').getByRole('button',{name:'Add task',exact:true}).click();
      const capture = p.locator('.quick-capture').getByRole('textbox');
      await capture.fill(text); await capture.press('Enter');
      await p.locator('.quick-capture').waitFor({state:'detached'});
    } else {
      await p.keyboard.press('Control+k');
      await p.locator('.command-palette input').fill('Task: '+text);
      await p.keyboard.press('Enter'); await p.locator('.command-palette').waitFor({state:'detached'});
    }
    await p.waitForTimeout(1200);
    const item=(await api.get('inbox')).value.items.find(x=>x.text===text);
    assert(item,kind+' preserves literal title');
    assert.equal(item.due,undefined); assert.equal(item.tags,undefined);
  };
  for (const kind of ['tasks','quick','palette']) await save(kind+' tomorrow 10:00 @review !1 ~1h15m #Inbox',kind);
  await p.locator('.tk-tools summary').click();
  await p.locator('[aria-labelledby="s-smart-syntax"]').getByRole('switch').click();
  await p.waitForTimeout(1200); await saveSettings(p);await p.reload();
  assert.equal((await api.get('settings')).value.smartTaskSyntax,true);
  await p.locator('#tk-new').fill('Parsed tomorrow 10:00'); await p.locator('#tk-new').press('Enter');
  await p.waitForTimeout(1200);
  assert.equal((await api.get('inbox')).value.items.find(x=>x.text==='Parsed').dueTime,'10:00');
  console.log('Smart task syntax: persistence, Tasks, QuickCapture, palette literal capture and re-enable passed.');
} finally {await browser.close();srv.stop();}
