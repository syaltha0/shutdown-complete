import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const result = await build({ entryPoints: ['client/src/lib/repeat.ts'], bundle: true, platform: 'node', format: 'esm', write: false });
globalThis.document = { documentElement: {} };
const { placeRepeats, isExcepted, repeatPreview, repeatFromBlock, changeFrequency } = await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'));
const nextRepeatDates = (...args) => repeatPreview(...args).dates;
const r = { id: 'math', label: 'Math', note: '', kind: 'deep', start: 600, end: 660, days: [0,1,2,3,4,5,6], since: '2099-11-16' };
const day = () => ({ columns: [{ from: 0, blocks: [] }] });
const ex = { id: 'holiday', from: '2099-11-16', to: '2099-11-20', label: 'Holiday', applies: 'all' };
test('inclusive boundaries, outside range and selected/all', () => {
 for (const d of ['2099-11-16','2099-11-18','2099-11-20']) assert.equal(isExcepted([ex],d,r.id),true);
 for (const d of ['2099-11-15','2099-11-21']) assert.equal(isExcepted([ex],d,r.id),false);
 assert.equal(isExcepted([{...ex,applies:['other']}],ex.from,r.id),false);
 assert.equal(placeRepeats(day(),ex.from,[r],[ex]),null);
 assert.equal(placeRepeats(day(),ex.from,[r],[{...ex,applies:['other']}]).columns[0].blocks.length,1);
});
test('future placed blocks return after removal; past days untouched', () => {
 const placed = placeRepeats(day(),ex.from,[r]);
 const removed = placeRepeats(placed,ex.from,[r],[ex]);
 assert.equal(removed.columns[0].blocks.length,0);
 assert.equal(placeRepeats(removed,ex.from,[r],[]).columns[0].blocks.length,1);
 assert.equal(placeRepeats(placed,'2000-01-01',[r],[{...ex,from:'1999-01-01',to:'2001-01-01'}]),null);
});
test('A/B week remains anchored through exceptions', () => {
 const ab = {...r,every:2};
 assert.equal(placeRepeats(day(),'2099-11-16',[ab],[ex]),null);
 assert.equal(placeRepeats(day(),'2099-11-23',[ab]),null);
 assert.equal(placeRepeats(day(),'2099-11-30',[ab]).columns[0].blocks.length,1);
});

test('repeat previews agree with placement across New Year and exclude the current block', () => {
  const start = '2099-12-28';
  const exceptions = [
    { ...ex, from: '2100-01-11', to: '2100-01-15', applies: ['math'] },
    { ...ex, from: '2100-02-01', to: '2100-02-28', applies: ['other'] },
  ];
  for (const every of [1, 2]) for (const days of [[0], [0, 2, 4], [5, 6]]) {
    const rule = { ...r, since: start, days, every };
    const actual = [];
    for (let offset = 1; offset < 80 && actual.length < 3; offset++) {
      const d = new Date(start + 'T12:00:00Z');
      d.setUTCDate(d.getUTCDate() + offset);
      const date = d.toISOString().slice(0, 10);
      if (placeRepeats(day(), date, [rule], exceptions)) actual.push(date);
    }
    assert.deepEqual(nextRepeatDates(rule, start, exceptions), actual);
  }
});

test('a new alternating rule skips a long break without shifting the cycle', () => {
  const rule = repeatFromBlock(r, [0], '2027-01-04', 2);
  assert.equal(rule.every, 2);
  assert.deepEqual(nextRepeatDates(rule, '2027-01-04', [{ ...ex, from: '2027-01-18', to: '2027-01-31' }]),
    ['2027-02-01', '2027-02-15', '2027-03-01']);
  assert.deepEqual(nextRepeatDates({ ...rule, days: [] }, '2027-01-04', []), []);
  assert.deepEqual(nextRepeatDates({ ...rule, days: [-1, 7], every: 999999 }, '2027-01-04', []), []);
  assert.equal(repeatPreview(rule, '2027-01-04', [{ ...ex, from: '2027-01-11', to: '2027-01-17' }]).skipped, undefined);
  assert.deepEqual(repeatPreview(rule, '2027-01-04', [{ ...ex, from: '2027-01-15', to: '2027-01-21' }]).skipped,
    { date: '2027-01-18', label: 'Holiday' });
  assert.deepEqual(nextRepeatDates(rule, '2027-01-04', [{ ...ex, from: '2027-01-05', to: '2029-01-01' }]),
    ['2029-01-15', '2029-01-29', '2029-02-12']);
});

test('a deliberate single-day deletion remains deleted', () => {
 const second = {...r,id:'second'};
 const placed = placeRepeats({...day(),repeats:['second']},ex.from,[r,second]);
 const removed = placeRepeats(placed,ex.from,[r,second],[ex]);
 const restored = placeRepeats(removed,ex.from,[r,second]);
 assert.deepEqual(restored.columns[0].blocks.map(b=>b.repeatId),['math']);
});

test('every weekday combination agrees with actual placement around leap day and overlapping exceptions', () => {
  const start = '2096-02-19';
  const exceptions = [
    { ...ex, from: '2096-02-28', to: '2096-03-03' },
    { ...ex, from: '2096-03-02', to: '2096-03-09', applies: ['math'] },
  ];
  const days = Array.from({ length: 80 }, (_, i) => new Date(Date.UTC(2096, 1, 20 + i)).toISOString().slice(0, 10));
  for (let mask = 1; mask < 128; mask++) {
    for (const every of [1, 2]) {
      const rule = { ...r, since: '2096-02-01', days: r.days.filter(i => mask & (1 << i)), every };
      const actual = [];
      for (const date of days) {
        if (placeRepeats(day(), date, [rule], exceptions)) actual.push(date);
        if (actual.length === 3) break;
      }
      assert.deepEqual(nextRepeatDates(rule, start, exceptions), actual, JSON.stringify({ mask, every }));
    }
  }
});

test('the last date is inclusive in both previews and placement, including alternate weeks', () => {
  const rule = { ...r, days: [0], since: '2099-11-16', every: 2, until: '2099-12-14' };
  assert.deepEqual(nextRepeatDates(rule, rule.since), ['2099-11-30', '2099-12-14']);
  assert.equal(placeRepeats(day(), rule.until, [rule]).columns[0].blocks.length, 1);
  assert.equal(placeRepeats(day(), '2099-12-28', [rule]), null);
  assert.deepEqual(nextRepeatDates(rule, rule.until), []);
  const holiday = { ...ex, from: '2099-12-14', to: '2099-12-30' };
  assert.deepEqual(repeatPreview(rule, '2099-12-01', [holiday]), {
    dates: [], skipped: { date: '2099-12-14', label: 'Holiday' },
  });
  assert.deepEqual(repeatPreview(rule, rule.until, [holiday]), { dates: [] });
});

test('shortening a series only retires untouched future copies and can be reversed', () => {
  const date = '2099-12-28';
  const earlyEnd = { ...r, until: '2099-12-14' };
  const placed = placeRepeats(day(), date, [r]);
  const ended = placeRepeats(placed, date, [earlyEnd]);
  assert.deepEqual(ended.columns[0].blocks, []);
  assert.deepEqual(ended.repeats, []);
  assert.deepEqual(placeRepeats(ended, date, [r]), placed);
  const manual = structuredClone(placed);
  manual.columns[0].blocks[0].note = 'Keep this one';
  assert.equal(placeRepeats(manual, date, [earlyEnd]), null);
  const removed = { ...day(), repeats: [r.id] };
  assert.equal(placeRepeats(removed, date, [earlyEnd]), null);
  assert.equal(placeRepeats(removed, date, [r]), null);
  assert.equal(placeRepeats(placed, '2001-01-01', [{ ...earlyEnd, until: '2000-12-31' }]), null);
});

test('a new frequency keeps the weeks before the edited day and still comes on that day', () => {
  const rule = { ...r, days: [0], since: '2099-11-16' };
  const comes = (x, date) => !!placeRepeats(day(), date, [x]);
  // two weeks in: the start stays, the week between is off
  const even = changeFrequency(rule, 2, '2099-11-30');
  assert.equal(even.since, rule.since);
  assert.deepEqual(['2099-11-16', '2099-11-23', '2099-11-30'].map(d => comes(even, d)), [true, false, true]);
  // three weeks in: the cycle shifts by one week, not to the edited day
  const odd = changeFrequency(rule, 2, '2099-12-07');
  assert.deepEqual(['2099-11-23', '2099-11-30', '2099-12-07'].map(d => comes(odd, d)), [true, false, true]);
  // back to every week leaves no gap
  assert(comes(changeFrequency(even, 1, '2099-11-30'), '2099-11-23'));
  assert.equal(changeFrequency(rule, 1, '2099-12-07'), rule);
  // a start late in its week never passes an edited day early in the next one
  const late = changeFrequency({ ...rule, days: [2, 4], since: '2099-11-20' }, 2, '2099-11-25');
  assert.equal(late.since, '2099-11-25');
  assert(comes(late, '2099-11-25'));
});

test('alternating weeks start on Monday across a year boundary and leap day', () => {
  const rule = { ...r, since: '2099-12-31', every: 2 };
  const due = date => Boolean(placeRepeats(day(), date, [rule]));
  assert.equal(due('2100-01-03'), true);
  assert.equal(due('2100-01-04'), false);
  assert.equal(due('2100-01-11'), true);
  const leap = { ...r, since: '2104-02-25', every: 2 };
  assert.ok(placeRepeats(day(), '2104-02-29', [leap]));
  assert.equal(placeRepeats(day(), '2104-03-03', [leap]), null);
});
