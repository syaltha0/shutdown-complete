import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';
import { saveSettings } from '../lib/settings.mjs';

const srv = await startServer();
const browser = await launch();
const labels = {
  en: ['Choose', 'Show the tour again', 'Review setup', 'Next', 'Back', 'Start planning', 'Update your setup'],
  tr: ['Seç', 'Turu yeniden göster', 'Kurulumu gözden geçir', 'İleri', 'Geri', 'Planlamaya başla', 'Kurulumu güncelle'],
};

try {
  for (const lang of ['en', 'tr']) {
    const api = await demoAccount(client(srv.url), { lang, history: 0 });
    for (const phone of [false, true]) {
      const ctx = await browser.newContext({
        locale: lang,
        viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
        isMobile: phone, hasTouch: phone, reducedMotion: 'reduce', serviceWorkers: 'block',
      });
      await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: srv.url }]);
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const [choose, show, review, next, back, finish, setupTitle] = labels[lang];
      const dataAction = async name => {
        await page.goto(srv.url + '/settings/data');
        await page.locator('[aria-labelledby=s-tour]').getByRole('button', { name: choose, exact: true }).click();
        await page.getByRole('button', { name, exact: true }).click();
      };
      const tour = page.getByRole('dialog').filter({ has: page.locator('#tour-title') });
      const tourButton = name => tour.getByRole('button', { name, exact: true });
      const assertFits = async locator => {
        await locator.waitFor();
        assert(await locator.evaluate(el => {
          const box = el.getBoundingClientRect();
          return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight;
        }), 'tour control fits in viewport');
      };
      await dataAction(show);
      await page.waitForURL('**/day/*');
      const titles = new Set();
      for (let step = 0; step < 9; step++) {
        const title = await tour.locator('h2').innerText();
        assert(!titles.has(title), 'tour visits a different step');
        titles.add(title);
        if (step === 1) {
          await tourButton(back).click();
          assert.equal(await tour.locator('h2').innerText(), [...titles][0]);
          await tourButton(next).click();
          assert.equal(await tour.locator('h2').innerText(), title);
        }
        const button = tourButton(step === 8 ? finish : next);
        await button.click({ trial: true });
        await assertFits(button);
        await button.click();
      }
      await tour.waitFor({ state: 'hidden' });
      await saveSettings(page);
      await page.waitForURL('**/settings/data#s-getting-started');
      await page.reload();
      await page.locator('#s-getting-started').waitFor();
      assert.equal((await api.get('settings')).value.tourDone, true);

      await dataAction(review);
      const welcome = page.locator('.welcome');
      await welcome.waitFor();
      assert.equal(await welcome.locator('h1').innerText(), setupTitle);
      const go = welcome.locator('.welcome-foot .primary');
      const selected = welcome.locator('.wtile[aria-pressed=true]');
      if (!(await welcome.locator('#w-name').inputValue())) await welcome.locator('#w-name').fill('Settings QA');
      if (!(await selected.count())) await welcome.locator('.wtile').first().click();
      await go.click();
      await welcome.locator('.welcome-foot .ghost').click();
      await selected.first().waitFor();
      await go.click();
      await go.click();
      await go.click();
      await tour.waitFor();
      await tour.locator('.tour-foot > .ghost').click();
      await saveSettings(page);
      await page.reload();
      await page.locator('.day-screen').waitFor();
      const saved = (await api.get('settings')).value;
      assert.equal(saved.setupDone, true);
      assert.equal(saved.setupAgain, false);
      assert.equal(saved.lang, lang);
      assert(saved.profile.uses.length > 0);
      assert.deepEqual(errors, []);
      console.log('PASS tour and setup from Data & help, ' + lang + ', ' + (phone ? 'phone' : 'desktop'));
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  srv.stop();
  await srv.exited;
}
