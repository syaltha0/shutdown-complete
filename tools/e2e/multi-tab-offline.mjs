import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const server = await startServer();
let browser;
const check = (condition, label) => { assert.ok(condition, label); console.log('PASS ' + label); };
const wait = async (condition, label) => {
  // 40 s, not a count of tries: under load the reconnect retries back off, so a write can take longer than 20 s
  // (the drafts themselves are serialised across tabs with Web Locks, so this is waiting, not a race)
  for (const end = Date.now() + 40_000; Date.now() < end;) {
    if (await condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
  throw new Error('Timed out: ' + label);
};

try {
  const api = await demoAccount(client(server.url), { lang: 'en' });
  const { body: { user } } = await api.call('/api/auth/state');
  browser = await launch();
  const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);

  const note = (page) => page.locator('.notes-area');
  const show = (page) => page.getByRole('button', { name: 'Show my changes' });
  const restore = (page) => page.getByRole('button', { name: 'Restore mine', exact: true });
  const confirm = (page) => page.getByRole('button', { name: 'Yes, restore' });
  const journal = (page, key) => page.evaluate(
    ({ key, prefix }) => Object.entries(localStorage).filter(([id]) => id.startsWith(prefix))
      .map(([, raw]) => JSON.parse(raw)).filter((write) => write?.key === key).map((write) => write.value.notes),
    { key, prefix: `sc-outbox:${user.id}:` },
  );
  const drafts = (page, key) => page.evaluate(
    (id) => JSON.parse(localStorage.getItem(id) ?? '[]').map((draft) => draft.value.notes),
    `sc-drafts:${user.id}:${key}`,
  );
  async function scenario(offset) {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    const day = iso(date);
    const key = `day:${day}`;
    await api.put(key, { ...(await api.get(key)).value, notes: 'Shared baseline' });
    const open = async () => {
      const page = await context.newPage();
      await page.goto(`${server.url}/day/${day}`);
      await note(page).waitFor();
      return page;
    };
    return { key, open };
  }
  async function editOffline(a, b, key) {
    await context.setOffline(true);
    await note(a).fill('Offline A');
    await note(b).fill('Offline B');
    await wait(async () => (await journal(a, key)).sort().join(',') === 'Offline A,Offline B', 'both offline writes are journaled');
  }

  for (const first of [0, 1]) {
    const { key, open } = await scenario(first + 1);
    const pages = [await open(), await open()];
    await editOffline(...pages, key);
    await pages[first].close();
    await pages[1 - first].close();
    await context.setOffline(false);
    const recovered = await open();
    await wait(async () => (await journal(recovered, key)).length === 0, 'both recovered writes finish');
    const serverNote = (await api.get(key)).value.notes;
    const stored = await drafts(recovered, key);
    check(stored.length === 1 && [serverNote, ...stored].sort().join(',') === 'Offline A,Offline B',
      `closing ${first === 0 ? 'A' : 'B'} first preserves one edit on the server and the other as a draft`);
    await show(recovered).click();
    check((await recovered.locator('.draft-cols').textContent()).includes(stored[0]), 'the losing tab’s text is comparable');
    await recovered.close();
  }

  {
    const { key, open } = await scenario(3);
    const a = await open(), b = await open();
    await editOffline(a, b, key);
    await b.close();
    await context.setOffline(false);
    await wait(async () => (await api.get(key)).value.notes === 'Offline A', 'the first acknowledgement reaches the server');
    await wait(async () => (await journal(a, key)).join(',') === 'Offline B', 'the acknowledgement retires only A');
    check(true, 'acknowledging A leaves B’s closed-tab entry durable');
    await a.reload();
    await wait(async () => (await drafts(a, key)).includes('Offline B'), 'the closed-tab entry is recovered');
    await a.close();
  }

  {
    const { key, open } = await scenario(4);
    const a = await open(), b = await open();
    await editOffline(a, b, key);
    const base = (await api.get(key)).value;
    await api.put(key, { ...base, notes: 'Remote change' });
    await context.setOffline(false);
    await wait(async () => (await drafts(a, key)).sort().join(',') === 'Offline A,Offline B', 'both conflicts reach shared draft storage');
    await wait(async () => (await journal(a, key)).length === 0, 'both conflicts retire their pending writes');
    await b.close();
    await a.reload();
    await show(a).click();
    const [selected, remaining] = await drafts(a, key);
    const compare = a.locator('.draft-cols');
    check((await compare.textContent()).includes(selected), 'the latest conflict is shown for comparison');
    const endpoint = `**/api/doc/${encodeURIComponent(key)}`;
    await a.route(endpoint, (route) => route.request().method() === 'GET' ? route.abort() : route.continue());
    await restore(a).click();
    await api.put(key, { ...base, notes: 'Newer remote change' });
    await confirm(a).click();
    await a.getByText('The server version changed. Review the updated comparison before restoring.').waitFor();
    check((await api.get(key)).value.notes === 'Newer remote change' && (await drafts(a, key)).length === 2,
      'stale restore leaves both drafts and the newer server value intact');
    await restore(a).click();
    await confirm(a).click();
    await wait(async () => (await drafts(a, key)).join(',') === remaining, 'restore retires only its matching draft');
    check((await api.get(key)).value.notes === selected, 'the reviewed restore writes the selected draft');
    await a.unroute(endpoint);
    await a.reload();
    await show(a).click();
    const comparison = await compare.textContent();
    check(comparison.includes(selected) && comparison.includes(remaining), 'the other draft survives reload and remains comparable');
    await note(a).fill(remaining);
    await wait(async () => (await api.get(key)).value.notes === remaining && (await drafts(a, key)).length === 0,
      'a normal save also retires its matching draft');
    await a.close();
  }

  {
    const { key, open } = await scenario(5);
    const page = await open();
    const { value, version } = await api.get(key);
    await page.evaluate(({ id, write }) => localStorage.setItem(id, JSON.stringify(write)), {
      id: `sc-outbox:${user.id}:${key}`,
      write: { key, value: { ...value, notes: 'Legacy pending edit' }, version },
    });
    await page.reload();
    await wait(async () => (await api.get(key)).value.notes === 'Legacy pending edit' && (await journal(page, key)).length === 0,
      'an entry with the old journal key flushes');
    const saved = (await api.get(key)).version;
    await page.reload();
    await note(page).waitFor();
    check((await api.get(key)).version === saved, 'the legacy write is only applied once');
  }
  console.log('ALL PASS');
} finally {
  await browser?.close();
  server.stop();
}
