// Schedule draft dialog: shows placed blocks and too-long reason, Cancel writes nothing, Apply adds a revision with linked blocks, Undo restores.
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';

const s = await startServer(), api = await demoAccount(client(s.url), { lang: 'en' }), b = await launch();
const c = await b.newContext({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce' });
await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
const p = await c.newPage();
const check = (ok, label) => { if (!ok) throw Error('FAIL ' + label); console.log('PASS ' + label); };

const target = new Date();
target.setHours(12, 0, 0, 0);
target.setDate(target.getDate() + 5);
const dateStr = iso(target);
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
    columns: [
      {
        from: null,
        closedAt: null,
        blocks: [
          { id: 'mtg-1', start: 660, end: 780, label: 'Team sync', note: '', kind: 'meeting' },
        ],
      },
    ],
  });

  const baseInbox = (await api.get('inbox')).value;
  await api.put('inbox', {
    ...baseInbox,
    items: [
      ...(baseInbox?.items ?? []),
      { id: 'draft-t1', text: 'Write design spec', done: false, due: dateStr, estimate: 60 },
      { id: 'draft-t2', text: 'Review pull request', done: false, due: dateStr, estimate: 45 },
      { id: 'draft-t3', text: 'Marathon refactor', done: false, due: dateStr, estimate: 480 },
      { id: 'draft-t4', text: 'Answer mail', done: false, due: dateStr },
      { id: 'draft-wait', text: 'Wait for approval', done: false, due: dateStr, estimate: 30, waiting: true },
      { id: 'draft-later', text: 'Learn guitar', done: false, due: dateStr, estimate: 30, someday: true },
      { id: 'draft-future', text: 'Start next month', done: false, due: dateStr, estimate: 30, start: '2099-01-05' },
    ],
  });

  const before = (await api.get(key)).value;

  await p.goto(`${s.url}/day/${dateStr}`);
  await p.getByText('Team sync').first().waitFor();

  const openDraft = async () => {
    await p.getByRole('button', { name: 'Draft schedule', exact: true }).click();
    await p.locator('dialog[open] [data-testid=draft-summary]').waitFor();
  };

  await openDraft();
  const placedRows = p.locator('dialog[open] [data-testid=draft-blocks] [data-draft-kind=placed]');
  const held = p.locator('dialog[open] .draft-task-row').filter({ hasText: /Wait for approval|Learn guitar|Start next month/ });
  check(await held.count() === 3 && await held.locator(':checked').count() === 0, 'held and future work are offered without consuming time');
  check(/Waiting/.test(await held.nth(0).innerText()) && /Someday/.test(await held.nth(1).innerText())
    && /2099/.test(await held.nth(2).innerText()), 'each held task explains why it starts unchecked');
  await held.first().getByRole('checkbox').check();
  check(await placedRows.count() === 3, 'explicit selection can still reserve time for waiting work');
  await held.first().getByRole('checkbox').uncheck();
  check(await placedRows.count() === 2, 'two eligible tasks are placed');
  const placedText = await p.locator('dialog[open] [data-testid=draft-blocks]').innerText();
  check(placedText.includes('Write design spec') && placedText.includes('Review pull request'), 'placed rows show both tasks');
  check(placedText.includes('Team sync'), 'fixed meeting anchor is shown');

  const tooLongRow = p.locator('dialog[open] [data-testid=draft-tasks] [data-reason=too-long]');
  check(await tooLongRow.count() === 1, 'the task row gives the too-long reason');
  check((await tooLongRow.innerText()).includes('Marathon refactor'), 'too-long row names the task');

  const estimate = p.getByRole('spinbutton', { name: 'Estimate in minutes for Answer mail' });
  await estimate.pressSequentially('45');
  check(await estimate.count() === 1 && await estimate.inputValue() === '45', 'entering the first digit keeps the estimate editable');
  check(await placedRows.count() === 3, 'the new estimate updates the preview');
  await estimate.fill('');
  check(await placedRows.count() === 2, 'clearing the estimate removes the proposed block');

  // Cancel writes nothing
  await p.locator('dialog[open]').getByRole('button', { name: 'Cancel', exact: true }).click();
  await p.waitForTimeout(1000);
  check(JSON.stringify((await api.get(key)).value) === JSON.stringify(before), 'Cancel writes nothing');

  // Apply adds a revision column with linked blocks
  await openDraft();
  await p.locator('dialog[open] button.btn.primary').click();
  await p.getByText('Write design spec').first().waitFor();
  await p.waitForTimeout(1000);

  const afterApply = (await api.get(key)).value;
  check(afterApply.columns.length === 2, 'Apply adds a revision column');
  const activeBlocks = afterApply.columns.at(-1).blocks;
  const linked = activeBlocks.filter((blk) => blk.task?.id === 'draft-t1' || blk.task?.id === 'draft-t2');
  check(linked.length === 2, 'revision column contains linked blocks for placed tasks');

  // Undo restores the original single column
  const toastUndo = p.getByRole('button', { name: 'Undo', exact: true });
  await toastUndo.click();
  await p.getByRole('button', { name: 'Undo revision', exact: true }).waitFor({ state: 'hidden' });
  const afterUndo = (await api.get(key)).value;
  check(afterUndo.columns.length === 1, 'Undo restores original column count');
  check(afterUndo.columns[0].blocks.length === 1 && afterUndo.columns[0].blocks[0].label === 'Team sync', 'Undo restores original blocks');

  await openDraft();
  await p.locator('dialog[open] button.btn.primary').click();
  await toastUndo.waitFor();
  const drafted = (await api.get(key)).value;
  const later = { from: 600, closedAt: null, blocks: [{ id: 'later', start: 600, end: 645, label: 'Later revision', kind: 'deep', note: '' }] };
  const changed = await api.put(key, {
    ...drafted,
    columns: [drafted.columns[0], { ...drafted.columns[1], closedAt: later.from }, later],
  });
  await toastUndo.click();
  await p.getByText('The draft revision is no longer available to undo.', { exact: true }).waitFor();
  const afterLateUndo = await api.get(key);
  check(afterLateUndo.version === changed.version, 'draft Undo does not write over a later revision');
  check(afterLateUndo.value.columns.at(-1).blocks[0].id === 'later', 'later revision stays active');
} finally {
  await b.close();
  s.stop();
}
