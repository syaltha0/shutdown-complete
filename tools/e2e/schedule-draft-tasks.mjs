// Tasks screen multi-select -> Draft into a day: selects 2 tasks, drafts into tomorrow, verifies pre-selection, Cancel writes nothing, Apply writes a new column with 2 linked blocks and exits selection mode.
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';

const s = await startServer(), api = await demoAccount(client(s.url), { lang: 'en' }), b = await launch();
const c = await b.newContext({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce' });
await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
const p = await c.newPage();
const check = (ok, label) => { if (!ok) throw Error('FAIL ' + label); console.log('PASS ' + label); };

const tomorrow = new Date();
tomorrow.setHours(12, 0, 0, 0);
tomorrow.setDate(tomorrow.getDate() + 1);
const dateStr = iso(tomorrow);
const key = 'day:' + dateStr;

try {
  const settings = (await api.get('settings')).value;
  await api.put('settings', {
    ...settings,
    wholeDay: false,
    startHour: 9,
    endHour: 17,
    interruptionReserve: 0,
    appointmentBuffer: 0,
    schedule: [],
  });

  const baseDay = (await api.get(key)).value;
  await api.put(key, {
    ...baseDay,
    columns: [{ from: null, closedAt: null, blocks: [] }],
  });

  const baseInbox = (await api.get('inbox')).value;
  await api.put('inbox', {
    ...baseInbox,
    items: [
      ...(baseInbox?.items ?? []),
      { id: 'td-1', text: 'Draft alpha task', done: false, estimate: 60 },
      { id: 'td-2', text: 'Draft beta task', done: false, estimate: 45 },
      { id: 'td-3', text: 'Unselected due task', done: false, due: dateStr, estimate: 30 },
    ],
  });

  const before = (await api.get(key)).value;

  await p.goto(`${s.url}/tasks`);
  await p.getByText('Draft alpha task').first().waitFor();

  // Enter multi-select mode and select 2 tasks
  await p.getByRole('button', { name: 'Select', exact: true }).click();
  await p.locator('li[data-id="td-1"] button.tk-open').click();
  await p.locator('li[data-id="td-2"] button.tk-open').click();

  const openDraftForTomorrow = async () => {
    await p.getByRole('button', { name: 'Draft into a day…', exact: true }).click();
    const dateInput = p.locator('dialog[open] input[type="date"]');
    await dateInput.waitFor();
    await dateInput.fill(dateStr);
    await p.locator('dialog[open]').getByRole('button', { name: 'Continue', exact: true }).click();
    await p.locator('dialog[open] [data-testid=draft-summary]').waitFor();
  };

  await openDraftForTomorrow();

  // Exactly the 2 selected tasks are pre-checked; other eligible task is listed unchecked
  const checkedCount = await p.locator('dialog[open] input[type="checkbox"]:checked').count();
  check(checkedCount === 2, 'exactly 2 selected tasks are pre-checked');
  const uncheckedEligible = p.locator('dialog[open] label', { hasText: 'Unselected due task' }).locator('input[type="checkbox"]');
  check(await uncheckedEligible.count() === 1 && !(await uncheckedEligible.isChecked()), 'other eligible task is listed unchecked');

  const placedRows = p.locator('dialog[open] [data-testid=draft-blocks] [data-draft-kind=placed]');
  check(await placedRows.count() === 2, 'both selected tasks are placed in preview');

  // Cancel writes nothing
  await p.locator('dialog[open]').getByRole('button', { name: 'Cancel', exact: true }).click();
  await p.waitForTimeout(800);
  check(JSON.stringify((await api.get(key)).value) === JSON.stringify(before), 'Cancel writes nothing');

  // Re-open and Apply
  await openDraftForTomorrow();
  await p.locator('dialog[open] button.btn.primary').click();
  await p.locator('dialog[open]').waitFor({ state: 'detached' });

  // Leaves selection mode
  check(await p.locator('.tk-bulk').count() === 0, 'Apply leaves selection mode');

  // Wait for debounced save of tomorrow's day doc
  await p.waitForTimeout(1500);
  const afterApply = (await api.get(key)).value;
  check(afterApply.columns.length === 2, 'tomorrow doc has a new revision column');
  const activeBlocks = afterApply.columns.at(-1).blocks;
  const linked = activeBlocks.filter((blk) => blk.task?.id === 'td-1' || blk.task?.id === 'td-2');
  check(linked.length === 2, 'new column has 2 linked blocks');
  check(linked.every((blk) => blk.task?.list === 'inbox'), 'blocks link to inbox tasks');

  console.log('ALL PASSED');
} finally {
  await b.close();
  await s.stop();
}
