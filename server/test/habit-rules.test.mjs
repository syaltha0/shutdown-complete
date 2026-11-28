import {test} from 'node:test';
import assert from 'node:assert/strict';
import {habitStats,habitLongest,shift} from '../../client/src/lib/habits.ts';
import {planned,habitState,habitDue} from '../src/habit-rules.mjs';
const h={id:'h',kind:'number',trackAsHabit:true,target:8,unit:'glasses'};
const day=n=>({metrics:{h:n}}), get=()=>day(8);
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
