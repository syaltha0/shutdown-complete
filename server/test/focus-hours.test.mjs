import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const code = ts.transpileModule(readFileSync('client/src/lib/focusHours.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { aggregateFocusHours, focusHoursStart, FOCUS_HOURS_MIN_SESSIONS } = await import(
  'data:text/javascript;base64,' + Buffer.from(code).toString('base64')
);

/** Build a local-time ISO string for a given YYYY-MM-DD and HH:MM so tests are timezone-independent. */
function localIso(day, hour, minute = 0) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, hour, minute, 0, 0).toISOString();
}

function dayDoc(sessions) {
  return { focus: { active: null, sessions } };
}

function session(id, day, hour, minute, minutes, extra = {}) {
  return {
    id,
    blockId: null,
    label: 'Deep work',
    kind: 'deep',
    start: localIso(day, hour, minute),
    end: localIso(day, hour, minute + minutes),
    minutes,
    ...extra,
  };
}

test('splits a session crossing an hour boundary proportionally', () => {
  const docs = new Map([
    ['day:2026-12-10', dayDoc([
      session('s1', '2026-12-10', 9, 45, 30),
      session('s2', '2026-12-10', 23, 30, 60),
    ])],
  ]);
  const res = aggregateFocusHours(docs, '2026-12-10');
  assert.equal(res.hours[9], 15);
  assert.equal(res.hours[10], 15);
  assert.equal(res.hours[23], 30);
  assert.equal(res.hours[0], 30);
  assert.deepEqual(res.bars, [
    { hour: 0, minutes: 30 },
    { hour: 9, minutes: 15 },
    { hour: 10, minutes: 15 },
    { hour: 23, minutes: 30 },
  ]);
});

test('excludes manual sessions from totals and session count', () => {
  const sessions = [];
  for (let i = 0; i < 9; i++) sessions.push(session(`t${i}`, '2026-12-10', 9, 0, 25));
  sessions.push(session('m1', '2026-12-10', 14, 0, 60, { source: 'manual' }));
  sessions.push(session('m2', '2026-12-10', 15, 0, 45, { source: 'manual' }));
  const docs = new Map([['day:2026-12-10', dayDoc(sessions)]]);
  const res = aggregateFocusHours(docs, '2026-12-10');
  assert.equal(res.sessionCount, 9);
  assert.equal(res.enough, false);
  assert.equal(res.hours[14], 0);
  assert.equal(res.hours[15], 0);
  assert.equal(res.hours[9], 225);
});

test('enforces the 28-day inclusive window', () => {
  const today = '2026-12-10';
  assert.equal(focusHoursStart(today), '2026-11-13');
  const docs = new Map([
    ['day:2026-11-12', dayDoc([session('old', '2026-11-12', 8, 0, 50)])],
    ['day:2026-11-13', dayDoc([session('first', '2026-11-13', 9, 0, 40)])],
    ['day:2026-12-10', dayDoc([session('last', '2026-12-10', 10, 0, 30)])],
    ['day:2026-12-11', dayDoc([session('future', '2026-12-11', 11, 0, 60)])],
  ]);
  const res = aggregateFocusHours(docs, today);
  assert.equal(res.sessionCount, 2);
  assert.equal(res.hours[8], 0);
  assert.equal(res.hours[9], 40);
  assert.equal(res.hours[10], 30);
  assert.equal(res.hours[11], 0);
});

test('requires at least 10 timer sessions before enough is true', () => {
  const make = (n) => {
    const sessions = Array.from({ length: n }, (_, i) => session(`s${i}`, '2026-12-10', 9, 0, 25));
    return aggregateFocusHours(new Map([['day:2026-12-10', dayDoc(sessions)]]), '2026-12-10');
  };
  assert.equal(FOCUS_HOURS_MIN_SESSIONS, 10);
  assert.equal(make(9).enough, false);
  assert.equal(make(10).enough, true);
});

test('picks a 2-hour peak window when focus is concentrated in 2 hours and 3-hour when spread across 3', () => {
  const twoHour = new Map([
    ['day:2026-12-10', dayDoc([
      ...Array.from({ length: 5 }, (_, i) => session(`a${i}`, '2026-12-10', 9, 0, 30)),
      ...Array.from({ length: 5 }, (_, i) => session(`b${i}`, '2026-12-10', 10, 0, 30)),
      session('c0', '2026-12-10', 15, 0, 20),
    ])],
  ]);
  const r2 = aggregateFocusHours(twoHour, '2026-12-10');
  assert.equal(r2.enough, true);
  assert.deepEqual(r2.peak, { startHour: 9, endHour: 11, minutes: 300 });

  const threeHour = new Map([
    ['day:2026-12-10', dayDoc([
      ...Array.from({ length: 4 }, (_, i) => session(`a${i}`, '2026-12-10', 9, 0, 30)),
      ...Array.from({ length: 4 }, (_, i) => session(`b${i}`, '2026-12-10', 10, 0, 30)),
      ...Array.from({ length: 4 }, (_, i) => session(`c${i}`, '2026-12-10', 11, 0, 30)),
    ])],
  ]);
  const r3 = aggregateFocusHours(threeHour, '2026-12-10');
  assert.equal(r3.enough, true);
  assert.deepEqual(r3.peak, { startHour: 9, endHour: 12, minutes: 360 });
});

test('spreads a paused session evenly across [start, end) instead of concentrating at the end', () => {
  const paused = {
    id: 'p1',
    blockId: null,
    label: 'Deep work',
    kind: 'deep',
    start: localIso('2026-12-10', 9, 0),
    end: localIso('2026-12-10', 11, 0), // 120m wall-clock span
    minutes: 60,                        // 60m worked (paused for 60m)
  };
  const docs = new Map([['day:2026-12-10', dayDoc([paused])]]);
  const res = aggregateFocusHours(docs, '2026-12-10');
  assert.equal(res.totalMinutes, 60);
  assert.equal(res.hours[9], 30);
  assert.equal(res.hours[10], 30);
});

test('caps credited minutes at the wall-clock span [start, end)', () => {
  const capped = {
    id: 'c1',
    blockId: null,
    label: 'Deep work',
    kind: 'deep',
    start: localIso('2026-12-10', 10, 0),
    end: localIso('2026-12-10', 10, 30), // 30m wall-clock span
    minutes: 45,
  };
  const docs = new Map([['day:2026-12-10', dayDoc([capped])]]);
  const res = aggregateFocusHours(docs, '2026-12-10');
  assert.equal(res.totalMinutes, 30);
  assert.equal(res.hours[10], 30);
  assert.equal(res.hours[11], 0);
});
