// A pinned task leads its list in any sort; the editor pins and unpins it.
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const s = await startServer(), api = await demoAccount(client(s.url), { lang: 'en' }), b = await launch();
const c = await b.newContext({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce' });
await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
const p = await c.newPage();
const check = (ok, label) => { if (!ok) throw Error('FAIL ' + label); console.log('PASS ' + label); };
const settle = () => p.waitForTimeout(1200);
const rows = async () => (await p.locator('.tk-row .tk-text, .tk-row [data-text]').allInnerTexts().catch(() => [])).map((x) => x.trim());

try {
  const inbox = (await api.get('inbox')).value;
  await api.put('inbox', { ...inbox, items: [
    { id: 'a', text: 'Alpha task', done: false, created: '2026-01-01T00:00:00Z' },
    { id: 'b', text: 'Beta task', done: false, created: '2026-01-02T00:00:00Z' },
    { id: 'z', text: 'Zulu task', done: false, created: '2026-01-03T00:00:00Z', pinned: true },
  ] });
  await p.goto(`${s.url}/tasks`);
  await p.getByText('Zulu task').first().waitFor();
  const first = (await p.locator('.tk-row').first().innerText()).trim();
  check(first.includes('Zulu task'), 'a pinned task leads the list');
  check(await p.locator('.tk-row').first().locator('.tk-pinned').count() === 1, 'and shows the pin mark');

  // unpin through the editor
  await p.locator('.tk-row').first().locator('.tk-open').click();
  await p.locator('.tk-advanced summary').click();
  const pin = p.getByLabel('Pin to the top of the list', { exact: true });
  await pin.waitFor();
  check(await pin.isChecked(), 'the editor shows it pinned');
  await pin.uncheck(); await settle();
  check(!(await api.get('inbox')).value.items.find((t) => t.id === 'z').pinned, 'unpinning saves');
  await pin.check(); await settle();
  check((await api.get('inbox')).value.items.find((t) => t.id === 'z').pinned === true, 'pinning saves');
} finally { await b.close(); s.stop(); }
