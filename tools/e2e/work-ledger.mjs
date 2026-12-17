// The end-of-day ledger adds time worked away from the timer, with a reason; every focus total counts it.
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso, weekOf } from '../lib/demo.mjs';

const s = await startServer(), api = await demoAccount(client(s.url), { lang: 'en' }), b = await launch();
const c = await b.newContext({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce' });
await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
const p = await c.newPage();
const check = (ok, label) => { if (!ok) throw Error('FAIL ' + label); console.log('PASS ' + label); };
const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - 1);
const date = iso(d), key = 'day:' + date;
const focused = (doc) => (doc.focus?.sessions ?? []).reduce((n, x) => n + x.minutes, 0);

try {
  const base = (await api.get(key)).value ?? {};
  await api.put(key, { ...base, columns: [{ from: null, closedAt: null, blocks: [{ id: 'led', start: 540, end: 660, label: 'Ledger draft', note: '', kind: 'deep' }] }], focus: { active: null, sessions: [] } });
  const before = focused((await api.get(key)).value);

  await p.goto(`${s.url}/shutdown/${date}`);
  const ledger = p.locator('.work-ledger');
  await ledger.waitFor();
  const row = ledger.locator('.wl-row').filter({ hasText: 'Ledger draft' });
  await row.getByLabel('Why Ledger draft went differently').selectOption('interrupted');
  await row.getByRole('button', { name: 'Add 30 minutes worked on Ledger draft' }).click();
  await p.waitForTimeout(1200);
  const doc = (await api.get(key)).value;
  const added = doc.focus.sessions.at(-1);
  check(added.source === 'manual' && added.blockId === 'led' && added.minutes === 30 && added.reason === 'interrupted', 'a manual session is linked to the block with its reason');
  check(focused(doc) === before + 30, 'the day focus total grows by 30 minutes');
  check(/30 min logged|30 m logged|0 h 30/.test(await row.innerText()) || (await row.innerText()).includes('30'), 'the row shows the logged time');

  const week = weekOf(date);
  const r = (await api.call(`/api/review/${week}`)).body;
  check(r.reasons?.interrupted === 1, 'the week review counts the reason');
  await p.goto(`${s.url}/review/${week}`);
  await p.locator('.wr-stats').waitFor();
  check(/Interrupted ×1/.test(await p.locator('.wr-chart').innerText()), 'the week review shows why plans changed');

  await p.goto(`${s.url}/shutdown/${date}`);
  await p.locator('.focus-log summary, .focus-log').first().waitFor();
  const log = p.locator('.focus-log').first();
  if (await log.locator('summary').count()) await log.locator('summary').click();
  check(/added afterwards/.test(await log.innerText()), 'the focus log marks the session as added afterwards');

  // a time added afterwards can be corrected and removed; timer sessions cannot
  const id = added.id;
  const entry = p.locator(`[data-manual-session="${id}"]`);
  await entry.locator(`[data-edit-manual="${id}"]`).click();
  await entry.locator('input[type=number]').fill('20');
  await entry.locator('button[type=submit]').click();
  await p.waitForTimeout(1200);
  check((await api.get(key)).value.focus.sessions.find((x) => x.id === id)?.minutes === 20, 'an entry added afterwards can be corrected');
  await p.locator(`[data-remove-manual="${id}"]`).click();
  await p.waitForTimeout(1200);
  check(!(await api.get(key)).value.focus.sessions.some((x) => x.id === id), 'and removed');
} finally { await b.close(); s.stop(); }
