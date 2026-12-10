// Month and quarter goals show progress from linked items, pace bar, and optional if-then plan (EN + TR).
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const s = await startServer(), api = await demoAccount(client(s.url), { lang: 'en' }), b = await launch();
const c = await b.newContext({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce' });
await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
const p = await c.newPage();
const check = (ok, label) => { if (!ok) throw Error('FAIL ' + label); console.log('PASS ' + label); };
const settle = () => p.waitForTimeout(1200);

try {
  const monthKey = 'month:2026-12';
  const weekKey = 'week:2026-W50';
  const monthDoc = (await api.get(monthKey)).value ?? { goals: [], notes: '', dates: [] };
  await api.put(monthKey, {
    ...monthDoc,
    goals: [
      { id: 'g-linked', text: 'Ship release', done: false },
      { id: 'g-unlinked', text: 'Unlinked goal', done: false },
    ],
  });
  const weekDoc = (await api.get(weekKey)).value ?? { items: [], notes: '' };
  await api.put(weekKey, {
    ...weekDoc,
    items: [
      { id: 'w1', text: 'Finish API', done: true, up: { key: monthKey, id: 'g-linked' } },
      { id: 'w2', text: 'Write docs', done: true, up: { key: monthKey, id: 'g-linked' } },
      { id: 'w3', text: 'Run QA', done: false, up: { key: monthKey, id: 'g-linked' } },
    ],
  });

  await p.goto(`${s.url}/month/2026-12`);
  await p.getByText('2 of 3 linked items done').waitFor();

  const rows = p.locator('.check-row');
  const linkedRow = rows.filter({ hasText: 'Ship release' }).first();
  const unlinkedRow = rows.filter({ hasText: 'Unlinked goal' }).first();
  const enText = (await linkedRow.locator('.goal-progress-text').innerText()).trim();
  check(enText.includes('2 of 3 linked items done') && enText.includes('week '), 'EN progress line shows linked done count and week');
  check(await linkedRow.locator('.goal-pace').count() === 1, 'pace bar renders for linked goal');
  check(await unlinkedRow.locator('.goal-progress').count() === 0, 'unlinked goal shows no progress line');

  // Add an if-then plan
  await linkedRow.getByRole('button', { name: 'Add an if-then plan' }).click();
  const input = linkedRow.locator('.goal-ifthen-input');
  await input.waitFor();
  await input.fill('If meetings run late, then move deep work to 16:00');
  await input.press('Enter');
  await settle();
  const savedMonth = (await api.get(monthKey)).value;
  check(
    savedMonth.goals.find((g) => g.id === 'g-linked')?.ifThen === 'If meetings run late, then move deep work to 16:00',
    'if-then plan is saved on the goal',
  );
  check((await linkedRow.locator('.goal-ifthen-text').innerText()).includes('If meetings run late'), 'if-then plan renders under the goal');

  // Switch to Turkish and verify localized progress text
  const settings = (await api.get('settings')).value;
  await api.put('settings', { ...settings, lang: 'tr' });
  await p.reload();
  await p.getByText("Bağlı 3 işten 2'ü bitti").waitFor();
  const trText = (await linkedRow.locator('.goal-progress-text').innerText()).trim();
  check(trText.includes("Bağlı 3 işten 2'ü bitti") && trText.includes('haftanın'), 'TR progress line shows localized text');
} finally {
  await b.close();
  s.stop();
}
