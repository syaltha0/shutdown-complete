import { test } from 'node:test';
import assert from 'node:assert/strict';
import { habitStats, cycleHabit, shift, planned } from '../../client/src/lib/habits.ts';
const h = {id:'h',name:'Habit',kind:'check',unit:'',target:null};
const days = Array.from({length:14},(_,i)=>shift('2026-11-02',i));
const doc = (done=false,skip=false)=>({metrics:{h:done},skippedHabits:skip?['h']:[]});
test('legacy daily, skips preserve streak and leave rate denominator',()=>{
 const get=d=>doc(d!=='2026-11-05',d==='2026-11-05');
 assert.deepEqual(habitStats(h,days,get,days.at(-1)),{done:13,total:13,streak:13,rate:1});
 assert.equal(habitStats({...h,frequency:{mode:'daily'}},days,get,days.at(-1)).streak,13);
});
test('selected days ignore unplanned gaps',()=>{
 const stats=habitStats({...h,frequency:{mode:'days',days:[0,2]}},days,d=>doc([0,2].includes((new Date(d+'T12:00Z').getUTCDay()+6)%7)),days.at(-1));
 assert.deepEqual(stats,{done:4,total:4,streak:4,rate:1});
});
test('weekly quota caps work, counts consecutive completed weeks',()=>{
 const weekly={...h,frequency:{mode:'weekly',count:2}};
 assert.deepEqual(habitStats(weekly,days,d=>doc(['02','03','04','09','10'].includes(d.slice(-2))),days.at(-1)),{done:4,total:4,streak:2,rate:1});
 assert.equal(habitStats(weekly,days,d=>doc(d.endsWith('02')),days.at(-1)).streak,0);
});
test('cycle done, skipped, empty preserves unrelated data',()=>{
 let d={metrics:{other:3}};d=cycleHabit(h,d);assert.equal(d.metrics.h,true);
 d=cycleHabit(h,d);assert.deepEqual(d.skippedHabits,['h']);
 d=cycleHabit(h,d);assert.deepEqual(d.skippedHabits,[]);assert.equal(d.metrics.h,false);assert.equal(d.metrics.other,3);
});
test('partial rates and weekly skips preserve completed quotas',()=>{
 const weekly={...h,frequency:{mode:'weekly',count:2}};
 assert.equal(habitStats(weekly,days,d=>doc(d.endsWith('02'),d.endsWith('03')),days.at(-1)).rate,.25);
 const firstWeek=days.slice(0,7);
 assert.equal(habitStats(weekly,firstWeek,d=>doc(['02','04'].includes(d.slice(-2)),d.endsWith('03')),firstWeek.at(-1)).streak,1);
 assert.equal(habitStats(h,firstWeek,d=>doc(d.endsWith('02')),firstWeek.at(-1)).rate,1/7);
});
import { habitHeatmap, habitLongest, habitChain } from '../../client/src/lib/habits.ts';

test('annual heatmap maps Mondays into exactly 52 columns and seven rows', () => {
 const cells=habitHeatmap(h,()=>doc(),'2026-11-17');
 assert.equal(cells.length,364);assert.equal(cells[0].date,'2025-11-24');
 assert.deepEqual([cells[0].week,cells[0].day],[0,0]);
 const today=cells.find(c=>c.date==='2026-11-17');assert.deepEqual([today.week,today.day],[51,1]);
 assert.deepEqual([cells.at(-1).week,cells.at(-1).day],[51,6]);
});
test('annual tones encode weekly progress, skips and future dates remain neutral', () => {
 const weekly={...h,frequency:{mode:'weekly',count:4}};
 for (let count=1;count<=4;count++) {
  const cells=habitHeatmap(weekly,d=>doc(d>='2026-11-09'&&d<shift('2026-11-09',count),d==='2026-11-13'),'2026-11-15');
  assert.equal(cells.find(c=>c.date==='2026-11-09').level,count);
  const skipped=cells.find(c=>c.date==='2026-11-13');assert.equal(skipped.level,0);assert.equal(skipped.state,'skipped');
 }
 const cells=habitHeatmap(h,()=>doc(true),'2026-11-17');
 assert.equal(cells.find(c=>c.date==='2026-11-18').level,0);
 assert.equal(cells.find(c=>c.date==='2026-11-17').level,4);
 const selected=habitHeatmap({...h,frequency:{mode:'days',days:[0]}},()=>doc(true),'2026-11-17');
 assert.equal(selected.find(c=>c.date==='2026-11-17').level,0);
});
test('longest run survives skips and separates completed daily and weekly runs', () => {
 assert.equal(habitLongest(h,days,d=>doc(!['2026-11-05','2026-11-10'].includes(d),d==='2026-11-05'),days.at(-1)),7);
 assert.equal(habitLongest({...h,frequency:{mode:'weekly',count:2}},days,()=>doc(true),days.at(-1)),2);
 assert.equal(habitLongest(h,days,()=>doc(false,true),days.at(-1)),0);
});

test('since excludes past days from totals, streaks and heatmaps',()=>{
 const fresh={...h,since:'2026-11-14'};
 assert.equal(habitStats(fresh,days,()=>doc(),days.at(-1)).total,2);
 assert.equal(habitStats(h,days,()=>doc(),days.at(-1)).total,14);
 assert.equal(planned(fresh,'2026-11-13'),false);
 assert.equal(habitLongest(fresh,days,()=>doc(true),days.at(-1)),2);
 assert.ok(habitHeatmap(fresh,()=>doc(true),days.at(-1)).filter(c=>c.date<fresh.since).every(c=>c.level===0 && c.state==='unavailable'));
 for(const n of [30,90]) assert.equal(habitStats({...h,since:days.at(-1)},Array.from({length:n},(_,i)=>shift(days.at(-1),i-n+1)),()=>doc(),days.at(-1)).total,1);
 const weekly={...fresh,frequency:{mode:'weekly',count:7}};
 assert.equal(habitStats(weekly,days,()=>doc(true),days.at(-1)).total,2);
});

test('weekly tones follow ISO weeks across display columns and skip weeks with no marks', () => {
  const weekly = { ...h, frequency: { mode: 'weekly', count: 4 } };
  for (const start of [0, 6, 1]) {
    let reads = 0;
    const marked = new Set(['2027-01-03', '2027-01-04', '2027-01-05']);
    const cells = habitHeatmap(weekly, d => { reads++; return doc(marked.has(d)); }, '2027-01-05', start);
    assert.deepEqual(cells.filter(c => c.level).map(c => [c.date, c.level]), [
      ['2027-01-03', 1], ['2027-01-04', 2], ['2027-01-05', 2],
    ]);
    assert.ok(reads <= 364 + 2 * 7 * 3, 'only the two marked weeks need quota reads');
  }
});

test('a changed quota splits a week while duplicate dates and future skips add no work', () => {
  const habit = {
    ...h, frequency: { mode: 'weekly', count: 3 },
    ruleHistory: [{ from: days[3], frequency: { mode: 'weekly', count: 2 } }],
  };
  const reads = [];
  const stats = habitStats(habit, [days[1], days[1], days[3], days[4], days[6]], date => {
    reads.push(date);
    return doc([days[0], days[1], days[3]].includes(date), date > days[4]);
  }, days[4]);
  assert.deepEqual(stats, { done: 3, total: 5, streak: 1, rate: 0.6 });
  assert.deepEqual(reads, days.slice(0, 5));
});

test('a single selected date counts the full month including leap day and skips', () => {
  const habit = { ...h, frequency: { mode: 'monthly', count: 30 } };
  const selected = ['2028-02-14', '2028-02-15'];
  const stats = habitStats(habit, selected, date => doc(date !== '2028-02-05', date === '2028-02-05'), '2028-03-01');
  assert.deepEqual(stats, { done: 28, total: 28, streak: 1, rate: 1 });
});

test('cached periods never reuse marks or targets, even when a week starts on the first', () => {
  // February 2027 starts on a Monday.
  const date = '2027-02-01', end = '2027-02-10';
  const weekly = { ...h, frequency: { mode: 'weekly', count: 1 } };
  const monthly = { ...h, frequency: { mode: 'monthly', count: 9 } };
  const chain = (habit, get) => habitChain(habit, [date, '2027-02-08'], get, end).map(d => d.state);
  const marked = d => doc(d === '2027-02-03');
  assert.deepEqual(chain(weekly, () => doc()), ['miss', 'rest']);
  assert.deepEqual(chain(monthly, () => doc()), ['rest', 'rest']);
  assert.deepEqual(chain(weekly, marked), ['rest', 'rest']);
  assert.deepEqual(chain({ ...weekly, frequency: { mode: 'weekly', count: 2 } }, marked), ['miss', 'rest']);
  assert.equal(habitStats(monthly, [date], () => doc(true), end).done, 9);
});
