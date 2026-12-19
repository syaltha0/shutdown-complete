import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const srv = await startServer();
const browser = await launch();
let restored;
try {
  const api = await demoAccount(client(srv.url), { history: 0 });
  const plannerKey = 'week:2026-W49';
  await api.put(plannerKey, { items: [], notes: 'Before backup' });
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: srv.url }]);
  const page = await ctx.newPage();
  await page.goto(srv.url + '/settings/server');
  const backups = page.locator('[aria-labelledby=status-backup]');
  await backups.getByRole('button', { name: 'New backup', exact: true }).click();
  await backups.getByRole('button', { name: 'Back up now', exact: true }).click();
  const copy = backups.locator('.status-backup-file').first();
  await copy.waitFor();
  assert.equal((await api.call('/api/account', { name: 'Changed after backup' }, 'PATCH')).status, 200);
  await api.put(plannerKey, { items: [], notes: 'Changed after backup' });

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
  assert.equal((await api.get(plannerKey)).value.notes, 'Changed after backup');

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
  assert.equal(await restoredPage.locator('#a-name').inputValue(), 'Changed after backup');
  assert.equal((await fresh.get(plannerKey)).value.notes, 'Before backup');
  console.log('PASS backup confirmation allows cancellation, rejects the wrong password and restores planner data while preserving the current account');
} finally {
  await browser.close();
  if (restored) { restored.stop(); await restored.exited; }
  srv.stop();
  await srv.exited;
}
