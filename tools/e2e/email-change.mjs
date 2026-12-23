import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { startSmtpSink } from './smtp-sink.mjs';

const oldEmail = 'current-planner-address@example.test';
const newEmail = 'new@example.test';
const takenEmail = 'taken@example.test';
const password = 'Example-password-123';
const smtp = await startSmtpSink();
const servers = [];
let browser;

async function setup(env) {
  const server = await startServer({ env });
  servers.push(server);
  const owner = client(server.url);
  assert.equal((await owner.call('/api/auth/setup', { email: oldEmail, password, signupMode: 'open', lang: 'en' })).status, 200);
  await owner.put('settings', { lang: 'en', tourDone: true });
  return { server, owner };
}

async function accountPage(server, owner, { lang = 'en', theme = 'light', width = 1440 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  await context.addCookies([{ name: 'sc_session', value: owner.cookie.split('=')[1], url: server.url }]);
  await context.addInitScript(({ lang, theme }) => {
    localStorage.setItem('sc-lang', lang);
    localStorage.setItem('sc-theme', theme);
  }, { lang, theme });
  const page = await context.newPage();
  await page.goto(server.url + '/settings/account');
  const row = page.locator('section[aria-labelledby="a-email"]');
  await row.waitFor();
  return { page, row, context };
}

// the answer to a request does not wait for its mail
async function delivery(index, to) {
  for (let i = 0; i < 100 && smtp.messages.length <= index; i++) await setTimeout(50);
  assert.equal(smtp.messages.length, index + 1);
  assert.equal(smtp.messages[index].to, 'RCPT TO:<' + to + '>');
  return smtp.messages[index].text.replace(/=\n/g, '').replace(/=3D/g, '=');
}

try {
  browser = await launch();
  const { server, owner } = await setup(url => ({ SMTP_URL: smtp.url, APP_URL: url }));
  const signup = client(server.url);
  const { form } = (await signup.call('/api/auth/state')).body;
  await setTimeout(3100);
  assert.equal((await signup.call('/api/auth/register', { email: takenEmail, password, form, lang: 'en' })).status, 200);
  assert.ok((await delivery(0, takenEmail)).includes(`${server.url}/verify?token=`));

  assert.equal((await owner.call('/api/auth/forgot', { email: oldEmail })).status, 200);
  const resetToken = (await delivery(1, oldEmail)).match(/\/reset\?token=([\w-]+)/)[1];
  const { page, row, context } = await accountPage(server, owner);
  await row.locator('.set-toggle').click();
  const submit = async (email, current) => {
    await row.locator('#a-email-new').fill(email);
    await row.locator('#a-email-password').fill(current);
    await row.getByRole('button', { name: 'Send verification link' }).click();
  };
  for (const [address, current, message] of [
    [newEmail, 'incorrect', 'Your current password is incorrect.'],
    [takenEmail, password, 'An account with this e-mail already exists.'],
    [oldEmail.toUpperCase(), password, 'Enter a different e-mail address.'],
    ['no-dot@example', password, 'That does not look like an e-mail address.'],
  ]) {
    await submit(address, current);
    await row.getByRole('alert').getByText(message, { exact: true }).waitFor();
  }
  assert.equal(smtp.messages.length, 2);
  console.log('PASS account form displays wrong password, duplicate, same address and invalid address errors');

  await submit(newEmail, password);
  await row.getByRole('status').getByText(/Check your new address/).waitFor();
  assert.equal(await row.locator('.set-summary').innerText(), oldEmail);
  const path = (await delivery(2, newEmail)).match(/\/api\/auth\/email-change\?token=[\w-]+/)[0];
  const link = server.url + path;
  const signIn = email => client(server.url).call('/api/auth/login', { email, password });
  assert.equal((await signIn(oldEmail)).status, 200);
  assert.equal((await signIn(newEmail)).status, 401);
  assert.equal((await fetch(link, { method: 'HEAD' })).status, 410);
  assert.equal((await signIn(oldEmail)).status, 200);
  console.log('PASS only the old address signs in before verification');

  // a prefetching mail scanner only GETs the link: that must not change anything
  assert.equal((await fetch(link)).status, 200);
  assert.equal((await signIn(oldEmail)).status, 200);
  assert.equal((await signIn(newEmail)).status, 401);
  console.log('PASS opening the link alone does not change the address');
  await page.goto(link);
  await page.getByRole('button', { name: /Confirm|Onayla/ }).click();
  await page.waitForURL('**/settings/account');
  assert.equal(await row.locator('.set-summary').innerText(), newEmail);
  assert.equal((await signIn(newEmail)).status, 200);
  assert.equal((await signIn(oldEmail)).status, 401);
  assert.match((await delivery(3, oldEmail)), /Subject: Your Shutdown Complete e-mail was changed/);
  assert.equal((await fetch(link)).status, 410);
  assert.equal((await fetch(server.url + '/api/auth/email-change', { method: 'POST', body: new URLSearchParams({ token: path.split('token=')[1] }) })).status, 410);
  assert.equal((await owner.call('/api/auth/reset', { token: resetToken, password })).status, 410);
  const { body: log } = await owner.call('/api/admin/security-log');
  assert.ok(log.items.some(item => item.kind === 'account.email-change'));
  await context.close();
  console.log('PASS verification updates sign-in, notifies the old address, logs the change and invalidates both links');

  const withoutMail = await setup();
  const disabled = await accountPage(withoutMail.server, withoutMail.owner);
  assert.ok(await disabled.row.locator('.set-toggle').isDisabled());
  await disabled.row.getByText('Your server needs e-mail delivery to change this address.').waitFor();
  assert.deepEqual(await withoutMail.owner.call('/api/account/email', { email: newEmail, current: password }), {
    status: 409, body: { error: 'smtp-disabled' },
  });
  await disabled.context.close();
  console.log('PASS missing SMTP disables the form and explains why');

  if (process.argv.includes('--screenshots')) {
    const dir = join(tmpdir(), 'email-change');
    mkdirSync(dir, { recursive: true });
    await owner.put('settings', { lang: 'tr', tourDone: true });
    for (const [theme, width] of [['light', 1440], ['dark', 390]]) {
      const shot = await accountPage(server, owner, { lang: 'tr', theme, width });
      await shot.row.locator('.set-toggle').click();
      await shot.row.getByText('Yeni e-posta adresi').waitFor();
      assert.ok(await shot.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      assert.ok(await shot.row.evaluate(row => row.scrollWidth <= row.clientWidth));
      await shot.row.screenshot({ path: join(dir, `account-tr-${theme}-${width}.png`) });
      await shot.context.close();
      console.log(`PASS Turkish ${theme} account row fits at ${width}px`);
    }
  }
} finally {
  await browser?.close();
  for (const server of servers) server.stop();
  await smtp.stop();
}
