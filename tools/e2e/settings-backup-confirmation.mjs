import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const srv = await startServer();
const browser = await launch();
let restored;
try {
  const api = await demoAccount(client(srv.url), { history: 0 });
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: srv.url }]);
  const page = await ctx.newPage();
  await page.goto(srv.url + '/settings/server');
  const backups = page.locator('[aria-labelledby=status-backup]');
  await backups.getByRole('button', { name: 'New backup', exact: true }).click();
  await backups.getByRole('button', { name: 'Back up now', exact: true }).click();
  const copy = backups.locator('.status-backup-file').first();
  await copy.waitFor();
  const originalName = (await api.call('/api/account')).body.name;
  assert.equal((await api.call('/api/account', { name: 'Changed after backup' }, 'PATCH')).status, 200);

  const openRestore = async () => {
    await copy.getByRole('button', { name: /^Backup of / }).click();
    await copy.getByRole('button', { name: 'Restore', exact: true }).click();
  };
  const password = copy.locator('input[type=password]');
  const confirm = copy.getByRole('button', { name: 'Restore this backup', exact: true });
  await openRestore();
  await copy.getByRole('button', { name: 'Cancel', exact: true }).click();
  await password.waitFor({ state: 'detached' });
  assert.equal((await api.call('/api/account')).body.name, 'Changed after backup');

  await openRestore();
  await password.fill('incorrect-password');
  await confirm.click();
  await backups.getByRole('alert').getByText('That is not your password.', { exact: true }).waitFor();

  const response = page.waitForResponse(r => /\/api\/admin\/backups\/[^/]+\/restore$/.test(r.url()));
  await password.fill('Demo-password-1');
  await confirm.click();
  assert.equal((await response).status(), 200);
  assert.equal(await srv.exited, 0);

  restored = await startServer({ dataDir: srv.dir });
  const fresh = client(restored.url);
  assert.equal((await fresh.call('/api/auth/login', { email: 'robin@hale.test', password: 'Demo-password-1' })).status, 200);
  const restoredCtx = await browser.newContext({ serviceWorkers: 'block' });
  await restoredCtx.addCookies([{ name: 'sc_session', value: fresh.cookie.split('=')[1], url: restored.url }]);
  const restoredPage = await restoredCtx.newPage();
  await restoredPage.goto(restored.url + '/settings/account');
  await restoredPage.locator('[aria-labelledby=a-account] .set-toggle').click();
  assert.equal(await restoredPage.locator('#a-name').inputValue(), originalName);
  console.log('PASS backup confirmation can be cancelled, rejects the wrong password and restores the account on restart');
} finally {
  await browser.close();
  if (restored) { restored.stop(); await restored.exited; }
  srv.stop();
  await srv.exited;
}
