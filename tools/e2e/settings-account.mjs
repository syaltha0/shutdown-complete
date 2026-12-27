import { tmpdir } from 'node:os';
import { saveSettings } from '../lib/settings.mjs';
import { createHmac } from 'node:crypto';
import { base32Decode } from '../../server/src/auth.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const srv = await startServer();
const api = await demoAccount(client(srv.url), { lang: 'en' });
const statusFixture = await api.call('/api/admin/server-status');
assert.equal(statusFixture.status, 200);
const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: srv.url });
await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: srv.url }]);
const page = await ctx.newPage();
// This suite reloads the Server tab repeatedly to verify writes. The dedicated server-status suite
// exercises the live status endpoint; reuse one real snapshot here to avoid its refresh rate limit.
await page.route('**/api/admin/server-status', route => route.fulfill({ json: statusFixture.body }));
const stage = process.argv.includes('--before') ? 'before' : 'after';
const dir = join(tmpdir(), 'settings-review/account');
mkdirSync(dir, { recursive: true });
let passed = 0;
const check = (name, ok) => { assert.ok(ok, name); passed++; console.log('PASS ' + name); };
const card = id => page.locator(`section.set-row[aria-labelledby="${id}"]`);
const copy = async (section, expected, label = 'Copy') => {
  await section.getByRole('button', { name: label, exact: true }).click();
  await section.getByRole('button', { name: label === 'Copy' ? 'Copied' : label, exact: true }).filter({ hasText: /^Copied$/ }).waitFor();
  const pasted = await page.evaluate(() => navigator.clipboard.readText());
  return pasted.replaceAll('\r\n', '\n') === expected;
};
// Complex rows open their editor with the row's own toggle; reopen after a reload.
const open = async id => { const t = card(id).locator(':scope > .set-control > .set-toggle'); if (await t.getAttribute('aria-expanded') === 'false') await t.click(); };
try {
  for (const tab of ['account', 'server', 'status']) {
    for (const width of [1440, 390]) for (const theme of ['light', 'dark']) {
      await page.setViewportSize({ width, height: 900 });
      await saveSettings(page);await page.goto(srv.url + '/settings/' + tab);
      await page.evaluate(t => localStorage.setItem('sc-theme', t), theme);
      await saveSettings(page);await page.reload();
      await page.locator(tab === 'account' ? '#a-account' : '#status-health').waitFor();
      await page.screenshot({ path: join(dir, `${stage}-${tab}-${width}-${theme}.png`), fullPage: true });
      if (stage === 'after') check(`${tab} fits ${width} ${theme}`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
  }
  if (stage === 'after') {
    await saveSettings(page);await page.goto(srv.url + '/settings/account');
    await open('a-account');
    await page.locator('#a-name').fill('Account review');
    await page.locator('#a-name').blur();
    await saveSettings(page);
    await saveSettings(page);await page.reload();
    await open('a-account');
    check('profile persists', await page.locator('#a-name').inputValue() === 'Account review');
    await page.route('**/api/account', route => route.request().method() === 'PATCH' ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"other"}' }) : route.continue());
    await page.locator('#a-name').fill('Rejected name');
    await page.locator('#a-name').blur();
    await page.locator('.settings-draft-bar button').last().click();
    await page.locator('.settings-draft-bar').getByText('Not saved', {exact:true}).waitFor();
    check('profile save failure is visible', true);
    await page.unroute('**/api/account');
    await page.locator('.settings-draft-bar button').first().click();
    await open('a-pw');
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
    const downloading = page.waitForEvent('download');
    await open('a-del');
    await card('a-del').getByRole('link', { name: 'Download your data first' }).click();
    const downloaded = await downloading;
    const exported = JSON.parse(readFileSync(await downloaded.path(), 'utf8'));
    check('account shortcut downloads valid export', exported.app === 'shutdown-complete' && Array.isArray(exported.docs));

    // Real WebAuthn ceremonies with a browser-managed authenticator.
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    // Headless Chromium has no native passkey dialog to dismiss. Reject once at the browser API boundary.
    await page.evaluate(() => {
      navigator.credentials.create = async () => {
        delete navigator.credentials.create;
        throw new DOMException('Dismissed', 'NotAllowedError');
      };
    });
    await card('a-pk').getByRole('button', { name: 'Add a passkey', exact: true }).click();
    await card('a-pk').getByRole('alert').getByText('The passkey dialog was closed.', { exact: true }).waitFor();
    check('passkey cancellation explains what happened', (await api.call('/api/account/passkeys')).body.length === 0);
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    await card('a-pk').getByRole('button', { name: 'Add a passkey', exact: true }).click();
    await card('a-pk').locator('.session-row').waitFor();
    check('virtual passkey enrollment succeeds', true);
    const keyId = (await api.call('/api/account/passkeys')).body[0].id;
    const stranger = client(srv.url);
    const form = (await stranger.call('/api/auth/state')).body.form;
    await page.waitForTimeout(3100);
    check('second account registered', (await stranger.call('/api/auth/register', { name: 'Other', email: 'rename-other@example.test', password: 'Other-password-123', form, website: '' })).status === 200);
    check('cannot rename another account passkey', [403, 404].includes((await stranger.call('/api/account/passkeys/' + keyId, { name: 'Stolen' }, 'PATCH')).status));
    check('empty passkey name rejected', (await api.call('/api/account/passkeys/' + keyId, { name: ' ' }, 'PATCH')).status === 400);
    check('long passkey name rejected', (await api.call('/api/account/passkeys/' + keyId, { name: 'x'.repeat(61) }, 'PATCH')).status === 400);
    await card('a-pk').getByRole('button', { name: 'Rename', exact: true }).click();
    await card('a-pk').getByRole('textbox', { name: 'Passkey name', exact: true }).fill('Renamed key');
    await card('a-pk').getByRole('textbox', { name: 'Passkey name', exact: true }).press('Enter');
    await card('a-pk').getByText('Renamed key', { exact: true }).waitFor();
    await saveSettings(page);await page.reload();
    await card('a-pk').getByText('Renamed key', { exact: true }).waitFor();
    check('renamed passkey persists', true);
    const fail = async pattern => page.route(pattern, r => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"other"}' }));
    await fail('**/api/account/passkeys/*');
    await card('a-pk').locator('.session-row button.icon').click();
    await card('a-pk').getByRole('alert').waitFor();
    check('passkey removal failure visible', true);
    await page.unroute('**/api/account/passkeys/*');
    await card('a-pk').locator('.session-row button.icon').click();
    await card('a-pk').locator('.session-row').waitFor({ state: 'detached' });
    await page.reload();
    await card('a-pk').getByText('None yet', { exact: true }).waitFor();
    check('last passkey stays removed and enrollment is still available', await card('a-pk').getByRole('button', { name: 'Add a passkey', exact: true }).isEnabled());
    await card('a-2fa').getByRole('button', { name: 'Turn on two-step sign-in', exact: true }).click();
    const secret = (await card('a-2fa').locator('.secret').innerText()).replaceAll(' ', '');
    const totp = () => { const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000))); const h = createHmac('sha1', base32Decode(secret)).update(msg).digest(), o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0'); };
    await page.locator('#a-code').fill(String((Number(totp()) + 123) % 1000000).padStart(6, '0'));
    await card('a-2fa').getByRole('button', { name: 'Confirm', exact: true }).click();
    await card('a-2fa').getByRole('alert').waitFor();
    await card('a-2fa').getByRole('alert').getByText('That code is not right, or it was already used.', { exact: true }).waitFor();
    check('wrong TOTP code reports failure and allows retry', await page.locator('#a-code').isEditable());
    await page.locator('#a-code').fill(totp());
    await card('a-2fa').getByRole('button', { name: 'Confirm', exact: true }).click();
    await card('a-2fa').locator('.codes').waitFor();
    check('TOTP enable returns recovery codes', await card('a-2fa').locator('.codes span').count() > 0);
    const recoveryCodes = await card('a-2fa').locator('.codes span').allTextContents();
    check('recovery codes copy to clipboard', await copy(card('a-2fa'), recoveryCodes.join('\n')));
    const download = page.waitForEvent('download');
    await card('a-2fa').getByRole('button', { name: 'Download', exact: true }).click();
    check('recovery codes download', (await download).suggestedFilename().endsWith('.txt'));
    await card('a-2fa').getByRole('button', { name: 'Done', exact: true }).click();
    await card('a-2fa').getByRole('button', { name: 'Manage', exact: true }).click();
    await card('a-2fa').getByRole('button', { name: 'New recovery codes', exact: true }).click();
    await page.locator('#a-2pw').fill('Different-example-password-456');
    await card('a-2fa').getByRole('button', { name: 'New recovery codes', exact: true }).click();
    await card('a-2fa').locator('.codes').waitFor();
    check('recovery codes regenerate', true);
    await card('a-2fa').getByRole('button', { name: 'Done', exact: true }).click();
    await card('a-2fa').getByRole('button', { name: 'Manage', exact: true }).click();
    await card('a-2fa').getByRole('button', { name: 'Turn off', exact: true }).click();
    await page.locator('#a-2pw').fill('incorrect-password');
    await card('a-2fa').getByRole('button', { name: 'Turn off', exact: true }).click();
    await card('a-2fa').getByRole('alert').getByText('Your current password is incorrect.', { exact: true }).waitFor();
    assert.equal((await api.call('/api/account')).body.totp, true);
    await page.locator('#a-2pw').fill('Different-example-password-456');
    await card('a-2fa').getByRole('button', { name: 'Turn off', exact: true }).click();
    await card('a-2fa').getByRole('button', { name: 'Turn on two-step sign-in', exact: true }).waitFor();
    await page.reload();
    await card('a-2fa').getByRole('button', { name: 'Turn on two-step sign-in', exact: true }).waitFor();
    check('TOTP stays disabled after reload', (await api.call('/api/account')).body.totp === false);
    const pub = card('publication-title');
    await open('publication-title');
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
    // the field leaves as soon as the change is local; the server write follows, so poll briefly
    let revoked = false;
    for (let i = 0; i < 20 && !revoked; i++) { revoked = (await fetch(rotated)).status === 404; if (!revoked) await new Promise(r => setTimeout(r, 250)); }
    check('calendar revoke denies URL', revoked);

    await open('a-dav');
    const taskApps = card('a-dav');
    check('CalDAV address copies to clipboard', await copy(taskApps, await taskApps.locator('.set-address code').innerText(), 'Copy the server address'));
    await page.locator('#a-dav-name').fill('Review DAV');
    await card('a-dav').getByRole('button', { name: 'Make an app password', exact: true }).click();
    await card('a-dav').locator('.dav-pw code').waitFor();
    const appPassword = await card('a-dav').locator('.dav-pw code').innerText();
    check('CalDAV app password copies to clipboard', await copy(taskApps, appPassword, 'Copy the app password'));
    const dav = (password = appPassword) => fetch(srv.url + '/dav/', { method: 'PROPFIND', headers: { authorization: 'Basic ' + Buffer.from('robin@hale.test:' + password).toString('base64') } });
    check('app password authenticates CalDAV PROPFIND', (await dav()).status === 207);
    await page.reload();
    const appPasswordRow = taskApps.locator('.session-row').filter({ hasText: 'Review DAV' });
    await appPasswordRow.waitFor();
    check('app password persists after reload', await taskApps.locator('.dav-pw').count() === 0);
    const revokePassword = appPasswordRow.getByRole('button', { name: /revoke/i });
    await fail('**/api/account/app-passwords/*');
    await revokePassword.click();
    await taskApps.getByRole('alert').waitFor({ timeout: 5000 });
    check('individual app password revoke failure visible with editor closed', (await dav()).status === 207);
    await page.unroute('**/api/account/app-passwords/*');
    await revokePassword.click();
    await appPasswordRow.waitFor({ state: 'detached' });
    check('individual app password revoke blocks CalDAV', (await dav()).status === 401);

    await open('a-dav');
    await page.locator('#a-dav-name').fill('Second DAV device');
    await taskApps.getByRole('button', { name: 'Make an app password', exact: true }).click();
    const secondPassword = await taskApps.locator('.dav-pw code').innerText();
    check('second app password can authenticate', (await dav(secondPassword)).status === 207);
    await card('a-dav').getByRole('button', { name: 'Revoke all app passwords', exact: true }).click();
    const revokeConfirm = page.locator('.confirm-dialog');
    await revokeConfirm.waitFor();
    check('revoke confirmation lists device', (await revokeConfirm.locator('.overlay-body').innerText()).includes('Second DAV device'));
    await revokeConfirm.getByRole('button', { name: 'Revoke all app passwords', exact: true }).click();
    await card('a-dav').locator('.session-row').waitFor({ state: 'detached' });
    check('bulk app password revoke blocks CalDAV', (await dav(secondPassword)).status === 401);
    await open('a-nc');
    await page.locator('#a-nc-url').fill('https://unreachable.invalid');
    await page.locator('#a-nc-user').fill('review');
    await page.locator('#a-nc-pw').fill('throwaway-password');
    await card('a-nc').locator('button[type=submit]').click();
    await card('a-nc').getByRole('alert').waitFor();
    check('Nextcloud unreachable URL reports failure', true);


    const other = client(srv.url);
    const loginOther = async () => { check('second session login', (await other.call('/api/auth/login', { email: 'robin@hale.test', password: 'Different-example-password-456' })).status === 200); await saveSettings(page);await page.reload(); await card('a-sessions').locator('.session-row').nth(1).waitFor(); };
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
    await saveSettings(page);await page.goto(srv.url + '/settings/server');
    await page.locator('#s-mode').waitFor();

    await api.call('/api/admin/state', { mode: 'invite' }, 'PUT');
    const guest = client(srv.url);
    const requestForm = (await guest.call('/api/auth/state')).body.form;
    await page.waitForTimeout(3100);
    for (const email of ['approve@example.test', 'reject@example.test']) check('request submitted ' + email, (await guest.call('/api/auth/request-invite', { email, note: 'Browser review', form: requestForm, website: '' })).status === 200);
    await saveSettings(page);await page.reload();
    await page.waitForLoadState('networkidle');
    await fail('**/api/admin/requests/*/invite');
    await card('s-requests').locator('.session-row').filter({ hasText: 'approve@example.test' }).locator('button').first().click();
    await card('s-requests').getByRole('alert').waitFor();
    check('request approval failure visible', true);
    await page.unroute('**/api/admin/requests/*/invite');
    await card('s-requests').locator('.session-row').filter({ hasText: 'approve@example.test' }).locator('button').first().click();
    await card('s-requests').locator('.invite-link input').waitFor();
    check('request approved with invitation', true);
    check('approved request invitation copies to clipboard', await copy(card('s-requests'), await card('s-requests').locator('.invite-link input').inputValue()));
    await card('s-requests').locator('.session-row').filter({ hasText: 'reject@example.test' }).locator('button').last().click();
    await card('s-requests').locator('.session-row').waitFor({ state: 'detached' });
    await page.reload();
    const reloadedInvites = card('s-invites').locator('.session-row');
    await reloadedInvites.first().waitFor();
    const afterRequests = (await api.call('/api/admin/state')).body;
    check('request approval and rejection persist after reload',
      !afterRequests.requests.some(r => ['approve@example.test', 'reject@example.test'].includes(r.email))
      && afterRequests.invites.some(i => i.email === 'approve@example.test')
      && !afterRequests.invites.some(i => i.email === 'reject@example.test'));
    // Remove the request invitation before the independent invitation test.
    await card('s-invites').getByRole('button', { name: 'Revoke', exact: true }).click();
    await card('s-invites').locator('.session-row').waitFor({ state: 'detached' });
    const modes = ['open', 'approve', 'invite', 'closed'];
    for (let i = 0; i < 4; i++) {
      await page.locator('#s-mode').selectOption(modes[i]);
      await page.waitForFunction(mode => { const s = document.querySelector('#s-mode'); return s?.value === mode && !s.disabled; }, modes[i]);
      await saveSettings(page);await page.reload();
      await page.locator('#s-mode').waitFor();
      check('registration mode persists ' + i, await page.locator('#s-mode').inputValue() === modes[i]);
    }
    for (const [id, field, value] of [['s-note', '#s-note-text', 'Review signup note']]) {
      await open(id);
      await page.locator(field).fill(value);
      await page.locator(field).blur();
      await page.waitForTimeout(250);
      await saveSettings(page);await page.reload();
      await open(id);
      check(id + ' persists', await page.locator(field).inputValue() === value);
      await page.route('**/api/admin/state', route => route.request().method() === 'PUT' ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"other"}' }) : route.continue());
      await page.locator(field).fill('Rejected');
      await page.locator(field).blur();
      await page.locator('.settings-draft-bar button').last().click();await page.locator('.settings-draft-bar').getByText('Not saved',{exact:true}).waitFor();
      check(id + ' failure visible', true);
      await page.unroute('**/api/admin/state');await page.locator('.settings-draft-bar button').first().click();
    }

    await page.locator('#s-mode').selectOption('open');
    await card('s-domains-row').waitFor();
    await open('s-domains-row');
    await page.locator('#s-domains').fill('example.test');
    await page.locator('#s-domains').blur();
    await saveSettings(page);
    await saveSettings(page);await page.reload();
    await open('s-domains-row');
    check('allowed domains persist', await page.locator('#s-domains').inputValue() === 'example.test');
    await fail('**/api/admin/state');
    await page.locator('#s-domains').fill('rejected.test');await page.locator('#s-domains').blur();
    await page.locator('.settings-draft-bar button').last().click();await page.locator('.settings-draft-bar').getByText('Not saved',{exact:true}).waitFor();
    check('domain save failure visible', true);
    await page.unroute('**/api/admin/state');await page.locator('.settings-draft-bar button').first().click();
    await open('s-announcement');
    await page.locator('#announcement-text').fill('Browser review announcement');
    await page.locator('#announcement-text').blur();
    await saveSettings(page);
    await saveSettings(page);await page.reload();
    await open('s-announcement');
    check('announcement persists', await page.locator('#announcement-text').inputValue() === 'Browser review announcement');
    await fail('**/api/admin/announcement');
    await page.locator('#announcement-text').fill('Rejected announcement');
    await page.locator('#announcement-text').blur();
    await page.locator('.settings-draft-bar button').last().click();
    await page.locator('.settings-draft-bar').getByText('Not saved', {exact:true}).waitFor();
    check('announcement failure visible', true);
    await page.unroute('**/api/admin/announcement');
    await page.locator('.settings-draft-bar button').first().click();
    await open('s-invites');
    await page.locator('#iv-note').fill('Browser invitation');
    await card('s-invites').locator('button[type=submit]').click();
    await card('s-invites').locator('.invite-link input').waitFor();
    check('invitation created', (await card('s-invites').locator('.invite-link input').inputValue()).includes('/register?invite='));
    check('created invitation copies to clipboard', await copy(card('s-invites'), await card('s-invites').locator('.invite-link input').inputValue()));
    await fail('**/api/admin/invites/*');
    await card('s-invites').getByRole('button', { name: 'Revoke', exact: true }).click();
    await card('s-invites').getByRole('alert').waitFor();
    check('invitation revoke failure visible', true);
    await page.unroute('**/api/admin/invites/*');
    await card('s-invites').getByRole('button', { name: 'Revoke', exact: true }).click();
    await card('s-invites').locator('.session-row').waitFor({ state: 'detached' });
    check('invitation revoked', true);
    for (const [name, message] of [['Send test e-mail', 'SMTP is not configured.'], ['Send test notification', 'VAPID is not configured.']]) {
      await card('status-connections').getByRole('button', { name: 'Send a test', exact: true }).click();
      const button = page.getByRole('button', { name, exact: true });
      if (await button.isDisabled()) { check(name + ' disabled without server configuration', true); await page.keyboard.press('Escape'); }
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
    await page.reload();
    const strong = card('s-pw').getByRole('button', { name: 'Strong', exact: true });
    await strong.and(page.locator('[aria-pressed=true]')).waitFor();
    check('strong policy confirmation persists after reload', (await api.call('/api/admin/state')).body.policy === 'strong');
    await fail('**/api/admin/password-policy');
    await card('s-pw').getByRole('button', { name: 'Standard', exact: true }).click();
    await card('s-pw').getByRole('alert').waitFor();
    check('standard policy failure visible', true);
    await page.unroute('**/api/admin/password-policy');
    await card('s-pw').getByRole('button', { name: 'Standard', exact: true }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('[aria-labelledby="s-pw"] button')].some(b => b.textContent === 'Standard' && b.getAttribute('aria-pressed') === 'true'));
    await page.reload();
    await card('s-pw').getByRole('button', {name: 'Standard', exact: true}).and(page.locator('[aria-pressed=true]')).waitFor();
    check('standard policy persists after reload', (await api.call('/api/admin/state')).body.policy === 'basic');
    await card('status-backup').getByRole('button', { name: 'New backup', exact: true }).click();
    await page.getByRole('button', { name: 'Back up now', exact: true }).click();
    await page.locator('.status-backup-file').first().waitFor();
    const file = page.locator('.status-backup-file').first();
    const backupDownload = page.waitForEvent('download');
    await file.getByRole('button', { name: /^Backup of / }).click();
    await file.getByRole('link', { name: 'Download', exact: true }).click();
    const backup = await backupDownload;
    check('backup download succeeds', !(await backup.failure()));
    await card('status-backup').getByRole('button', { name: 'New backup', exact: true }).click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Bring a backup from a file', exact: true }).click();
    await (await chooser).setFiles(await backup.path());
    await card('status-backup').getByRole('button', { name: 'New backup', exact: true }).waitFor({ state: 'visible' });

    await page.waitForFunction(() => [...document.querySelectorAll('.status-backup-file')].some(e => e.textContent.includes('brought from a file')));
    check('backup uploaded', true);
    await page.locator('input[type=file]').setInputFiles({ name: 'damaged.db', mimeType: 'application/octet-stream', buffer: Buffer.from('invalid backup') });
    await page.locator('[aria-labelledby="status-backup"]').getByRole('alert').waitFor();
    check('damaged backup upload reports error', true);

    await saveSettings(page);await page.goto(srv.url + '/settings/status');
    await page.locator('#status-health').waitFor();
    const refreshStatus = page.locator('[aria-labelledby="status-health"]').getByRole('button', { name: 'Refresh', exact: true });
    await refreshStatus.click();
    await refreshStatus.waitFor({ state: 'visible' });
    check('status refresh keeps health card', await page.locator('#status-health').count() === 1);
    // Health widget: the headline counts the issues, each issue links its fix, facts read as words, not raw numbers.
    await page.waitForFunction(() => !document.querySelector('.status-refresh')?.disabled);
    const version = card('status-version').locator('.status-value-line');
    const uptime = card('status-version').locator('.about p');
    const issues = await page.locator('.status-issue').evaluateAll(els => els.map(e => [e.dataset.issue, e.querySelector('a')?.getAttribute('href') ?? '']));
    check('status headline counts issues', (await page.locator('#status-health').textContent()) === (issues.length === 1 ? '1 issue needs attention' : `${issues.length} issues need attention`));
    check('status checked time shown', (await card('status-health').locator('.about p').textContent()) === 'Checked just now');
    check('server address issue links its guide', issues.some(([k, href]) => k === 'appUrlMissing' && href.endsWith('/docs/self-hosting.md#settings')));
    check('uptime is human readable', /^Uptime: (Started just now|\d+ min|\d+ h \d+ min|\d+ d \d+ h)$/.test(await uptime.textContent()));
    check('version has a verdict', /^\d+\.\d+\.\d+(Up to date|Couldn’t check for updates|\d+\.\d+\.\d+ available)$/.test(await version.textContent()));
    check('database size includes its log', /database is [1-9].*B\./.test(await card('status-storage').locator('.about p').textContent()));
    check('disk bar is explained', /^\d+% full · .+ free of .+$/.test(await card('status-storage').locator('.status-disk span').last().textContent()));
    // The same widget with every check passing, an update out, pending sign-ups and a failing calendar feed.
    const shape = async (patch) => {
      await page.unroute('**/api/admin/server-status');
      // Shape fixtures are independent of the live endpoint's per-minute rate limit.
      await page.route('**/api/admin/server-status', route => route.fulfill({ json: patch(statusFixture.body) }));
      await saveSettings(page);await page.reload(); await page.locator('#status-health').waitFor(); await page.waitForFunction(() => !document.querySelector('.status-refresh')?.disabled);
    };
    await shape(b => ({ ...b, warnings: [], uptime: 3 * 3600 + 12 * 60, pending: 2, release: { version: 'v9.9.9', update: true }, nextcloud: { count: 2, errors: 0, last: new Date(Date.now() - 5 * 60000).toISOString() } }));
    check('all clear headline', (await page.locator('#status-health').textContent()) === 'Everything is working' && await page.locator('.status-issues').count() === 0);
    check('uptime in hours and minutes', (await uptime.textContent()) === 'Uptime: 3 h 12 min');
    const release = version.getByRole('link');
    check('newer release links its notes', (await release.textContent()) === '9.9.9 available' && (await release.getAttribute('href')).endsWith('/releases/tag/v9.9.9'));
    check('pending sign-ups link the sign-ups group', (await card('status-accounts').locator('.set-control').getByRole('link').getAttribute('href')) === '#server-signups' && (await card('status-accounts').getByRole('link').textContent()) === '2 · Review');
    check('nextcloud row states links and last sync', (await page.locator('[data-check="nextcloud"] .status-value').textContent()) === '2 connections · no errorsLast sync 5 minutes ago');
    await shape(b => ({ ...b, warnings: ['syncFailed'], calendars: { checked: 3, errors: 1 } }));
    check('failing feed issue links the calendar setting', (await page.locator('[data-issue="syncFailed"] a').getAttribute('href')) === '/settings#s-cal' && (await page.locator('[data-check="calendars"] .status-value').textContent()) === '3 subscriptions · 1 failing');
    check('failing feed is marked for attention', (await page.locator('[data-check="calendars"] .status-mark').getAttribute('data-state')) === 'warn');
    const auditFilter = page.locator('[aria-labelledby="server-security-log"]');
    for (const value of ['login.', 'admin.', 'settings.', '']) {
      const filter = auditFilter.locator(`[data-group="${value}"]`);
      await filter.click();
      check('audit filter selects', await filter.getAttribute('aria-pressed') === 'true');
    }

    check('recovery guide linked', await page.locator('section[aria-labelledby="status-backup"]').getByRole('link', { name: 'Read the guide', exact: true }).getAttribute('href') === 'https://github.com/syaltha0/shutdown-complete/blob/main/docs/self-hosting.md#backups-and-recovery');
    // A regular account made through registration is managed and deleted through UI confirmations.
    await api.call('/api/admin/state', { domains: '', mode: 'open' }, 'PUT');
    const target = await demoAccount(client(srv.url), { email: 'target@example.test', lang: 'en' });
    await saveSettings(page);await page.goto(srv.url + '/settings/server');
    const targetRow = () => card('s-users').locator('.user-row').filter({ hasText: 'target@example.test' });
    for (const action of ['Suspend', 'Reactivate', 'Sign out sessions', 'Require a new password', 'Make administrator', 'Remove administrator', 'Delete account']) {
      let session;
      if (action === 'Sign out sessions') {
        session = client(srv.url);
        assert.equal((await session.call('/api/auth/login', { email: 'target@example.test', password: 'Demo-password-1' })).status, 200);
      }
      await targetRow().getByRole('button', { name: 'Account actions', exact: true }).click();
      await targetRow().getByRole('button', { name: action, exact: true }).click();
      const form = targetRow().locator('form');
      if (await form.locator('input[type=password]').count()) await form.locator('input[type=password]').fill('Different-example-password-456');
      if (action === 'Delete account') await form.locator('input[type=email]').fill('target@example.test');
      const confirm = form.getByRole('button', { name: 'Confirm', exact: true });
      const [red, green, blue] = await confirm.evaluate(button => getComputedStyle(button).color.match(/\d+/g).map(Number));
      check('admin confirmation colour for ' + action, action === 'Delete account' ? red > green && red > blue : red === green && green === blue);
      await confirm.click();
      await form.waitFor({ state: 'detached' });
      const reloadedState = page.waitForResponse(response => response.url().endsWith('/api/admin/state') && response.ok());
      await page.reload();
      const { users } = await (await reloadedState).json();
      const user = users.find(u => u.email === 'target@example.test');
      switch (action) {
        case 'Suspend': assert.equal(user.suspended, true); break;
        case 'Reactivate': assert.equal(user.suspended, false); break;
        case 'Sign out sessions': assert.equal((await session.call('/api/account')).status, 401); break;
        case 'Require a new password': assert.equal(user.mustChange, true); break;
        case 'Make administrator': assert.equal(user.isAdmin, true); break;
        case 'Remove administrator': assert.equal(user.isAdmin, false); break;
        case 'Delete account': assert.equal(user, undefined); break;
      }
      console.log('PASS admin confirmation persists after reload: ' + action);
    }
    check('admin deleted account loses access', (await target.call('/api/account')).status === 401);
    const disposable = await demoAccount(client(srv.url), { email: 'delete@example.test', lang: 'en' });
    check('disposable account authenticated', (await disposable.call('/api/account')).status === 200);
    const ownCtx = await browser.newContext();
    await ownCtx.addCookies([{ name: 'sc_session', value: disposable.cookie.split('=')[1], url: srv.url }]);
    const own = await ownCtx.newPage();
    await own.goto(srv.url + '/settings/account');
    await own.locator('[aria-labelledby="a-del"] .set-toggle').click();
    await own.locator('#a-del-pw').fill('Demo-password-1');
    await own.locator('[aria-labelledby="a-del"] button[type=submit]').click();
    // the page may be led there twice, by the answer and by a request that finds no session: the form is what counts
    await own.locator('input[type=email]').waitFor();
    check('the deleted account is at the sign-in screen', new URL(own.url()).pathname.startsWith('/login'));
    check('account deletes with password confirmation', (await disposable.call('/api/account')).status === 401);
    await ownCtx.close();
    await saveSettings(page);await page.goto(srv.url + '/settings/account');
    await fail('**/api/auth/logout');
    await card('a-signout').getByRole('button', { name: 'Sign out here', exact: true }).click();
    await card('a-signout').getByRole('alert').waitFor();
    check('sign out failure visible', true);
    await page.unroute('**/api/auth/logout');
    await card('a-signout').getByRole('button', { name: 'Sign out here', exact: true }).click();
    await page.waitForURL('**/login');
    check('sign out here redirects to login', true);
    console.log(`Settings Account: ${passed} checks passed (coverage limitations documented in report).`);
  }
} finally { await browser.close(); srv.stop(); await srv.exited; }
