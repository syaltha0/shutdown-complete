import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { findBrowser, QUIET } from '../lib/browser.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const server = await startServer();
const profile = mkdtempSync(join(tmpdir(), 'sc-shared-profile-'));
let context;
const ok = (label) => console.log('PASS ' + label);
const password = 'Demo-password-1';
const day = iso(new Date());
const key = 'day:' + day;
const path = '/day/' + day;
const doc = '/api/doc/' + encodeURIComponent(key);
const range = (to) => '/api/docs?' + new URLSearchParams({ from: key, to });
const onlyA = range('day:2099-12-31');
const common = range(key);
const note = (page) => page.locator('.notes-area');
const email = (page) => page.locator('input[type=email]');

async function waitFor(check, label) {
  for (let n = 0; n < 100; n++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Timed out: ' + label);
}

async function read(page, url, account) {
  return page.evaluate(async ({ url, account }) => {
    try {
      const response = await fetch(url, {
        cache: 'no-store',
        headers: account ? { 'x-sc-account': account } : {},
      });
      return { status: response.status, body: await response.json() };
    } catch {
      return { status: 0 };
    }
  }, { url, account });
}

try {
  const accounts = [];
  for (const label of ['a', 'b']) {
    const address = `profile-${label}@example.test`;
    const api = await demoAccount(client(server.url), { email: address, history: 0 });
    const { body: { user } } = await api.call('/api/auth/state');
    await api.put(key, { ...(await api.get(key)).value, notes: label + ' baseline' });
    accounts.push({ api, id: user.id, address });
  }
  const [a, b] = accounts;
  const baselineB = await b.api.get(key);
  context = await chromium.launchPersistentContext(profile, {
    executablePath: findBrowser(), args: QUIET, serviceWorkers: 'allow', reducedMotion: 'reduce',
  });
  const page = context.pages()[0];
  const another = await context.newPage();

  async function signIn(tab, account) {
    await tab.goto(server.url + '/login');
    await email(tab).fill(account.address);
    await tab.locator('input[type=password]').fill(password);
    const [response] = await Promise.all([
      tab.waitForResponse((res) => res.url() === server.url + '/api/auth/login' && res.request().method() === 'POST', { timeout: 10_000 }),
      tab.locator('.auth-form').evaluate((form) => form.requestSubmit()),
    ]).catch(async (error) => {
      console.error(await tab.evaluate(async () => ({
        path: location.pathname,
        alert: document.querySelector('[role=alert]')?.textContent,
        fields: Array.from(document.querySelectorAll('form input'), (input) => ({ id: input.id, filled: !!input.value, valid: input.validity.valid })),
        locks: await navigator.locks.query(),
      })));
      throw error;
    });
    assert.equal(response.status(), 200, 'successful browser sign-in');
    await tab.waitForURL((url) => url.pathname !== '/login');
    await tab.goto(server.url + path);
    await note(tab).waitFor();
  }

  const pending = (tab, account, text) => tab.evaluate(({ id, key, text }) =>
    Object.entries(localStorage).some(([storageKey, raw]) => {
      if (!storageKey.startsWith(`sc-outbox:${id}:`)) return false;
      const write = JSON.parse(raw);
      return write?.key === key && write.value.notes === text;
    }), { id: account.id, key, text });

  async function checkB(tab, edit) {
    assert.equal(await note(tab).inputValue(), baselineB.value.notes);
    assert.equal((await read(tab, common, b.id)).body[0].value.notes, baselineB.value.notes);
    await context.setOffline(true);
    await tab.reload();
    await note(tab).waitFor();
    assert.equal(await note(tab).inputValue(), baselineB.value.notes);
    assert.equal((await read(tab, '/api/auth/state', b.id)).body.user.id, b.id);
    assert.equal((await read(tab, common, b.id)).body[0].value.notes, baselineB.value.notes);
    assert.equal((await read(tab, onlyA, b.id)).status, 0);
    assert.equal((await read(tab, '/api/auth/state')).status, 0);
    assert.equal((await read(tab, doc)).status, 0);
    assert.equal((await read(tab, common)).status, 0);
    assert.ok(await pending(tab, a, edit));
    assert.deepEqual(await b.api.get(key), baselineB);
    await context.setOffline(false);
  }

  await page.goto(server.url + '/login');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.reload(); // cache the sign-in module under the active worker
  await email(page).waitFor();
  await signIn(page, a);
  assert.equal((await read(page, onlyA, a.id)).body[0].value.notes, 'a baseline');
  assert.equal((await read(page, common, a.id)).body[0].value.notes, 'a baseline');
  await another.goto(server.url + '/settings/account');
  const signOut = another.getByRole('button', { name: 'Sign out here', exact: true });
  await signOut.waitFor();

  await context.setOffline(true);
  await page.reload();
  await note(page).waitFor();
  assert.equal(await note(page).inputValue(), 'a baseline');
  assert.equal((await read(page, onlyA, a.id)).body[0].value.notes, 'a baseline');
  ok('the same signed-in account can navigate offline and read its cached documents and ranges');
  const first = 'A edit before offline sign-out';
  await note(page).fill(first);
  await waitFor(() => pending(page, a, first), 'A journals the first edit');
  await signOut.click();
  await Promise.all([email(page).waitFor(), email(another).waitFor()]);
  assert.equal((await read(another, '/api/auth/state', 'guest')).body.user, null);
  await context.setOffline(false);
  await signIn(another, b);
  await checkB(another, first);
  ok('offline sign-out hides A in both tabs, and B only sees its own data online and offline');
  assert.equal((await a.api.get(key)).value.notes, 'a baseline');

  await another.goto(server.url + '/settings/account');
  await signOut.click();
  await email(another).waitFor();
  await signIn(page, a);
  await waitFor(async () => (await a.api.get(key)).value.notes === first && !await pending(page, a, first), 'A replays the first edit');
  ok('only signing in again as A sends its first edit');

  const second = 'A edit before remote revocation';
  await context.setOffline(true);
  await note(page).fill(second);
  await waitFor(() => pending(page, a, second), 'A journals the second edit');
  assert.equal((await a.api.call('/api/account/sessions/others', {})).status, 200);
  await context.setOffline(false);
  await email(page).waitFor();
  await context.setOffline(true);
  await page.reload();
  await email(page).waitFor();
  assert.equal((await read(page, '/api/auth/state', 'guest')).body.user, null);
  await context.setOffline(false);
  await signIn(another, b);
  await checkB(another, second);
  assert.equal((await a.api.get(key)).value.notes, first);
  ok('observed remote revocation hides A offline and leaves its journal intact across B sign-in');

  await another.goto(server.url + '/settings/account');
  await signOut.click();
  await email(another).waitFor();
  await signIn(page, a);
  await waitFor(async () => (await a.api.get(key)).value.notes === second && !await pending(page, a, second), 'A replays the second edit');
  assert.deepEqual(await b.api.get(key), baselineB);
  ok('A reauthentication saves the second edit only to A');
  console.log('ALL PASS');
} finally {
  await context?.close();
  server.stop();
  rmSync(profile, { recursive: true, force: true });
}
