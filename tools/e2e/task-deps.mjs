// Task prerequisites: picker in advanced section, row meta, Blocked collection, Today exclusion, auto-unblock on completion, cycle refusal.
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const s = await startServer(), api = await demoAccount(client(s.url), { lang: 'en' }), b = await launch();
const c = await b.newContext({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce' });
await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
const p = await c.newPage();
const check = (ok, label) => { if (!ok) throw Error('FAIL ' + label); console.log('PASS ' + label); };
const settle = () => p.waitForTimeout(1200);
const todayIso = new Date().toISOString().slice(0, 10);

try {
  const inbox = (await api.get('inbox')).value;
  await api.put('inbox', { ...inbox, items: [
    { id: 'prereq', text: 'Write spec', done: false, due: todayIso, created: '2026-01-01T00:00:00Z' },
    { id: 'dep', text: 'Build feature', done: false, due: todayIso, created: '2026-01-02T00:00:00Z' },
  ] });
  await p.goto(`${s.url}/tasks`);
  await p.getByText('Build feature').first().waitFor();

  const rowOf = (title) => p.locator('.tk-row', { has: p.locator('.tk-title', { hasText: title }) });

  // Open "Build feature" and pick "Write spec" as prerequisite
  await rowOf('Build feature').locator('.tk-open').click();
  await p.locator('.tk-advanced summary').click();
  const search = p.getByLabel('Waits for', { exact: true });
  await search.waitFor();
  await search.fill('Write');
  await p.locator('.tk-deps-opt', { hasText: 'Write spec' }).click();
  await settle();

  const saved = (await api.get('inbox')).value.items.find((t) => t.id === 'dep');
  check(Array.isArray(saved.after) && saved.after.includes('prereq'), 'prerequisite saved on dependent task');

  // Row meta shows "waits for: Write spec"
  const metaText = await rowOf('Build feature').locator('.tk-blocked-by').innerText();
  check(metaText.includes('waits for: Write spec'), 'row meta shows waits for line');

  // Cycle refusal: open "Write spec" and verify "Build feature" is not offered
  await rowOf('Write spec').locator('.tk-open').click();
  await p.locator('.tk-advanced summary').click();
  const search2 = p.getByLabel('Waits for', { exact: true });
  await search2.fill('Build');
  check(await p.locator('.tk-deps-opt', { hasText: 'Build feature' }).count() === 0, 'cycle candidate is refused in picker');

  // Blocked collection lists "Build feature"
  await p.locator('.tk-side button', { hasText: 'Blocked' }).click();
  await rowOf('Build feature').waitFor();
  check(await rowOf('Build feature').count() === 1, 'Blocked collection lists dependent task');

  // Today collection excludes "Build feature" while "Write spec" is open
  await p.locator('.tk-side button', { hasText: 'Today' }).click();
  await rowOf('Write spec').waitFor();
  check(await rowOf('Build feature').count() === 0, 'Today excludes blocked task');

  // Completing "Write spec" automatically unblocks "Build feature" into Today
  await rowOf('Write spec').locator('input.check').click();
  await settle();
  await rowOf('Build feature').waitFor();
  check(await rowOf('Build feature').count() === 1, 'completing prerequisite unblocks dependent into Today');
} finally { await b.close(); s.stop(); }
