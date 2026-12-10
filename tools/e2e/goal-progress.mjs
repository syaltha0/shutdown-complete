// Goal progress, if-then plans, and persistent checkpoint history on month and quarter goals.
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const s = await startServer(), api = await demoAccount(client(s.url), { lang: 'en' }), b = await launch();
const c = await b.newContext({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce' });
await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
const p = await c.newPage();
const check = (ok, label) => { if (!ok) throw Error('FAIL ' + label); console.log('PASS ' + label); };
const settle = () => p.waitForTimeout(1200);

async function addCheckpoint(history, date, note) {
  await history.getByRole('button', { name: 'Add checkpoint', exact: true }).click();
  await history.getByLabel('Checkpoint date').fill(date);
  await history.getByLabel('Checkpoint note').fill(note);
  await history.getByRole('button', { name: 'Save', exact: true }).click();
}

try {
  const monthKey = 'month:2026-12';
  const quarterKey = 'quarter:2026-Q4';
  const weekKey = 'week:2026-W50';
  const quarterDoc = (await api.get(quarterKey)).value ?? { goals: [], notes: '' };
  await api.put(quarterKey, { ...quarterDoc, goals: [{ id: 'q-linked', text: 'Ship this quarter', done: false }] });
  const monthDoc = (await api.get(monthKey)).value ?? { goals: [], notes: '', dates: [] };
  await api.put(monthKey, {
    ...monthDoc,
    goals: [
      { id: 'g-linked', text: 'Ship release', done: false, up: { key: quarterKey, id: 'q-linked' } },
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

  for (const [key, goal, done, total] of [[monthKey, 'Ship release', 2, 3], [quarterKey, 'Ship this quarter', 2, 4]]) {
    const screen = key.replace(':', '/');
    const period = key.split(':')[0];
    await p.goto(`${s.url}/${screen}`);
    const row = rows.filter({ hasText: goal }).first();
    await p.getByText(`${done} of ${total} linked items done`).waitFor();
    const history = row.locator('.goal-checkpoints');
    const summary = history.locator('summary');
    await summary.waitFor();
    check(await summary.innerText() === 'Checkpoints' && await history.getAttribute('open') === null, `${period} legacy goal starts with collapsed, empty checkpoint history`);
    await summary.click();
    await addCheckpoint(history, '2026-12-11', 'Narrowed scope to chapters 1–3');
    await addCheckpoint(history, '2026-12-09', 'Initial scope');
    await settle();
    await p.reload();
    await summary.waitFor();
    check(await history.getAttribute('open') === null, `${period} checkpoint history stays collapsed after reload`);
    await summary.click();
    const entries = history.locator('li');
    check((await entries.first().innerText()).includes('2026-12-11 · Narrowed scope to chapters 1–3')
      && (await entries.last().innerText()).includes('2026-12-09 · Initial scope'), `${period} checkpoints survive reload ordered newest first`);

    const savedWeek = (await api.get(weekKey)).value;
    await api.put(weekKey, { ...savedWeek, items: savedWeek.items.map((item) => item.id === 'w3' ? { ...item, done: true } : item) });
    await p.reload();
    await p.getByText(`${done + 1} of ${total} linked items done`).waitFor();
    await summary.click();
    await history.getByRole('button', { name: 'Edit checkpoint: Narrowed scope to chapters 1–3' }).click();
    await history.getByLabel('Checkpoint date').fill('2026-12-12');
    await history.getByLabel('Checkpoint note').fill('Scope confirmed');
    await history.getByRole('button', { name: 'Save', exact: true }).click();
    await settle();
    await p.reload();
    await summary.click();
    check((await entries.first().innerText()).includes('2026-12-12 · Scope confirmed')
      && (await entries.first().innerText()).includes(`Recorded progress: ${done} of ${total} linked items done`),
    `${period} edited date and note survive reload with the original progress snapshot`);
    await history.getByRole('button', { name: 'Remove Scope confirmed' }).click();
    await history.getByRole('button', { name: 'Remove Initial scope' }).click();
    await settle();
    await p.reload();
    check(await summary.innerText() === 'Checkpoints', `${period} checkpoint removals survive reload`);
    await api.put(weekKey, savedWeek);
  }

  // Switch to Turkish and verify localized progress text
  const settings = (await api.get('settings')).value;
  await api.put('settings', { ...settings, lang: 'tr' });
  await p.goto(`${s.url}/month/2026-12`);
  await p.getByText("Bağlı 3 işten 2'ü bitti").waitFor();
  const trText = (await linkedRow.locator('.goal-progress-text').innerText()).trim();
  check(trText.includes("Bağlı 3 işten 2'ü bitti") && trText.includes('haftanın'), 'TR progress line shows localized text');
  check(await linkedRow.locator('.goal-checkpoints summary').innerText() === 'Ara notlar', 'TR checkpoint control shows localized text');
} finally {
  await b.close();
  s.stop();
}
