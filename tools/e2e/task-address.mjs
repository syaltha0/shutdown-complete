// A task named in the address (/tasks/all?task=…) opens with the page: the way in from a search, the focus history and
// a reminder. Leaving for another view closes it, and another link opens the next one without a reload.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const server = await startServer(), browser = await launch();
try {
  const api = await demoAccount(client(server.url), { lang: 'en', history: 0 });
  const task = (id, text, more) => ({ id, text, done: false, created: '2026-12-01T10:00:00.000Z', ...more });
  await api.put('inbox', { items: [task('one', 'Statics homework', { priority: 1 }), task('two', 'Call the dentist'), task('old', 'Handed in', { done: true, doneAt: '2026-12-02' })], lists: [] });
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const c = await browser.newContext({ viewport, reducedMotion: 'reduce' });
    await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    const p = await c.newPage(); p.setDefaultTimeout(8000);
    const detail = p.locator('.tk-detail'), title = () => detail.locator('textarea, input:not([type=checkbox])').first().inputValue();
    await p.goto(server.url + '/tasks/all?task=one');
    await detail.waitFor();
    await p.waitForTimeout(500);
    assert.equal(await title(), 'Statics homework');
    assert.equal(await p.locator('.app-tip.on').count(), 0, 'no hover note over what has just opened');
    if (viewport.width > 600) { await p.keyboard.press('Tab'); await p.keyboard.press('Shift+Tab'); await p.locator('.app-tip.on').waitFor(); }
    await p.goto(server.url + '/tasks/all?task=old');
    await detail.waitFor();
    assert.equal(await title(), 'Handed in', 'also a finished one');
    await p.goto(server.url + '/search?q=dentist');
    await p.locator('a[href="/tasks/all?task=two"]').first().click();
    await detail.waitFor();
    assert.equal(await title(), 'Call the dentist');
    await p.goto(server.url + '/tasks/today');
    await p.locator('.tk-main, .tk-list').first().waitFor();
    assert.equal(await detail.count(), 0);
    await c.close();
  }
  console.log('PASS task address');
} finally { await browser.close(); server.stop(); }
