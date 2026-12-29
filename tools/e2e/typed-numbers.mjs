// Numbers with their thousands apart, as Turkish and English write them: looking at a figure must not change it, and
// "10.000" steps are ten thousand.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';

const server = await startServer(), browser = await launch(), day = `day:${iso(new Date())}`;
try {
  for (const [lang, group, decimal] of [['tr', '.', ','], ['en', ',', '.']]) {
    const api = await demoAccount(client(server.url), { lang, history: 0 });
    const { value: settings } = await api.get('settings');
    await api.put('settings', { ...settings, metrics: [{ id: 'steps', name: 'Steps', kind: 'number', unit: '', target: null }] });
    const { value } = await api.get(day);
    const stored = async () => (await api.get(day)).value.metrics.steps;
    const context = await browser.newContext({ locale: lang === 'tr' ? 'tr-TR' : 'en-GB', reducedMotion: 'reduce' });
    await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    const page = await context.newPage(); page.setDefaultTimeout(8000);
    const box = page.locator('.today-entry input'), saved = () => page.waitForTimeout(1200);
    for (const n of [10000, 1.25]) {
      await api.put(day, { ...value, columns: value?.columns ?? [{ from: null, closedAt: null, blocks: [] }], tasks: [], notes: '', shutdown: { done: false, at: null, steps: {} }, metrics: { steps: n } });
      await page.goto(server.url + '/metrics');
      await page.waitForFunction(() => document.querySelector('.today-entry input')?.value);
      await box.focus(); await box.blur(); await saved();
      assert.equal(await stored(), n, `${lang}: looked at, ${n} stays`);
    }
    for (const [text, n] of [[`12${group}500`, 12500], [`1${group}234${decimal}5`, 1234.5], [`7${decimal}25`, 7.25], ['8000', 8000]]) {
      await box.fill(text); await box.press('Enter'); await saved();
      assert.equal(await stored(), n, `${lang}: ${text}`);
    }
    // scrolling the day with the pointer over the field scrolls, and leaves the figure
    await page.setViewportSize({ width: 1366, height: 700 });
    await page.goto(server.url + '/' + day.replace(':', '/'));
    const field = page.locator('#m-steps');
    await field.click();
    for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, 200); await page.waitForTimeout(150); }
    assert.equal(await field.inputValue(), '8000', `${lang}: the wheel leaves the figure`);
    await field.fill('8001'); await saved();
    assert.equal(await stored(), 8001);
    await context.close();
  }
  console.log('PASS typed numbers');
} finally { await browser.close(); server.stop(); }
