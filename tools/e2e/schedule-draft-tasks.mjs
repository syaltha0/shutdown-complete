// Tasks screen multi-select -> Draft into a day: selects 2 tasks, drafts into tomorrow, verifies pre-selection, Cancel writes nothing, Apply writes a new column with 2 linked blocks and exits selection mode.
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';

const s = await startServer(), api = await demoAccount(client(s.url), { lang: 'en' }), b = await launch();
const c = await b.newContext({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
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
    appointmentBuffer: 15,
    schedule: [],
    dayStart: 0,
    calendars: [{ id: 'work', name: 'Work', url: 'https://example.test/work.ics' }],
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

  const appointment = { title: 'Calendar appointment', start: 675, end: 720, allDay: false, cal: 'work' };
  let releaseCalendar;
  const delayedCalendar = new Promise((resolve) => { releaseCalendar = resolve; });
  await p.route('**/api/calendar?*', async (route) => {
    await delayedCalendar;
    await route.fulfill({ json: { days: { [dateStr]: [appointment] }, errors: [] } });
  });
  await p.goto(`${s.url}/tasks`);
  await p.getByText('Draft alpha task').first().waitFor();

  // Enter multi-select mode and select 2 tasks
  await p.getByRole('button', { name: 'Select', exact: true }).click();
  await p.locator('li[data-id="td-1"] button.tk-open').click();
  await p.locator('li[data-id="td-2"] button.tk-open').click();

  const openDraftForTomorrow = async (checkDateLock = false) => {
    await p.getByRole('button', { name: 'Draft into a day…', exact: true }).click();
    const dateInput = p.locator('dialog[open] input[type="date"]');
    await dateInput.waitFor();
    await dateInput.fill(dateStr);
    const docRoute = `**/api/doc/${encodeURIComponent(key)}`;
    let release;
    if (checkDateLock) {
      const delayed = new Promise((resolve) => { release = resolve; });
      await p.route(docRoute, async (route) => {
        await delayed;
        await route.continue();
      });
    }
    await p.locator('dialog[open]').getByRole('button', { name: 'Continue', exact: true }).click();
    if (release) {
      try {
        check(await dateInput.isDisabled(), 'Continue locks the target date while the day loads');
        check(await dateInput.inputValue() === dateStr, 'the locked date is the requested day');
      } finally {
        release();
        await p.unroute(docRoute);
      }
    }
    await p.locator('dialog[open] [data-testid=draft-summary]').waitFor();
  };

  await openDraftForTomorrow(true);
  check(await p.locator('dialog[open] button.btn.primary').isDisabled(), 'Apply waits for the selected day’s calendar');
  releaseCalendar();
  await p.getByText('Waiting for calendar events…', { exact: true }).waitFor({ state: 'hidden' });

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

  // Re-open, then add a block on another client before Apply.
  await openDraftForTomorrow();
  const added = { id: 'concurrent', start: 540, end: 600, label: 'Added after preview', note: '', kind: 'meeting' };
  const concurrent = { ...before, columns: [{ ...before.columns[0], blocks: [added] }] };
  const changed = await api.put(key, concurrent);
  await p.locator('dialog[open] button.btn.primary').click();
  await p.getByRole('status').filter({ hasText: 'The day changed — review the draft again' }).waitFor();
  check((await api.get(key)).version === changed.version, 'a stale preview does not write a revision');
  const refreshed = p.locator('dialog[open] [data-draft-kind=fixed]').filter({ hasText: added.label });
  check(await refreshed.count() === 1, 'stale Apply keeps the updated preview open');
  check(await placedRows.count() === 2, 'refreshed preview retains the selected tasks');

  // Renaming or putting a task on hold in a different client can leave all block times unchanged.
  const inbox = (await api.get('inbox')).value;
  inbox.items.find(t => t.id === 'td-1').waiting = true;
  await api.put('inbox', inbox);
  await p.locator('dialog[open] button.btn.primary').click();
  await p.locator('dialog[open] .draft-task-row').filter({ hasText: 'Draft alpha task' })
    .getByText('Waiting', { exact: true }).waitFor({ timeout: 5000 });
  check((await api.get(key)).version === changed.version, 'a change in the task list requires a new review before writing the day');

  await p.route('**/api/doc/inbox', route => route.fulfill({ status: 503, json: { error: 'temporary' } }), { times: 1 });
  await p.locator('dialog[open] button.btn.primary').click();
  const retry = p.locator('dialog[open]').getByRole('button', { name: 'Retry', exact: true });
  await retry.waitFor({ timeout: 5000 });
  check((await api.get(key)).version === changed.version, 'a failed task refresh leaves the day unchanged');
  await retry.click();
  await p.locator('dialog[open]').waitFor({ state: 'detached', timeout: 5000 });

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
  check(activeBlocks.some((blk) => blk.label === added.label), 'the concurrent block is kept in the revision');
  check(linked.every((blk) => blk.start >= added.end), 'placements avoid the concurrent block');
  check(linked.every((blk) => blk.end <= appointment.start - 15 || blk.start >= appointment.end + 15), 'placements avoid the buffered calendar event');

  console.log('ALL PASSED');
} finally {
  await b.close();
  await s.stop();
}
