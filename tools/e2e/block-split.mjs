// Splitting a freeform time block in the Day block editor produces two adjacent blocks, preserves id + task link on the first, supports undo, and is unavailable for calendar/repeat/short blocks.
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';

const s = await startServer(), api = await demoAccount(client(s.url), { lang: 'en' }), b = await launch();
const c = await b.newContext({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce' });
await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
const p = await c.newPage();
const check = (ok, label) => { if (!ok) throw Error('FAIL ' + label); console.log('PASS ' + label); };
const target = new Date(); target.setHours(12, 0, 0, 0); target.setDate(target.getDate() + 14);
const dateStr = iso(target);
const key = 'day:' + dateStr;

async function waitForBlocks(predicate, label) {
  for (let i = 0; i < 60; i++) {
    const blocks = (await api.get(key)).value.columns.at(-1).blocks;
    if (predicate(blocks)) return blocks;
    await p.waitForTimeout(100);
  }
  throw Error('FAIL timeout waiting for: ' + label);
}

try {
  const settings = (await api.get('settings')).value;
  await api.put('settings', { ...settings, wholeDay: false, startHour: 8, endHour: 18, schedule: [] });
  const base = (await api.get(key)).value ?? {};
  const freeBlock = {
    id: 'blk-free', start: 540, end: 660, label: 'Deep work', note: 'Draft architecture', kind: 'deep', subject: 'Core',
    task: { id: 'task-split-1', list: 'day', day: dateStr }, taskLabel: 'Deep work',
  };
  const calBlock = {
    id: 'blk-cal', start: 780, end: 900, label: 'Calendar sync', note: '', kind: 'meeting',
    source: { calendar: 'work', uid: 'ev-split-1', date: dateStr, start: 780, end: 900 },
  };
  const repBlock = {
    id: 'blk-rep', start: 900, end: 960, label: 'Daily standup', note: '', kind: 'shallow', repeatId: 'rep-split-1',
  };
  const shortBlock = {
    id: 'blk-short', start: 960, end: 975, label: 'Quick check', note: '', kind: 'shallow',
  };
  await api.put(key, {
    ...base,
    tasks: [...(base.tasks ?? []), { id: 'task-split-1', text: 'Deep work', done: false }],
    columns: [{ from: null, closedAt: null, blocks: [freeBlock, calBlock, repBlock, shortBlock] }],
  });

  await p.goto(`${s.url}/day/${dateStr}`);
  await p.locator('.col.active .block', { hasText: 'Deep work' }).first().waitFor();

  // 1. Split 09:00-11:00 at default midpoint 10:00
  await p.locator('.col.active .block', { hasText: 'Deep work' }).first().click();
  await p.locator('dialog[open] #be-split-at').waitFor();
  check(await p.locator('dialog[open] #be-split-at').inputValue() === '600', 'split time defaults to midpoint 10:00');
  await p.locator('dialog[open]').getByRole('button', { name: 'Split', exact: true }).click();
  await p.locator('dialog[open]').waitFor({ state: 'detached' });

  const afterSplit = await waitForBlocks(
    (bs) => bs.filter((x) => x.label === 'Deep work').length === 2,
    'two Deep work blocks persisted',
  );
  const parts = afterSplit.filter((x) => x.label === 'Deep work').sort((a, z) => a.start - z.start);
  check(parts.length === 2 && parts[0].start === 540 && parts[0].end === 600 && parts[1].start === 600 && parts[1].end === 660, 'split produces [09:00,10:00) and [10:00,11:00)');
  check(parts[0].id === 'blk-free' && parts[0].task?.id === 'task-split-1', 'first block keeps original id and task link');
  check(parts[1].id !== 'blk-free' && !parts[1].task && !parts[1].source, 'second block gets new id and no task/source link');
  check(parts[1].kind === 'deep' && parts[1].note === 'Draft architecture' && parts[1].subject === 'Core', 'second block preserves kind, note, and subject');

  // 2. Undo restores original single block
  await p.getByRole('button', { name: 'Undo', exact: true }).click();
  const afterUndo = await waitForBlocks(
    (bs) => bs.filter((x) => x.label === 'Deep work').length === 1 && bs.find((x) => x.id === 'blk-free')?.end === 660,
    'undo restores original block',
  );
  check(afterUndo.find((x) => x.id === 'blk-free')?.end === 660, 'undo merges back to 09:00-11:00');

  // 3. Split at a non-midpoint chosen time (09:30)
  await p.locator('.col.active .block', { hasText: 'Deep work' }).first().click();
  await p.locator('dialog[open] #be-split-at').selectOption('570');
  await p.locator('dialog[open]').getByRole('button', { name: 'Split', exact: true }).click();
  await p.locator('dialog[open]').waitFor({ state: 'detached' });
  const afterCustom = await waitForBlocks(
    (bs) => bs.filter((x) => x.label === 'Deep work').length === 2,
    'custom split persisted',
  );
  const customParts = afterCustom.filter((x) => x.label === 'Deep work').sort((a, z) => a.start - z.start);
  check(customParts[0].start === 540 && customParts[0].end === 570 && customParts[1].start === 570 && customParts[1].end === 660, 'split at chosen time 09:30 produces [09:00,09:30) and [09:30,11:00)');

  // 4. Split unavailable for calendar-materialized (b.source), repeat-generated, and <30m blocks
  for (const [label, desc] of [
    ['Calendar sync', 'calendar-materialized block'],
    ['Daily standup', 'repeat-generated block'],
    ['Quick check', 'short (<2 steps) block'],
  ]) {
    await p.locator('.col.active .block', { hasText: label }).first().click();
    await p.locator('dialog[open] #be-label').waitFor();
    const hasSplit = await p.locator('dialog[open] #be-split-at').count();
    check(hasSplit === 0, `split unavailable for ${desc}`);
    await p.keyboard.press('Escape');
    await p.locator('dialog[open]').waitFor({ state: 'detached' });
  }
} finally { await b.close(); s.stop(); }
