// One-tap metric suggestions in the metrics editor: each adds a ready metric, and an added one is no longer offered.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const server = await startServer();
const browser = await launch();
try {
  for (const lang of ['en', 'tr']) {
    const api = await demoAccount(client(server.url), { lang, history: 0 });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    const page = await context.newPage();
    await page.goto(server.url + '/metrics#s-metrics');
    const group = page.getByRole('group', { name: lang === 'en' ? 'Suggestions' : 'Öneriler' });
    await group.waitFor();
    const sleep = lang === 'en' ? 'Sleep' : 'Uyku';
    const before = (await api.get('settings')).value.metrics.length;
    const saved = page.waitForResponse(r => r.url().endsWith('/api/doc/settings') && r.request().method() === 'PUT' && r.ok());
    await group.getByRole('button', { name: sleep }).click();
    await saved;
    const metrics = (await api.get('settings')).value.metrics;
    assert.equal(metrics.length, before + 1);
    assert.deepEqual({ ...metrics.at(-1), id: undefined }, { id: undefined, name: sleep, kind: 'number', unit: lang === 'en' ? 'h' : 'sa', target: 8 });
    assert.equal(await group.getByRole('button', { name: sleep }).count(), 0, 'an added suggestion is not offered again');
    assert.equal(await group.getByRole('button').count(), 4);
    console.log(`PASS suggestions add a ready metric and step aside (${lang})`);
    await context.close();
  }
} finally {
  await browser.close();
  await server.stop();
}
