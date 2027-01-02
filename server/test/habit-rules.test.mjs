import {test} from 'node:test';
import assert from 'node:assert/strict';
import {habitStats,habitLongest,habitsToday,shift} from '../../client/src/lib/habits.ts';
import {planned,habitState,habitDue,reminderTimes,ruleAt} from '../src/habit-rules.mjs';
const h={id:'h',kind:'number',trackAsHabit:true,target:8,unit:'glasses'};
const day=n=>({metrics:{h:n}}), get=()=>day(8);
test('unsorted rule changes use the first matching boundary and never reorder history', () => {
  const changes = Object.freeze([
    { from: '2027-01-18', target: 4 },
    { from: '2026-12-30', target: 2 },
    { from: '2026-12-30', target: 3 },
  ]);
  const updated = { ...h, ruleHistory: changes };
  assert.equal(ruleAt(updated, '2026-12-29'), changes[1]);
  assert.equal(ruleAt(updated, '2026-12-30'), changes[0]);
  assert.equal(ruleAt(updated, '2027-01-18'), updated);
});
test('numeric habits keep partial and explicit zero, meeting the target completes',()=>{
 for(const n of [0,3,7])assert.equal(habitState(h,day(n)),'empty');
 assert.equal(habitState(h,day(8)),'done');assert.equal(habitDue(h,'2026-11-29',get),false);
 assert.equal(habitDue({...h,trackAsHabit:false},'2026-11-29',()=>day(0)),false);
});
test('pause ranges exclude days from consistency and preserve the streak',()=>{
 const dates=Array.from({length:30},(_,i)=>shift('2026-11-01',i));
 const paused={...h,pauseRanges:[{from:dates[0],to:dates[5]}]};
 const stats=habitStats(paused,dates,d=>day(d>=dates[12]?8:0),dates.at(-1));
 assert.deepEqual(stats,{done:18,total:24,streak:18,rate:.75});
 assert.equal(habitStats(paused,dates,get,dates.at(-1)).streak,24);
 assert.equal(habitDue(paused,dates[2],()=>day(0)),false);
});
test('monthly quotas cap successful days across month boundaries and pause opportunities',()=>{
 const monthly={...h,frequency:{mode:'monthly',count:8}};
 const dates=Array.from({length:59},(_,i)=>shift('2026-01-01',i));
 assert.equal(habitStats(monthly,dates,get,dates.at(-1)).done,16);
 assert.equal(habitLongest(monthly,dates,get,dates.at(-1)),2);
 assert.equal(habitDue(monthly,'2026-01-09',get),false);
 const paused={...monthly,pauseRanges:[{from:'2026-01-01',to:'2026-01-31'}]};
 assert.equal(habitStats(paused,dates,get,dates.at(-1)).total,8);
});
test('intervals use the start anchor without moving after late completions',()=>{
 const interval={...h,since:'2026-11-01',frequency:{mode:'interval',count:3}};
 assert.equal(planned(interval,'2026-11-02'),false);assert.equal(planned(interval,'2026-11-04'),true);
 assert.equal(habitDue(interval,'2026-11-05',()=>day(0)),false);
});
test('effective target and frequency history preserve earlier completion and schedules',()=>{
 const updated={...h,target:10,frequency:{mode:'days',days:[0]},ruleHistory:[{from:'2026-11-20',target:8,frequency:{mode:'daily'}}]};
 assert.equal(habitState(updated,day(8),'2026-11-19'),'done');assert.equal(habitState(updated,day(8),'2026-11-23'),'empty');
 assert.equal(planned(updated,'2026-11-19'),true);assert.equal(planned(updated,'2026-11-22'),false);
 assert.equal(habitStats(updated,['2026-11-18','2026-11-19'],get,'2026-11-23').done,2);
});
test('an avoid habit is done only by a logged value within its limit; an unlogged day is never a success',()=>{
 const coffee={id:'c',kind:'number',trackAsHabit:true,direction:'avoid',target:2,unit:'cups'};
 assert.equal(habitState(coffee,undefined),'empty');assert.equal(habitState(coffee,{metrics:{}}),'empty');
 assert.equal(habitState(coffee,{metrics:{c:0}}),'done','an explicit zero is a record');
 assert.equal(habitState(coffee,{metrics:{c:2}}),'done');
 assert.equal(habitState(coffee,{metrics:{c:3}}),'empty','over the limit');
 assert.equal(habitState(coffee,{metrics:{c:false},skippedHabits:['c']}),'skipped');
 const stats=habitStats(coffee,['2026-11-27','2026-11-28','2026-11-29'],d=>d==='2026-11-27'?{metrics:{c:1}}:d==='2026-11-28'?{metrics:{c:5}}:undefined,'2026-11-29');
 assert.deepEqual([stats.done,stats.total],[1,3]);
 const check={id:'s',kind:'check',direction:'avoid'};
 assert.equal(habitState(check,{metrics:{s:true}}),'done');assert.equal(habitState(check,undefined),'empty');
});
test('reminder times merge the single time with the extra list, valid and sorted',()=>{
 assert.deepEqual(reminderTimes({remindAt:'21:00',reminders:['09:30','bad','21:00','24:00']}),['09:30','21:00']);
 assert.deepEqual(reminderTimes({}),[]);assert.deepEqual(reminderTimes({reminders:'09:00'}),[]);
});

test('today keeps completed habits and checks each open quota only once', () => {
  const date = '2027-01-31';
  const monthly = { ...h, frequency: { mode: 'monthly', count: 1 } };
  const read = [];
  assert.equal(habitDue(monthly, date, d => {
    read.push(d);
    return d === date ? undefined : day(8);
  }), false);
  assert.deepEqual(read, [date, '2027-01-01']);

  const finished = { ...monthly, id: 'finished' }, skipped = { ...monthly, id: 'skipped' };
  let past = 0;
  const summary = habitsToday([finished, monthly, skipped, { ...monthly, archived: true }], date, d => {
    if (d === date) return { metrics: { finished: 8 }, skippedHabits: ['skipped'] };
    past++;
  });
  assert.deepEqual(summary, { list: [finished, monthly], done: 1, open: [monthly] });
  assert.equal(past, 30);
});
