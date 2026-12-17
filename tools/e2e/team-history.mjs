import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const server = await startServer();
try {
  const owner = await demoAccount(client(server.url), { lang: 'en' });
  const member = await demoAccount(client(server.url), { lang: 'tr' });
  async function call(account, path, value) {
    const result = await account.call(path, value);
    assert.equal(result.status, 200, `${path}: ${JSON.stringify(result.body)}`);
    return result.body;
  }
  const memberInfo = await call(member, '/api/account');
  const ownerInfo = await call(owner, '/api/account');
  await call(owner, '/api/friends', { email: memberInfo.email });
  await call(member, `/api/friends/${ownerInfo.id}/accept`, {});
  const team = await call(owner, '/api/teams', { name: 'Shared research' });
  await call(owner, `/api/teams/${team.id}/members`, { id: memberInfo.id });

  const browser = await launch();
  try {
    async function project(account, lang) {
      const context = await browser.newContext({
        locale: lang, reducedMotion: 'reduce',
        viewport: lang === 'tr' ? { width: 390, height: 844 } : { width: 1280, height: 800 },
      });
      await context.addCookies([{ name: 'sc_session', value: account.cookie.split('=')[1], url: server.url }]);
      const page = await context.newPage();
      await page.goto(`${server.url}/team/${team.id}`);
      await page.getByRole('heading', { name: 'Shared research', exact: true }).waitFor();
      await page.getByRole('button', { name: lang === 'tr' ? 'Üyeler' : 'Members', exact: true }).click();
      return page;
    }
    const history = [
      { lang: 'en', title: 'Membership history', added: 'Robin added Deniz.', created: 'Robin created the project.' },
      { lang: 'tr', title: 'Üyelik geçmişi', added: 'Robin, Deniz adlı kişiyi projeye ekledi.', created: 'Robin projeyi oluşturdu.' },
    ];
    for (const { lang, title, added, created } of history) {
      if (lang === 'tr') {
        const { value } = await owner.get('settings');
        await owner.put('settings', { ...value, lang });
      }
      const page = await project(owner, lang);
      const opener = page.getByRole('button', { name: title, exact: true });
      await opener.click();
      const dialog = page.getByRole('dialog', { name: title, exact: true });
      await dialog.getByText(added, { exact: true }).waitFor();
      assert.deepEqual(await dialog.locator('li > div').allTextContents(), [added, created]);
      assert.equal(await dialog.locator('time[datetime]').count(), 2);
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      assert.ok(await opener.evaluate((button) => button === document.activeElement));
      await page.context().close();
    }
    const page = await project(member, 'tr');
    const members = page.getByRole('dialog', { name: 'Üyeler', exact: true });
    await members.getByText('Robin', { exact: true }).waitFor();
    assert.equal(await members.getByRole('button', { name: 'Üyelik geçmişi' }).count(), 0);
    console.log('PASS  owners can read localized membership history and members have no control');
  } finally {
    await browser.close();
  }
} finally {
  server.stop();
  await server.exited;
}
