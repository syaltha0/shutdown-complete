import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const srv = await startServer();
const api = await demoAccount(client(srv.url), { lang: 'en' });
const browser = await launch();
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
    await page.goto(srv.url + '/settings/server');
    await page.locator('#s-mode').waitFor();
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
    await page.goto(srv.url + '/settings/status');
    await page.locator('#status-health').waitFor();
    await page.locator('.status-heading button').click();
    await page.locator('.status-heading button').waitFor({ state: 'visible' });
    check('status refresh keeps health card', await page.locator('#status-health').count() === 1);
    for (const group of await page.locator('.status-card .segmented button').all()) {
      await group.click();
      check('audit filter selects', await group.getAttribute('aria-pressed') === 'true');
    }
    console.log(`Settings Account: ${passed} checks passed (coverage limitations documented in report).`);
  }
} finally { await browser.close(); srv.stop(); await srv.exited; }
