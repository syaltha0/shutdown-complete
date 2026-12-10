// A closed day keeps the ritual steps it was closed with; later edits to the ritual only change open days.
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';

const s = await startServer(), api = await demoAccount(client(s.url), { lang: 'en' }), b = await launch();
const c = await b.newContext({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce' });
await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
const p = await c.newPage();
const check = (ok, label) => { if (!ok) throw Error('FAIL ' + label); console.log('PASS ' + label); };
const day = (n) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return iso(d); };
const closed = day(-3), legacy = day(-4), open = day(-2);
const labels = async () => (await p.locator('.ritual-step span').allInnerTexts()).map((t) => t.trim());

try {
  const settings = (await api.get('settings')).value;
  await api.put('settings', { ...settings, ritual: [{ id: 'r1', text: 'Clear the inbox' }, { id: 'r2', text: 'Check the calendar' }] });
  for (const key of [closed, legacy, open]) {
    const cur = (await api.get('day:' + key)).value ?? {};
    await api.put('day:' + key, { ...cur, shutdown: { done: false, at: null, steps: {} } });
  }
  // a day closed before records existed: done, no ritual record
  const old = (await api.get('day:' + legacy)).value;
  await api.put('day:' + legacy, { ...old, shutdown: { done: true, at: new Date().toISOString(), steps: { r1: true } } });

  // close a day through the screen
  await p.goto(`${s.url}/shutdown/${closed}`);
  await p.locator('.ritual-step').first().waitFor();
  await p.locator('.ritual-step input').first().check();
  await p.locator('.ritual-foot .btn.primary').click();
  const confirm = p.locator('dialog[open] .btn.primary');
  if (await confirm.count()) await confirm.click();
  await p.waitForTimeout(1200);
  const record = (await api.get('day:' + closed)).value.shutdown;
  check(record.done && JSON.stringify(record.ritual) === JSON.stringify([{ id: 'r1', text: 'Clear the inbox' }, { id: 'r2', text: 'Check the calendar' }]), 'closing records the ritual as shown');

  // rename one step and remove the other
  const now = (await api.get('settings')).value;
  await api.put('settings', { ...now, ritual: [{ id: 'r1', text: 'Empty every inbox' }, { id: 'r3', text: 'Plan tomorrow' }] });

  await p.goto(`${s.url}/shutdown/${closed}`); await p.locator('.ritual-step').first().waitFor();
  check(JSON.stringify(await labels()) === JSON.stringify(['Clear the inbox', 'Check the calendar']), 'the closed day keeps its original steps');
  check(await p.locator('.ritual-step input').first().isChecked(), 'and its completion marks');

  await p.goto(`${s.url}/shutdown/${open}`); await p.locator('.ritual-step').first().waitFor();
  check(JSON.stringify(await labels()) === JSON.stringify(['Empty every inbox', 'Plan tomorrow']), 'an open day uses the revised steps');

  await p.goto(`${s.url}/shutdown/${legacy}`); await p.locator('.ritual-step').first().waitFor();
  check(JSON.stringify(await labels()) === JSON.stringify(['Empty every inbox', 'Plan tomorrow']), 'a day closed before records existed still reads with the current steps');

  // reopening drops the record and follows the current steps again
  await p.goto(`${s.url}/shutdown/${closed}`); await p.locator('.ritual-step').first().waitFor();
  await p.locator('.ritual-foot .btn.ghost').first().click();
  await p.waitForTimeout(1200);
  const reopened = (await api.get('day:' + closed)).value.shutdown;
  check(!reopened.done && reopened.ritual === undefined, 'reopening drops the record');
  check(JSON.stringify(await labels()) === JSON.stringify(['Empty every inbox', 'Plan tomorrow']), 'the reopened day follows the current steps');
} finally { await b.close(); s.stop(); }
