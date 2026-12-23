import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';
import { saveSettings } from '../lib/settings.mjs';

const server = await startServer();
let browser;
const chunk = lang => new RegExp(`/assets/${lang}-[^/]+\\.js$`);

try {
  browser = await launch();

  async function visit(lang, locale, title) {
    const account = await demoAccount(client(server.url), { lang, history: 0 });
    const context = await browser.newContext({ locale, reducedMotion: 'reduce' });
    await context.addCookies([{ name: 'sc_session', value: account.cookie.split('=')[1], url: server.url }]);
    const page = await context.newPage();
    const requests = [];
    // The install worker fills its offline cache independently of the page's language startup.
    context.on('request', request => { if (!request.serviceWorker()) requests.push(request.url()); });
    await page.goto(server.url + '/personalize');
    await page.getByRole('heading', { level: 1, name: title, exact: true }).waitFor();
    assert.ok(requests.some(url => chunk(lang).test(url)), `${lang} dictionary loaded at startup`);
    assert.ok(!requests.some(url => chunk(lang === 'en' ? 'tr' : 'en').test(url)), 'alternate dictionary deferred at startup');
    console.log(`PASS ${lang} startup requests only the active dictionary`);
    return { context, page };
  }

  async function switchTo(page, button, title, locale) {
    await page.getByRole('button', { name: button, exact: true }).click();
    await page.getByRole('heading', { level: 1, name: title, exact: true }).waitFor();
    assert.equal(await page.locator('html').getAttribute('lang'), locale);
  }

  const english = await visit('en', 'en-GB', 'Personalize');
  await english.page.keyboard.press('Control+k');
  await english.page.getByRole('combobox', { name: 'Command palette' }).fill('kişiselleştir');
  await english.page.getByRole('option', { name: 'Personalize', exact: true }).waitFor();
  await english.page.keyboard.press('Escape');
  console.log('PASS bilingual command search from English');

  await switchTo(english.page, 'Türkçe', 'Kişiselleştir', 'tr-TR');
  await saveSettings(english.page);
  await english.page.reload();
  await english.page.getByRole('heading', { level: 1, name: 'Kişiselleştir', exact: true }).waitFor();
  assert.equal(await english.page.locator('html').getAttribute('lang'), 'tr-TR');
  console.log('PASS Turkish switch and reload');

  // Start with an untouched Turkish cache so offline English requires real warming.
  const turkish = await visit('tr', 'tr-TR', 'Kişiselleştir');
  const offlineReady = await turkish.page.evaluate(async () => {
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      const paths = (await Promise.all((await caches.keys()).map(async name => (await (await caches.open(name)).keys()))))
        .flat().map(request => new URL(request.url).pathname);
      if (navigator.serviceWorker.controller && paths.includes('/api/doc/settings') &&
          ['en', 'tr'].every(lang => paths.some(path => path.startsWith(`/assets/${lang}-`) && path.endsWith('.js')))) return true;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    return false;
  });
  assert.ok(offlineReady, 'the first visit cached both dictionaries and account settings');
  await turkish.context.setOffline(true);
  await turkish.page.reload();
  await turkish.page.getByRole('heading', { level: 1, name: 'Kişiselleştir', exact: true }).waitFor();
  await switchTo(turkish.page, 'English', 'Personalize', 'en-GB');
  console.log('PASS offline Turkish reload and switch to English after one online visit');
} finally {
  await browser?.close();
  await server.stop();
}
