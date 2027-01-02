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
  const account = (await api.get('settings')).value;
  await api.put('settings', { ...account, views: { ...account.views, quarter: { weeks: 'table' } } });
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

  check(!await unlinkedRow.locator('.goal-row-notes').isVisible(), 'month hides empty goal tools');
  await p.getByRole('button', { name: 'Details', exact: true }).click();
  check(await unlinkedRow.locator('.goal-row-notes').isVisible(), 'month can show all goal tools');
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
    if (period === 'quarter') {
      const preview = p.locator('.quarter-weeks tr').filter({ has: p.locator('a[href="/week/2026-W50"]') }).locator('.q-preview');
      await preview.focus();
      await p.keyboard.press('Enter');
      const detail = p.locator('.q-expanded');
      await detail.getByText('Run QA').waitFor();
      check(await detail.locator('s').count() === 2 && await detail.locator('li').count() === 3, 'quarter preview distinguishes completed weekly items');
      check(await detail.locator('a').getAttribute('href') === '/plan/2026-W50', 'preview links to the chosen weekly plan');
      await p.keyboard.press('Enter');
      check(await detail.count() === 0 && await preview.getAttribute('aria-expanded') === 'false', 'keyboard collapses the preview');
      check(await p.locator('.quarter-periods a').count() === 3, 'quarter timeline links to three months');
    }
    const ifThen = row.locator('.goal-ifthen button');
    const oldPlan = (await ifThen.textContent()).trim();
    await ifThen.press('Enter');
    const draft = row.locator('.goal-ifthen-input');
    await draft.fill('Discard this change');
    await draft.press('Escape');
    check(await ifThen.evaluate(el => el === document.activeElement), `${period} Escape restores focus to the if-then button`);
    check((await ifThen.textContent()).trim() === oldPlan, `${period} Escape preserves the original if-then plan`);
    await ifThen.press('Enter');
    await draft.fill('If the deadline moves, review the plan');
    await draft.press('Enter');
    check(await ifThen.evaluate(el => el === document.activeElement), `${period} Enter returns focus after saving`);
    check((await ifThen.textContent()).trim() === 'If the deadline moves, review the plan', `${period} Enter saves the if-then plan`);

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
  await p.getByText("Bağlı işlerde ilerleme: 2/3").waitFor();
  const trText = (await linkedRow.locator('.goal-progress-text').innerText()).trim();
  check(trText.includes("Bağlı işlerde ilerleme: 2/3") && trText.includes('haftanın'), 'TR progress line shows localized text');
  check(await linkedRow.locator('.goal-checkpoints summary').innerText() === 'Ara notlar', 'TR checkpoint control shows localized text');

  await api.put('week:2026-W52', { items: [], notes: '' });
  await p.setViewportSize({ width: 360, height: 800 });
  await p.clock.setFixedTime(new Date(2026, 11, 18, 12));
  await p.goto(s.url + '/quarter/2026-Q4');
  await p.getByText('13 gün kaldı', { exact: true }).waitFor();
  await p.locator('.q-jump').click();
  check(await p.locator('#weeks-h').evaluate(el => el === document.activeElement), 'phone shortcut moves focus to the weeks');
  const plan = p.locator('.quarter-weeks a[href="/plan/2026-W52"]');
  await plan.waitFor();
  check(await p.locator('.quarter-agenda').evaluate(el => el.scrollWidth <= el.clientWidth), 'phone week dates fit without sideways scrolling');
  check(await p.locator('.quarter-periods a[aria-current]').getAttribute('href') === '/month/2026-12', 'timeline highlights the current month');
  await plan.click();
  await p.locator('.week-plan-screen').waitFor();
  check(new URL(p.url()).pathname === '/plan/2026-W52', 'an empty week opens the planner directly');
  for (const [date, label] of [['2026-09-30', '1 gün sonra başlıyor'], ['2026-12-31', 'Son gün'], ['2027-01-01', 'Çeyrek sona erdi']]) {
    await p.clock.setFixedTime(new Date(date + 'T12:00:00'));
    await p.goto(s.url + '/quarter/2026-Q4');
    await p.getByText(label, { exact: true }).waitFor();
    check(await p.locator('.quarter-periods a[aria-current]').count() === (date === '2026-12-31' ? 1 : 0), 'quarter boundary ' + date);
  }

  // January 1 falls outside the first ISO week assigned to this quarter.
  for (const [date, deep] of [['2022-12-31', 6], ['2023-01-01', 1.5], ['2023-02-10', 2], ['2023-02-11', 4], ['2023-03-31', 1], ['2023-04-01', 7]]) {
    await api.put('day:' + date, {
      columns: [{ from: null, closedAt: null, blocks: [] }], tasks: [], notes: '', metrics: { deep },
      shutdown: { done: true, at: date + 'T17:00:00Z', steps: {} },
    });
  }
  const summaryButton = p.getByRole('button', { name: 'Dönem özeti' });
  const dialog = p.getByRole('dialog', { name: 'Dönem özeti' });
  for (const [date, minutes, days] of [['2023-02-10', '3 sa 30 dk', '2'], ['2023-04-02', '8 sa 30 dk', '4']]) {
    await p.clock.setFixedTime(new Date(date + 'T12:00:00'));
    await p.goto(s.url + '/quarter/2023-Q1');
    await summaryButton.click();
    const totals = await dialog.locator('tfoot td').allTextContents();
    check(totals[0] === minutes && totals[1] === days, 'quarter summary counts calendar days only through ' + date);
    check(await dialog.locator('tbody tr:last-child td').first().innerText() === (days === '2' ? '—' : '1 sa'), 'future months are distinct from recorded time');
    check(await dialog.locator('.overlay-body').evaluate(el => el.scrollWidth <= el.clientWidth), 'summary fits the phone');
    await p.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    check(await summaryButton.evaluate(el => el === document.activeElement), 'closing the summary restores keyboard focus');
  }
} finally {
  await b.close();
  s.stop();
}
