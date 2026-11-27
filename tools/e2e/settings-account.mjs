import { createHmac } from 'node:crypto';
import { base32Decode } from '../../server/src/auth.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const srv = await startServer();
const api = await demoAccount(client(srv.url), { lang: 'en' });
const browser = await launch();
let restored;
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: srv.url }]);
const page = await ctx.newPage();
const stage = process.argv.includes('--before') ? 'before' : 'after';
const dir = join(process.env.LOCALAPPDATA, 'Temp/settings-review/account');
mkdirSync(dir, { recursive: true });
let passed = 0;
const check = (name, ok) => { assert.ok(ok, name); passed++; console.log('PASS ' + name); };
const card = id => page.locator(`section.set-row[aria-labelledby="${id}"]`);
try {
  for (const tab of ['account', 'server', 'status']) {
    for (const width of [1440, 390]) for (const theme of ['light', 'dark']) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(srv.url + '/settings/' + tab);
      await page.evaluate(t => localStorage.setItem('sc-theme', t), theme);
      await page.reload();
      await page.locator(tab === 'account' ? '#a-account' : '#status-health').waitFor();
      await page.screenshot({ path: join(dir, `${stage}-${tab}-${width}-${theme}.png`), fullPage: true });
      if (stage === 'after') check(`${tab} fits ${width} ${theme}`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
  }
  if (stage === 'after') {
    await page.goto(srv.url + '/settings/account');
    await page.locator('#a-name').fill('Account review');
    await card('a-account').getByRole('button', { name: 'Save', exact: true }).click();
    await card('a-account').locator('.ok-line').waitFor();
    await page.reload();
    check('profile persists', await page.locator('#a-name').inputValue() === 'Account review');
    await page.route('**/api/account', route => route.request().method() === 'PATCH' ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"other"}' }) : route.continue());
    await page.locator('#a-name').fill('Rejected name');
    await card('a-account').getByRole('button', { name: 'Save', exact: true }).click();
    await card('a-account').getByRole('alert').waitFor();
    check('profile save failure is visible', true);
    await page.unroute('**/api/account');
    await page.locator('#a-cur').fill('incorrect-password');
    await page.locator('#a-new').fill('Different-example-password-456');
    await card('a-pw').getByRole('button', { name: 'Change password', exact: true }).click();
    await card('a-pw').getByRole('alert').waitFor();
    check('incorrect current password reports error', true);
    await page.locator('#a-cur').fill('Demo-password-1');
    await card('a-pw').getByRole('button', { name: 'Change password', exact: true }).click();
    await card('a-pw').getByRole('status').waitFor();
    check('password change succeeds and clears secrets', await page.locator('#a-cur').inputValue() === '' && await page.locator('#a-new').inputValue() === '');
    check('sessions card lists current device', await card('a-sessions').locator('.session-row').count() > 0);
    check('data export works', (await api.call('/api/export')).status === 200);

    // Real WebAuthn ceremonies with a browser-managed authenticator.
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    await page.locator('#a-pk-name').fill('Review key');
    await card('a-pk').getByRole('button', { name: 'Add a passkey', exact: true }).click();
    await card('a-pk').locator('.session-row').waitFor();
    check('virtual passkey enrollment succeeds', true);
    const fail = async pattern => page.route(pattern, r => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"other"}' }));
    await fail('**/api/account/passkeys/*');
    await card('a-pk').locator('.session-row button').click();
    await card('a-pk').getByRole('alert').waitFor();
    check('passkey removal failure visible', true);
    await page.unroute('**/api/account/passkeys/*');
    await card('a-pk').locator('.session-row button').click();
    await card('a-pk').locator('.session-row').waitFor({ state: 'detached' });
    check('passkey removal succeeds', true);
    await card('a-2fa').getByRole('button', { name: 'Turn on two-step sign-in', exact: true }).click();
    const secret = (await card('a-2fa').locator('.secret').innerText()).replaceAll(' ', '');
    const totp = () => { const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000))); const h = createHmac('sha1', base32Decode(secret)).update(msg).digest(), o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0'); };
    await page.locator('#a-code').fill(String((Number(totp()) + 123) % 1000000).padStart(6, '0'));
    await card('a-2fa').getByRole('button', { name: 'Confirm', exact: true }).click();
    await card('a-2fa').getByRole('alert').waitFor();
    check('wrong TOTP code reports failure', true);
    await page.locator('#a-code').fill(totp());
    await card('a-2fa').getByRole('button', { name: 'Confirm', exact: true }).click();
    await card('a-2fa').locator('.codes').waitFor();
    check('TOTP enable returns recovery codes', await card('a-2fa').locator('.codes span').count() > 0);
    const download = page.waitForEvent('download');
    await card('a-2fa').getByRole('button', { name: 'Download', exact: true }).click();
    check('recovery codes download', (await download).suggestedFilename().endsWith('.txt'));
    await card('a-2fa').getByRole('button', { name: 'Done', exact: true }).click();
    await card('a-2fa').getByRole('button', { name: 'New recovery codes', exact: true }).click();
    await page.locator('#a-2pw').fill('Different-example-password-456');
    await card('a-2fa').getByRole('button', { name: 'New recovery codes', exact: true }).click();
    await card('a-2fa').locator('.codes').waitFor();
    check('recovery codes regenerate', true);
    await card('a-2fa').getByRole('button', { name: 'Done', exact: true }).click();
    await card('a-2fa').getByRole('button', { name: 'Turn off', exact: true }).click();
    await page.locator('#a-2pw').fill('Different-example-password-456');
    await card('a-2fa').getByRole('button', { name: 'Turn off', exact: true }).click();
    await card('a-2fa').getByRole('button', { name: 'Turn on two-step sign-in', exact: true }).waitFor();
    check('TOTP disables', true);
    const pub = card('publication-title');
    await pub.locator('.row-actions button').first().click();
    await pub.locator('input[readonly]').waitFor();
    const firstUrl = await pub.locator('input[readonly]').inputValue();
    check('calendar publication serves ICS', (await fetch(firstUrl)).status === 200);
    await pub.getByRole('button', { name: 'Renew address', exact: true }).click();
    await page.waitForFunction(old => document.querySelector('[aria-labelledby="publication-title"] input[readonly]')?.value !== old, firstUrl);
    await pub.locator('input[readonly]').waitFor();
    check('calendar rotation revokes old URL', (await fetch(firstUrl)).status === 404);
    const rotated = await pub.locator('input[readonly]').inputValue();
    await pub.getByRole('button', { name: 'Disable subscription', exact: true }).click();
    await pub.locator('input[readonly]').waitFor({ state: 'detached' });
    check('calendar revoke denies URL', (await fetch(rotated)).status === 404);

    await page.locator('#a-dav-name').fill('Review DAV');
    await card('a-dav').getByRole('button', { name: 'Make an app password', exact: true }).click();
    await card('a-dav').locator('.dav-pw code').waitFor();
    const appPassword = await card('a-dav').locator('.dav-pw code').innerText();
    const dav = () => fetch(srv.url + '/dav/', { method: 'PROPFIND', headers: { authorization: 'Basic ' + Buffer.from('robin@hale.test:' + appPassword).toString('base64') } });
    check('app password authenticates CalDAV PROPFIND', (await dav()).status === 207);
    await card('a-dav').locator('.session-row button').click();
    await card('a-dav').locator('.session-row').waitFor({ state: 'detached' });
    check('app password revoked', (await dav()).status === 401);
    await page.locator('#a-nc-url').fill('https://unreachable.invalid');
    await page.locator('#a-nc-user').fill('review');
    await page.locator('#a-nc-pw').fill('throwaway-password');
    await card('a-nc').locator('button[type=submit]').click();
    await card('a-nc').getByRole('alert').waitFor();
    check('Nextcloud unreachable URL reports failure', true);


    const other = client(srv.url);
    const loginOther = async () => { check('second session login', (await other.call('/api/auth/login', { email: 'robin@hale.test', password: 'Different-example-password-456' })).status === 200); await page.reload(); await card('a-sessions').locator('.session-row').nth(1).waitFor(); };
    await loginOther();
    await fail('**/api/account/sessions/*');
    await card('a-sessions').getByRole('button', { name: 'Sign out', exact: true }).click();
    await card('a-sessions').getByRole('alert').waitFor();
    check('single session failure visible', true);
    await page.unroute('**/api/account/sessions/*');
    await card('a-sessions').getByRole('button', { name: 'Sign out', exact: true }).click();
    await card('a-sessions').locator('.session-row').nth(1).waitFor({ state: 'detached' });
    check('single session revokes access', (await other.call('/api/account')).status === 401);
    await loginOther();
    await card('a-sessions').getByRole('button', { name: 'Sign out all other devices', exact: true }).click();
    await card('a-sessions').locator('.session-row').nth(1).waitFor({ state: 'detached' });
    check('other sessions revoke access', (await other.call('/api/account')).status === 401);
    await page.goto(srv.url + '/settings/server');
    await page.locator('#s-mode').waitFor();

    await api.call('/api/admin/state', { mode: 'invite' }, 'PUT');
    const guest = client(srv.url);
    const requestForm = (await guest.call('/api/auth/state')).body.form;
    await page.waitForTimeout(3100);
    for (const email of ['approve@example.test', 'reject@example.test']) check('request submitted ' + email, (await guest.call('/api/auth/request-invite', { email, note: 'Browser review', form: requestForm, website: '' })).status === 200);
    await page.reload();
    await page.waitForLoadState('networkidle');
    await fail('**/api/admin/requests/*/invite');
    await card('s-requests').locator('.session-row').filter({ hasText: 'approve@example.test' }).locator('button').first().click();
    await card('s-requests').getByRole('alert').waitFor();
    check('request approval failure visible', true);
    await page.unroute('**/api/admin/requests/*/invite');
    await card('s-requests').locator('.session-row').filter({ hasText: 'approve@example.test' }).locator('button').first().click();
    await card('s-requests').locator('.invite-link input').waitFor();
    check('request approved with invitation', true);
    await card('s-requests').locator('.session-row').filter({ hasText: 'reject@example.test' }).locator('button').last().click();
    await card('s-requests').locator('.session-row').waitFor({ state: 'detached' });
    check('request rejected', true);
    // Remove the request invitation before the independent invitation test.
    await card('s-invites').getByRole('button', { name: 'Revoke', exact: true }).click();
    await card('s-invites').locator('.session-row').waitFor({ state: 'detached' });
    for (let i = 0; i < 4; i++) {
      await card('s-server').locator('.segmented button').nth(i).click();
      await page.waitForFunction(index => document.querySelectorAll('#s-mode + .segmented button')[index]?.getAttribute('aria-pressed') === 'true', i);
      await page.reload();
      check('registration mode persists ' + i, await card('s-server').locator('.segmented button').nth(i).getAttribute('aria-pressed') === 'true');
    }
    for (const [id, field, value] of [['s-note', '#s-note-text', 'Review signup note']]) {
      await page.locator(field).fill(value);
      await card(id).locator('button[type=submit]').click();
      await page.waitForTimeout(250);
      await page.reload();
      check(id + ' persists', await page.locator(field).inputValue() === value);
      await page.route('**/api/admin/state', route => route.request().method() === 'PUT' ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"other"}' }) : route.continue());
      await page.locator(field).fill('Rejected');
      await card(id).locator('button[type=submit]').click();
      await card(id).getByRole('alert').waitFor();
      check(id + ' failure visible', true);
      await page.unroute('**/api/admin/state');
    }

    await card('s-server').locator('.segmented button').nth(0).click();
    await page.locator('#s-domains').waitFor();
    await page.locator('#s-domains').fill('example.test');
    await card('s-server').locator('.domains-form button').click();
    await page.reload();
    check('allowed domains persist', await page.locator('#s-domains').inputValue() === 'example.test');
    await fail('**/api/admin/state');
    await card('s-server').locator('.domains-form button').click();
    await card('s-server').getByRole('alert').waitFor();
    check('domain save failure visible', true);
    await page.unroute('**/api/admin/state');
    await page.locator('#announcement-text').fill('Browser review announcement');
    await card('s-announcement').locator('button').click();
    await card('s-announcement').getByRole('status').waitFor();
    await page.reload();
    check('announcement persists', await page.locator('#announcement-text').inputValue() === 'Browser review announcement');
    await fail('**/api/admin/announcement');
    await card('s-announcement').locator('button').click();
    await card('s-announcement').getByText('Could not save announcement.', { exact: true }).waitFor();
    check('announcement failure visible', true);
    await page.unroute('**/api/admin/announcement');
    await page.locator('#iv-note').fill('Browser invitation');
    await card('s-invites').locator('button[type=submit]').click();
    await card('s-invites').locator('.invite-link input').waitFor();
    check('invitation created', (await card('s-invites').locator('.invite-link input').inputValue()).includes('/register?invite='));
    await fail('**/api/admin/invites/*');
    await card('s-invites').getByRole('button', { name: 'Revoke', exact: true }).click();
    await card('s-invites').getByRole('alert').waitFor();
    check('invitation revoke failure visible', true);
    await page.unroute('**/api/admin/invites/*');
    await card('s-invites').getByRole('button', { name: 'Revoke', exact: true }).click();
    await card('s-invites').locator('.session-row').waitFor({ state: 'detached' });
    check('invitation revoked', true);
    for (const [name, message] of [['Send test e-mail', 'SMTP is not configured.'], ['Send test notification', 'VAPID is not configured.']]) {
      const button = page.getByRole('button', { name, exact: true });
      if (await button.isDisabled()) check(name + ' disabled without server configuration', true);
      else { await button.click(); await page.getByText(/^No notification subscriptions on this account;/).waitFor(); check(name + ' reports missing subscription', true); }
    }

    await card('s-pw').getByRole('button', { name: 'Strong', exact: true }).click();
    await page.locator('#s-pw-cur').fill('Different-example-password-456');
    await fail('**/api/admin/password-policy');
    await card('s-pw').getByRole('button', { name: 'Turn on strong rules', exact: true }).click();
    await card('s-pw').getByRole('alert').waitFor();
    check('strong policy failure visible', true);
    await page.unroute('**/api/admin/password-policy');
    await card('s-pw').getByRole('button', { name: 'Turn on strong rules', exact: true }).click();
    await card('s-pw').getByRole('status').waitFor();
    check('strong policy enabled', true);
    await fail('**/api/admin/password-policy');
    await card('s-pw').getByRole('button', { name: 'Standard', exact: true }).click();
    await card('s-pw').getByRole('alert').waitFor();
    check('standard policy failure visible', true);
    await page.unroute('**/api/admin/password-policy');
    await card('s-pw').getByRole('button', { name: 'Standard', exact: true }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('[aria-labelledby="s-pw"] button')].some(b => b.textContent === 'Standard' && b.getAttribute('aria-pressed') === 'true'));
    check('standard policy restored', true);
    await page.getByRole('button', { name: 'Back up now', exact: true }).click();
    await page.locator('.status-backup-file').first().waitFor();
    const file = page.locator('.status-backup-file').first();
    const backupDownload = page.waitForEvent('download');
    await file.getByRole('link').click();
    const backup = await backupDownload;
    check('backup download succeeds', !(await backup.failure()));
    await page.locator('input[type=file]').setInputFiles(await backup.path());
    await page.getByRole('button', { name: 'Back up now', exact: true }).waitFor({ state: 'visible' });

    await page.waitForFunction(() => [...document.querySelectorAll('.status-backup-file')].some(e => e.textContent.includes('brought from a file')));
    check('backup uploaded', true);
    await page.locator('input[type=file]').setInputFiles({ name: 'damaged.db', mimeType: 'application/octet-stream', buffer: Buffer.from('invalid backup') });
    await page.locator('[aria-labelledby="status-backup"]').getByRole('alert').waitFor();
    check('damaged backup upload reports error', true);

    await page.goto(srv.url + '/settings/status');
    await page.locator('#status-health').waitFor();
    await page.locator('.status-heading button').click();
    await page.locator('.status-heading button').waitFor({ state: 'visible' });
    check('status refresh keeps health card', await page.locator('#status-health').count() === 1);
    for (const group of await page.locator('.status-card .segmented button').all()) {
      await group.click();
      check('audit filter selects', await group.getAttribute('aria-pressed') === 'true');
    }

    await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.getByRole('button', { name: 'Copy recovery command', exact: true }).click();
    check('recovery command copied', (await page.evaluate(() => navigator.clipboard.readText())).includes('restore-new'));
    // A regular account made through registration is managed and deleted through UI confirmations.
    await api.call('/api/admin/state', { domains: '', mode: 'open' }, 'PUT');
    const target = await demoAccount(client(srv.url), { email: 'target@example.test', lang: 'en' });
    await page.goto(srv.url + '/settings/server');
    const targetRow = () => card('s-users').locator('.user-row').filter({ hasText: 'target@example.test' });
    for (const action of ['Suspend', 'Reactivate', 'Sign out sessions', 'Require a new password', 'Make administrator', 'Remove administrator', 'Delete account']) {
      await targetRow().getByRole('button', { name: 'Account actions', exact: true }).click();
      await targetRow().getByRole('button', { name: action, exact: true }).click();
      const form = targetRow().locator('form');
      if (await form.locator('input[type=password]').count()) await form.locator('input[type=password]').fill('Different-example-password-456');
      if (action === 'Delete account') await form.locator('input[type=email]').fill('target@example.test');
      await form.getByRole('button', { name: 'Confirm', exact: true }).click();
      await form.waitFor({ state: 'detached' });
      check('admin confirmation ' + action, true);
    }
    check('admin deleted account loses access', (await target.call('/api/account')).status === 401);
    const disposable = await demoAccount(client(srv.url), { email: 'delete@example.test', lang: 'en' });
    const ownCtx = await browser.newContext();
    await ownCtx.addCookies([{ name: 'sc_session', value: disposable.cookie.split('=')[1], url: srv.url }]);
    const own = await ownCtx.newPage();
    await own.goto(srv.url + '/settings/account');
    await own.locator('#a-del-pw').fill('Demo-password-1');
    await own.locator('[aria-labelledby="a-del"] button[type=submit]').click();
    await own.waitForURL('**/login');
    check('account deletes with password confirmation', (await disposable.call('/api/account')).status === 401);
    await ownCtx.close();
    await page.goto(srv.url + '/settings/account');
    await fail('**/api/auth/logout');
    await card('a-account').getByRole('button', { name: 'Sign out here', exact: true }).click();
    await card('a-account').getByRole('alert').waitFor();
    check('sign out failure visible', true);
    await page.unroute('**/api/auth/logout');
    await card('a-account').getByRole('button', { name: 'Sign out here', exact: true }).click();
    await page.waitForURL('**/login');
    check('sign out here redirects to login', true);
    // Restore only this suite's throwaway DB, then restart on that same directory.
    await api.call('/api/auth/login', { email: 'robin@hale.test', password: 'Different-example-password-456' });
    await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: srv.url }]);
    await page.goto(srv.url + '/settings/server');
    const restoreFile = page.locator('.status-backup-file').first();
    await restoreFile.getByRole('button', { name: 'Restore', exact: true }).click();
    await restoreFile.locator('input[type=password]').fill('incorrect-password');
    await restoreFile.getByRole('button', { name: 'Restore this backup', exact: true }).click();
    await page.locator('[aria-labelledby="status-backup"]').getByRole('alert').waitFor();
    check('backup restore wrong password error visible', true);
    await restoreFile.locator('input[type=password]').fill('Different-example-password-456');
    await restoreFile.getByRole('button', { name: 'Restore this backup', exact: true }).click();
    await srv.exited;
    restored = await startServer({ dataDir: srv.dir });
    const restoredApi = client(restored.url);
    check('restored backup accepts original credentials', (await restoredApi.call('/api/auth/login', { email: 'robin@hale.test', password: 'Different-example-password-456' })).status === 200);
    check('backup round-trip restores profile', (await restoredApi.call('/api/account')).body.name === 'Account review');
    console.log(`Settings Account: ${passed} checks passed (coverage limitations documented in report).`);
  }
} finally { await browser.close(); if (restored) { restored.stop(); await restored.exited; } srv.stop(); await srv.exited; }
