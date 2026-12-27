// A session that ends while something is unsaved: the edit waits for its own account and never reaches another one.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const now = new Date(2026, 10, 26, 10), key = 'day:2026-11-26', PASSWORD = 'Demo-password-1';
const server = await startServer(), browser = await launch();
const check = (ok, label) => { assert.ok(ok, label); console.log('PASS ' + label); };
const wait = async (test, label) => { for (const end = Date.now() + 30_000; Date.now() < end;) { if (await test()) return; await new Promise((r) => setTimeout(r, 80)); } throw new Error('Timed out: ' + label); };
try {
  const robin = await demoAccount(client(server.url), { lang: 'en', today: now });
  const other = await demoAccount(client(server.url), { lang: 'en', email: 'kim@hale.test', today: now });
  const page = await (await browser.newContext({ reducedMotion: 'reduce' })).newPage();
  await page.clock.install({ time: now });
  const notes = async (api) => (await api.get(key)).value.notes;
  const before = await notes(other);
  const signIn = async (email) => {
    await page.locator('input[type=email]').fill(email); await page.locator('input[type=password]').first().fill(PASSWORD);
    await page.locator('form button[type=submit]').click();
    await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  };
  await page.goto(server.url + '/login'); await signIn('robin@hale.test');
  await page.goto(`${server.url}/day/2026-11-26`); const area = page.locator('.notes-area'); await area.waitFor();
  await page.waitForLoadState('networkidle'); // a request still on its way would find the session gone before the edit

  await page.context().clearCookies(); // the session is gone, the page does not know it yet
  await area.fill('Written after the session ended'); await page.clock.runFor(700);
  await page.locator('input[type=email]').waitFor();
  check(new URL(page.url()).pathname.startsWith('/login'), 'the sign-in screen appears instead of a save error');
  check(await notes(robin) !== 'Written after the session ended', 'nothing was written without a session');

  await signIn('kim@hale.test');
  await page.goto(`${server.url}/day/2026-11-26`); await area.waitFor(); await page.clock.runFor(3000); await page.waitForTimeout(500);
  check(await area.inputValue() !== 'Written after the session ended' && await notes(other) === before, 'another account on the same browser neither sees nor receives it');

  await page.context().clearCookies(); await page.goto(server.url + '/login'); await signIn('robin@hale.test');
  await page.clock.runFor(3000);
  await wait(async () => await notes(robin) === 'Written after the session ended', 'the edit is sent after signing in again');
  check(true, 'signing in again sends the waiting edit to its own account');
} finally { await browser.close(); server.stop(); }
