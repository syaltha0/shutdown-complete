import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({ entryPoints: ['client/src/lib/scheduleDraft.ts'], bundle: true, platform: 'node', format: 'esm', write: false });
globalThis.document ??= { documentElement: {} };
const { planScheduleDraft, applyScheduleDraft, collectEligibleDraftTasks, draftRevisionPoint, openingTasks, tasksThatFit, draftTaskBlock } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));

const date = '2026-12-14';
// closing 17:00 (setup done, end hour 17)
const settings = { startHour: 9, endHour: 17, wholeDay: false, setupDone: true, interruptionReserve: 0, appointmentBuffer: 0 };
const task = (id, estimate, extra = {}) => ({ id, text: `Task ${id}`, done: false, estimate, created: `2026-12-01T00:00:0${id.length}Z`, ...extra });
const ref = (t) => ({ task: t, list: 'inbox' });
const block = (id, start, end, extra = {}) => ({ id, start, end, label: id, note: '', kind: 'shallow', ...extra });
const plan = (over = {}) => planScheduleDraft({ date, from: 540, blocks: [], tasks: [], settings, ...over });
const overlaps = (a, b) => a.start < b.end && b.start < a.end;

test('single-opening choices respect the clock, grid and last prerequisite finish', () => {
  const items = [
    task('pre', 15), task('after', 15, { after: ['pre'] }), task('other', 16, { priority: 1 }),
    task('held', 15, { waiting: true }), task('someday', 15, { someday: true }),
    task('future', 15, { start: '2027-01-01' }), task('blocked', 15, { after: ['held'] }),
    task('completed', 15, { done: true }), task('missing'), task('blank', 15, { text: '  ' }),
  ];
  const anchors = [block('a', 510, 525, { task: { id: 'pre', list: 'inbox' } }),
    block('b', 645, 661, { task: { id: 'pre', list: 'inbox' } })];
  const choices = openingTasks(date, items.map(ref), items, anchors);
  const fit = (start, end, now) => tasksThatFit(choices, { start, end }, now).map(x => [x.ref.task.id, x.start, x.end]);
  assert.deepEqual(fit(540, 585, 541), [['other', 555, 585]]);
  assert.deepEqual(fit(540, 585, 556), []);
  assert.deepEqual(fit(540, 585, 585), []);
  assert.deepEqual(fit(675, 705), [['other', 675, 705], ['after', 675, 690]]);
  const item = task('day', 45, { tags: ['Design'] });
  const drafted = draftTaskBlock({ task: item, list: 'day' }, date, 600, 645);
  assert.deepEqual([drafted.kind, drafted.subject, drafted.taskLabel], ['deep', 'Design', item.text]);
  assert.deepEqual(drafted.task, { id: 'day', list: 'day', day: date });
});

test('a repeating task that is on the day is drafted once, from the day', () => {
  const own = task('water', 30, { due: date, repeat: { every: 1, unit: 'day' } });
  const copy = task('copy', 30, { due: date, plannedRepeat: { id: 'water', due: date, doneCount: 0 } });
  const refs = (dayTasks, picked = []) => collectEligibleDraftTasks(date, dayTasks, [own], [], picked).eligible.map((x) => [x.task.id, x.list]);
  assert.deepEqual(refs([copy]), [['copy', 'day']]);
  assert.deepEqual(refs([copy], ['water']), [['copy', 'day']]);
  assert.deepEqual(refs([]), [['water', 'inbox']]);
});

test('orders by priority, then due date, then longer first', () => {
  const p = plan({ tasks: [ref(task('low', 30, { priority: 9 })), ref(task('high', 30, { priority: 1 })), ref(task('mid-late', 30, { priority: 5, due: '2026-12-20' })), ref(task('mid-soon', 30, { priority: 5, due: '2026-12-15' }))] });
  assert.deepEqual(p.placed.map((x) => x.task.id), ['high', 'mid-soon', 'mid-late', 'low']);
  assert.equal(p.placed[0].start, 540);
});

test('never overlaps fixed blocks or buffered calendar events', () => {
  const fixed = block('meeting', 600, 660, { kind: 'meeting' });
  const events = [{ start: 720, end: 780, allDay: false, status: 'confirmed', uid: 'e1' }];
  const p = plan({ blocks: [fixed], events, tasks: [ref(task('a', 60)), ref(task('b', 60)), ref(task('c', 60))], settings: { ...settings, appointmentBuffer: 15 } });
  for (const x of p.placed) {
    assert.ok(!overlaps(x, fixed), `${x.task.id} overlaps the meeting`);
    assert.ok(!overlaps(x, { start: 705, end: 795 }), `${x.task.id} overlaps the buffered event`);
  }
  assert.equal(p.placed.length, 3);
});

test('reports a task without an estimate', () => {
  const p = plan({ tasks: [ref(task('none', undefined))] });
  assert.equal(p.unplaced[0].reason, 'no-estimate');
});

test('reports a task blocked by an unselected open prerequisite', () => {
  const pre = task('pre', 30);
  const p = plan({ tasks: [ref(task('dep', 30, { after: ['pre'] }))], allTasks: [pre, task('dep', 30, { after: ['pre'] })] });
  assert.equal(p.unplaced[0].reason, 'blocked');
});

test('places a selected prerequisite before its dependent', () => {
  const pre = task('pre', 60, { priority: 9 }), dep = task('dep', 30, { priority: 1, after: ['pre'] });
  const p = plan({ tasks: [ref(dep), ref(pre)] });
  const a = p.placed.find((x) => x.task.id === 'pre'), b = p.placed.find((x) => x.task.id === 'dep');
  assert.ok(a && b && b.start >= a.end);
});

test('each newly eligible task competes with the existing queue and stable ties keep arrival order', () => {
  const pre = task('pre', 15, { priority: 1 });
  const released = task('new', 15, { priority: 1, after: ['pre'] });
  // Different IDs with canonically equivalent spellings compare equal in the locale.
  const waiting = task('é', 15, { priority: 5, created: pre.created });
  const tied = task('e\u0301', 15, { priority: 5, created: pre.created, after: ['pre'] });
  const tail = task('last', 15, { priority: 9 });
  const p = plan({ tasks: [tied, waiting, tail, released, pre].map(ref) });
  assert.deepEqual(p.placed.map(x => x.task.id), [pre.id, released.id, waiting.id, tied.id, tail.id]);
});

test('eligibility includes chains with eligible or picked prerequisites and excludes chains with unavailable prerequisites', () => {
  const pre = task('pre', 30);
  const mid = task('mid', 30, { due: date, after: ['pre'] });
  const last = task('last', 30, { due: date, after: ['mid'] });
  const inbox = [last, mid, pre];
  assert.deepEqual(collectEligibleDraftTasks(date, [], inbox, []).eligible, []);
  const { eligible, allTasks } = collectEligibleDraftTasks(date, [], inbox, [], ['pre']);
  assert.deepEqual(plan({ tasks: eligible, allTasks }).placed.map((x) => x.task.id), ['pre', 'mid', 'last']);
});

test('eligibility resolves a reversed chain without reordering it or releasing cycles', () => {
  const chain = Array.from({ length: 5000 }, (_, i) =>
    task(String(i), 15, { due: date, after: i ? [String(i - 1), String(i - 1)] : [] })).reverse();
  const rest = [
    task('loop', 15, { due: date, after: ['cycle'] }),
    task('cycle', 15, { due: date, after: ['loop'] }),
    task('waiting', 15, { due: date, after: ['loop', '0'] }),
    task('both', 15, { due: date, after: ['1', '4999', 'missing'] }),
  ];
  const { eligible } = collectEligibleDraftTasks(date, [], [...chain, ...rest], []);
  assert.deepEqual(eligible.map(ref => ref.task.id), [...chain.map(t => t.id), 'both']);
});

test('a retained prerequisite block allows an unselected prerequisite and sets the earliest start', () => {
  const pre = task('pre', 30);
  const dep = task('dep', 30, { due: date, after: ['pre'] });
  const linked = block('pre-block', 661, 691, { task: { id: pre.id, list: 'inbox' } });
  const matchingLabel = { ...linked, task: undefined, label: pre.text };
  for (const retained of [linked, matchingLabel]) {
    const { eligible, allTasks } = collectEligibleDraftTasks(date, [], [pre, dep], [retained]);
    assert.deepEqual(eligible.map(({ task }) => task.id), ['dep']);
    const p = plan({ blocks: [retained], tasks: eligible, allTasks });
    assert.deepEqual(p.unplaced, []);
    assert.equal(p.placed[0].start, 705);
  }
  const dropped = plan({ blocks: [linked], tasks: [ref(dep)], allTasks: [pre, dep], options: { keepExisting: false } });
  assert.equal(dropped.unplaced[0].reason, 'blocked');
});

test('a dependent whose prerequisite does not fit is reported', () => {
  const pre = task('pre', 600), dep = task('dep', 30, { after: ['pre'] });
  const p = plan({ tasks: [ref(pre), ref(dep)] });
  assert.equal(p.unplaced.find((x) => x.task.id === 'dep')?.reason, 'prereq-unplaced');
});

test('a task longer than every gap is too long', () => {
  const p = plan({ blocks: [block('m1', 600, 660, { kind: 'meeting' }), block('m2', 720, 780, { kind: 'meeting' })], tasks: [ref(task('big', 400))] });
  const u = p.unplaced[0];
  assert.equal(u.reason, 'too-long');
});

test('splitting is opt-in and dependents wait for the last linked part', () => {
  const input = {
    dayEnd: 780, blocks: [block('meeting', 630, 690)],
    tasks: [{ task: task('report', 135, { tags: ['research'] }), list: 'day', day: date },
      ref(task('send', 15, { after: ['report'] }))],
  };
  const original = plan(input);
  assert.deepEqual(original.openings, [{ start: 540, end: 630 }, { start: 690, end: 780 }]);
  assert.equal(original.placed.length, 0);
  assert.equal(original.unplaced[0].splitCount, 2);
  const split = plan({ ...input, options: { splitTaskIds: new Set(['report']) } });
  assert.deepEqual(split.openings, [{ start: 750, end: 780 }]);
  assert.deepEqual(split.placed.map(x => [x.task.id, x.start, x.end]), [
    ['report', 540, 630], ['report', 690, 735], ['send', 735, 750],
  ]);
  const parts = split.placed.slice(0, 2);
  assert.notEqual(parts[0].block.id, parts[1].block.id);
  for (const { block } of parts) {
    assert.deepEqual(block.task, { id: 'report', list: 'day', day: date });
    assert.equal(block.taskLabel, block.label);
    assert.equal(block.subject, 'research');
  }
});

test('keep a task whole if possible and use the fewest useful gaps otherwise', () => {
  const input = { blocks: [block('a', 570, 600), block('b', 660, 690)], dayEnd: 765,
    options: { splitTaskIds: new Set(['work']) } };
  const work = minutes => plan({ ...input, tasks: [ref(task('work', minutes))] }).placed;
  assert.deepEqual(work(75).map(p => p.start), [690]);
  assert.deepEqual(work(120).map(p => [p.start, p.duration]), [[600, 60], [690, 60]]);
  assert.deepEqual(work(165).map(p => p.duration), [30, 60, 75]);
  assert.deepEqual(work(90).map(p => p.start), [540, 600], 'prefer an earlier finish over a larger gap later');
});

test('leave at least 30 minutes for each part and never consume gaps for a partial fit', () => {
  const input = { dayEnd: 675, blocks: [block('m', 600, 630)], options: { splitTaskIds: new Set(['work']) } };
  const p = plan({ ...input, tasks: [ref(task('work', 73))] });
  assert.deepEqual(p.placed.map(x => [x.duration, x.kind]), [[45, 'deep'], [30, 'shallow']]);
  const failed = plan({ ...input, dayEnd: 645, tasks: [ref(task('work', 75)), ref(task('small', 60))] });
  assert.equal(failed.unplaced[0].splitCount, undefined);
  assert.deepEqual(failed.placed.map(x => x.task.id), ['small']);
});

test('split work respects prerequisite bounds, calendar buffers and the reserve', () => {
  const input = {
    settings: { ...settings, appointmentBuffer: 15, interruptionReserve: 10 },
    tasks: [ref(task('work', 180, { after: ['pre'] })), ref(task('pre', 60))],
    events: [{ start: 720, end: 810, allDay: false, status: 'confirmed', uid: 'e1' }],
    options: { splitTaskIds: new Set(['work']) },
  };
  const p = plan(input);
  assert.deepEqual(p.placed.map(x => [x.start, x.end]), [[540, 600], [600, 705], [825, 900]]);
  assert.deepEqual(p.openings, [{ start: 900, end: 960 }], 'openings do not include reserve or unusable trailing minutes');
  assert.equal(plan({ ...input, tasks: [ref(task('work', 285, { after: ['pre'] })), input.tasks[1]] }).unplaced[0].reason, 'too-long');
});

test('split choices match exhaustive gap subsets for minimum parts and earliest finish', () => {
  // All five-gap calendars with openings from 15 to 60 minutes, separated by 15-minute meetings.
  for (let pattern = 0; pattern < 4 ** 5; pattern++) {
    let dayEnd = 540;
    const blocks = [];
    const gaps = Array.from({ length: 5 }, (_, i) => {
      const start = dayEnd;
      const length = 15 * (1 + Math.floor(pattern / 4 ** i) % 4);
      dayEnd += length;
      if (i < 4) {
        blocks.push(block('meeting-' + i, dayEnd, dayEnd + 15));
        dayEnd += 15;
      }
      return { start, length };
    });
    const subsets = Array.from({ length: 31 }, (_, mask) => gaps.filter((_, i) => (mask + 1) & (1 << i)));
    for (let estimate = 15; estimate <= 315; estimate += 15) {
      let count = Infinity, finish = Infinity;
      for (const subset of subsets) {
        const min = subset.length === 1 ? 15 : 30;
        if (subset.length * min > estimate || subset.some(gap => gap.length < min)) continue;
        const total = subset.reduce((sum, gap) => sum + gap.length, 0);
        if (total < estimate) continue;
        const last = subset.at(-1);
        const end = last.start + Math.max(min, estimate - (total - last.length));
        if (subset.length < count || (subset.length === count && end < finish)) {
          count = subset.length;
          finish = end;
        }
      }
      const p = plan({ dayEnd, blocks, tasks: [ref(task('work', estimate))], options: { splitTaskIds: new Set(['work']) } });
      const label = `gaps ${gaps.map(g => g.length)}, estimate ${estimate}`;
      assert.equal(p.placed.length, count === Infinity ? 0 : count, label);
      assert.equal(p.finish, finish === Infinity ? null : finish, label);
      if (p.placed.length) assert.equal(p.placed.reduce((sum, part) => sum + part.duration, 0), estimate, label);
    }
  }
});

test('after closing time nothing is placed', () => {
  const from = draftRevisionPoint(date, date, 1021, { from: null }, settings);
  const p = plan({ from, tasks: [ref(task('late', 15))] });
  assert.deepEqual(p.openings, []);
  assert.equal(p.placed.length, 0);
  assert.equal(p.unplaced[0].reason, 'past-closing');
});

test("today's draft starts at or after now and works around buffered calendar events", () => {
  const from = draftRevisionPoint(date, date, 622, { from: null }, settings);
  const p = plan({
    from,
    events: [{ start: 645, end: 675, allDay: false }],
    tasks: [ref(task('next', 15))],
    settings: { ...settings, appointmentBuffer: 15 },
  });
  assert.equal(p.windowStart, 630);
  assert.equal(p.placed[0].start, 690);
});

test('a task already on the plan is not scheduled again', () => {
  const p = plan({ blocks: [block('b1', 900, 930, { task: { id: 'dup', list: 'inbox' } })], tasks: [ref(task('dup', 30))] });
  assert.equal(p.unplaced[0].reason, 'already-scheduled');
});

test('the interruption reserve trims the end of the window', () => {
  const p = plan({ settings: { ...settings, interruptionReserve: 20 } });
  assert.ok(p.reserveMinutes > 0);
  assert.equal(p.windowEnd, 1020 - p.reserveMinutes);
  assert.equal(plan({ settings: { ...settings, interruptionReserve: 20 }, options: { applyReserve: false } }).windowEnd, 1020);
});

test('keepExisting false keeps only meetings and calendar blocks as anchors', () => {
  const blocks = [block('soft', 540, 600), block('meet', 600, 660, { kind: 'meeting' })];
  const kept = plan({ blocks, options: { keepExisting: false } }).fixed.map((b) => b.id);
  assert.deepEqual(kept, ['meet']);
  assert.deepEqual(plan({ blocks }).fixed.map((b) => b.id).sort(), ['meet', 'soft']);
});

test('the deep threshold decides the block kind', () => {
  const p = plan({ tasks: [ref(task('long', 60)), ref(task('short', 30))] });
  assert.equal(p.placed.find((x) => x.task.id === 'long').kind, 'deep');
  assert.equal(p.placed.find((x) => x.task.id === 'short').kind, 'shallow');
  assert.equal(plan({ tasks: [ref(task('long', 60))], options: { deepThreshold: 90 } }).placed[0].kind, 'shallow');
});

test('applying closes the active column at the revision time and adds one new column', () => {
  const day = { columns: [{ from: null, closedAt: null, blocks: [block('early', 480, 510)] }], tasks: [], notes: '', metrics: {}, shutdown: { done: false, at: null, steps: {} } };
  const p = plan({ blocks: day.columns[0].blocks, tasks: [ref(task('a', 30))] });
  const next = applyScheduleDraft(day, p, 540);
  assert.equal(next.columns.length, 2);
  assert.equal(next.columns[0].closedAt, 540);
  assert.equal(next.columns[1].from, 540);
  assert.ok(next.columns[1].blocks.some((b) => b.task?.id === 'a'));
  const full = { ...day, columns: Array.from({ length: 4 }, (_, i) => ({ from: i ? 500 + i : null, closedAt: i < 3 ? 501 + i : null, blocks: [] })) };
  assert.equal(applyScheduleDraft(full, p, 540), full, 'no-op at the column limit');
  assert.equal(applyScheduleDraft(day, plan(), 540), day, 'no-op when nothing is placed');
});

test('draftRevisionPoint computes today (snapped, >= floor+15) and later days (day start or from+15)', () => {
  // Today, fresh column: snaps 10:22 (622) up to 10:30 (630)
  assert.equal(draftRevisionPoint('2026-12-14', '2026-12-14', 622, { from: null }, settings), 630);
  // Today, before startHour: clamped to r0 + 15 (9:15 = 555)
  assert.equal(draftRevisionPoint('2026-12-14', '2026-12-14', 480, { from: null }, settings), 555);
  // Today, existing revision column from 660: not before 660 + 15 = 675
  assert.equal(draftRevisionPoint('2026-12-14', '2026-12-14', 665, { from: 660 }, settings), 675);
  // Today, past endHour: stays past closing.
  assert.equal(draftRevisionPoint('2026-12-14', '2026-12-14', 1100, { from: null }, settings), 1110);
  // Later day, fresh column: starts at day start (9:00 = 540)
  assert.equal(draftRevisionPoint('2026-12-15', '2026-12-14', 622, { from: null }, settings), 540);
  // Later day, already revised column from 600: 600 + 15 = 615
  assert.equal(draftRevisionPoint('2026-12-15', '2026-12-14', 622, { from: 600 }, settings), 615);
  // Whole day: later day starts at 0
  assert.equal(draftRevisionPoint('2026-12-15', '2026-12-14', 622, { from: null }, { ...settings, wholeDay: true }), 0);
});

test('materialized calendar block preserves appointment buffer and overlapping buffers count once', () => {
  const mat = block('Standup', 600, 660, { source: { calendar: 'work', uid: 'ev1', date: '2026-12-14' } });
  const p = plan({
    blocks: [mat],
    events: [
      { cal: 'work', uid: 'ev1', start: 600, end: 660 },
      { cal: 'work', uid: 'ev2', start: 660, end: 720 },
    ],
    tasks: [ref(task('a', 60))],
    settings: { ...settings, appointmentBuffer: 15 },
  });
  // 09:00-09:45 is 45m (too short for 60m); 09:45-11:15 (mat+buf) overlaps 10:45-12:15 (ev2+buf) -> free at 12:15 (735)
  assert.equal(p.placed.length, 1);
  assert.equal(p.placed[0].start, 735);
  assert.equal(p.placed[0].end, 795);
});
