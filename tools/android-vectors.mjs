// Writes the cases the Android core is tested against (android/core/src/test/resources/vectors.json), computed by the
// web client's own code. Run it after changing one of the shared rules: node tools/android-vectors.mjs
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';

const root = resolve(import.meta.dirname, '..');
const RealDate = Date;
let now = RealDate.parse('2027-01-13T09:00:00.000Z');
globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } };
process.env.TZ = 'UTC';
globalThis.document = { documentElement: {} };
globalThis.localStorage = { getItem: () => null, setItem() {} };

// the timer writes through the document store: here a plain map
const store = `export const docs = new Map(); export const updateKey = async (k, empty, f) => { docs.set(k, f(docs.get(k) ?? empty())); };
export const refreshKey = () => {}, useDoc = () => ({}), saveKey = () => {};`;
const out = await build({
  stdin: {
    resolveDir: join(root, 'client/src/lib'), loader: 'ts',
    contents: `export { mergeDocs } from './merge'; export { parseTaskDraft, unknownTaskLists, listCompletions } from './taskQuickAdd';
      export { placeRepeats } from './repeat'; export * as focus from './focus'; export { docs } from './useDoc';
      export { nextDate, rollOn } from '../../../server/src/recur.mjs'; export * as habits from '../../../server/src/habit-rules.mjs';
      export { inView } from './tasks'; export * as dates from './dates'; export * as stats from './habits'; export * as bills from './bills';
      export * as grades from './grades'; export { repeatPreview } from './repeat'; export { longRuns } from './breaks'; export * as plans from './insights';
      export { planScheduleDraft } from './scheduleDraft'; export * as quarter from './quarter';`,
  },
  bundle: true, platform: 'node', format: 'esm', write: false, jsx: 'automatic',
  plugins: [{ name: 'store', setup(b) {
    b.onLoad({ filter: /[\\/]lib[\\/]useDoc\.ts$/ }, () => ({ contents: store }));
    b.onLoad({ filter: /[\\/]lib[\\/]pwa\.ts$/ }, () => ({ contents: 'export const showNotification = () => {};' }));
  } }],
});
const lib = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));

let seed = 7;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const pick = (list) => list[rnd(list.length)];
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const TODAY = '2027-01-13'; // a Wednesday
const day = (n) => new RealDate(RealDate.parse(TODAY + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);

// ---- merge: random edits on two sides of one document ----
const block = (id, start) => ({ id, start, end: start + 60, label: 'B' + id, note: '', kind: 'deep' });
const task = (id) => ({ id, text: 'T' + id, done: false });
const dayDoc = () => ({
  columns: [{ from: null, closedAt: null, blocks: [block('a', 540), block('b', 660), block('c', 780)] }],
  tasks: ['1', '2', '3', '4'].map(task), notes: 'n', metrics: { deep: 1 }, skippedHabits: ['x', 'y'],
  shutdown: { done: false, at: null, steps: {} }, focus: { active: null, sessions: [] },
});
const edits = [
  (d) => { d.notes = 'n' + rnd(3); }, (d) => { d.metrics.deep = rnd(4); }, (d) => { d.metrics['m' + rnd(2)] = !!rnd(2); },
  (d) => { d.tasks.splice(rnd(d.tasks.length + 1), 0, task('n' + rnd(40))); }, (d) => { if (d.tasks.length) d.tasks.splice(rnd(d.tasks.length), 1); },
  (d) => { if (d.tasks.length) pick(d.tasks).done = true; }, (d) => { d.tasks.reverse(); }, (d) => { if (d.tasks.length) pick(d.tasks).due = day(rnd(3)); },
  (d) => { const b = d.columns.at(-1).blocks; if (b.length) { const x = pick(b), at = 480 + rnd(30) * 15; x.start = at; x.end = at + 45; } },
  (d) => { d.columns.at(-1).blocks.push(block('k' + rnd(40), 480 + rnd(30) * 15)); }, (d) => { d.columns.at(-1).blocks.splice(0, 1); },
  (d) => { d.columns.push({ from: 700, closedAt: null, blocks: [] }); }, (d) => { d.shutdown.steps['s' + rnd(3)] = true; },
  (d) => { d.focus.active = { phase: 'focus', startedAt: '2027-01-13T0' + rnd(9) + ':00:00.000Z', plannedMin: 25, pausedLeft: null }; },
  (d) => { d.skippedHabits = (d.skippedHabits ?? []).filter(() => rnd(2)); d.skippedHabits.push('z' + rnd(5)); }, (d) => { delete d.skippedHabits; },
];
const merge = Array.from({ length: 600 }, () => {
  const base = dayDoc(), mine = clone(base), theirs = clone(base);
  for (const side of [mine, theirs]) for (let i = 1 + rnd(3); i > 0; i--) pick(edits)(side);
  return { base, mine, theirs, value: lib.mergeDocs(base, mine, theirs)?.value ?? null };
});

// ---- the task line ----
const lists = [{ id: 'work', name: 'İş' }, { id: 'home', name: 'Ev işleri' }, { id: 'team', name: 'Editör "A" ekibi' }, { id: 'eng', name: 'Engineering' }];
const lines = ['Rapor yarın 14:30 ~45dk', 'Rapor yarın 9 #iş', 'Call Ece tomorrow 10am ~1h15m !1 @phone @phone', 'every day 3 pages', 'every day at 7 stretch', 'every Friday at 2pm review',
  'her pazartesi saat 10 toplantı #"ev işleri"', '4 günde bir çiçek sula', 'her 2 hafta 09:30 fatura', 'every 3 months dentist', 'every 400 days x', 'her elma', 'Teslim 2027-02-29', 'Teslim 2027-03-01 17:45',
  '#yok başlık', '#iş', '~0dk a', '~90m b ~20m', '~2sa 75dk c', 'tomorrow 25 things', 'tomorrow 13pm x', 'bugün 23:59 son', 'Oku ~20 sayfa', 'x #“Editör "A" ekibi”', 'a  b c yarın', 'every monday 2027-01-20 sync', '!5 !9 y', 'mail a@b.c !2',
  '', '   ', 'today', 'her ay 1 kira', 'her gün 12:00 öğle', 'Plan #Engineering at 5', 'every week 8:15 AM standup', '1 haftada 1 spor',
  // a date named in words counts where the entry ends
  'Rapor cuma', 'Rapor cuma 14.30 #iş ~45m', 'Cuma namazı', '29 Ekim yazısı', 'Report by Friday 5pm', 'FRIDAY', 'Ödev FRIDAY', 'Ödev PERŞEMBE günü', 'Ödev perşembeye kadar', "Ödev 5 Ocak'a kadar",
  'Ödev 5 ocağa kadar', 'Ödev 12 ekime kadar 9', 'Ödev 13 ocak', 'Ödev 12 ocak 9:30', 'Pay rent Feb 5', 'Pay rent Feb 5, 2028 at 9', 'Pay rent 5. feb 2028', 'Doktor 05.02.2027 14.30', 'Doktor 31.02.2027', 'Vize 3 gün sonra',
  'Vize 2 hafta sonra saat 10', 'Kira 1 ay sonra', 'Ödev 10 gün içinde', 'Call in 3 days', 'Call in 0 days', 'Call in a week', 'Toplantı haftaya cuma', 'Toplantı haftaya', 'Toplantı gelecek çarşamba', 'Toplantı bu çarşamba',
  'Toplantı önümüzdeki SALI', 'Meet next week', 'Meet next friday', 'Meet this friday 25', 'Rapor yarına kadar', 'Rapor yarın cuma', 'Report due tomorrow 9', 'every week report friday', 'Temizlik 30 şubat', 'Yaş 29 şubat', 'Oku 5 ara',
  'Read chapter 5', 'Read march 45', 'her salı 14.30 ders', 'her gün 3.50 lira', 'every day at 3.50 x', 'Call Marta', 'x 3 martta', 'a cuma cuma', 'Pazar', 'sali',
  'her salı ve perşembe spor', 'every monday, friday at 9 gym', 'her pazartesi, çarşamba ve cuma 08.30 ders', 'every monday and gym', 'her hafta içi 07:00 spor', 'spor hafta içi her gün', 'every weekday standup', 'every weekend rest', 'her hafta sonu temizlik', 'her hafta rapor', 'Gez 2 şube', 'Al 3 maya',
  'Sigorta her yıl 5 Ocak 09:00', 'Birthday every year on Feb 29', 'Yenile 2 yılda bir', 'Inspect every 3 years', 'Her sene plan yap',
  "Kira her ayın 31'inde 09:00", 'Rent every month on the 31st at 5pm', 'Kira her ayın 15’inde', 'Kira her ayın 1. günü',
  'Rent every month on 1', 'Her ay 3 kitap oku', 'Rent every month on the 32nd', 'Kira her ayın 0 günü'];
const parse = [];
for (const text of lines) for (const smart of [true, false]) parse.push({ text, smart, value: clone(lib.parseTaskDraft(text, lists, TODAY, smart)), unknown: lib.unknownTaskLists(text, lists) });
const complete = ['x #', 'x #e', 'x #Ev', 'x #"ev', 'x #“', 'x #İ', 'x #iş', 'x #zz', 'x#e', '#eng'].map((text) => ({ text, value: lib.listCompletions(text, lists).map((c) => [c.name, c.text]) }));

// ---- repeating tasks ----
const roll = [];
for (const unit of ['day', 'week', 'month', 'year']) for (const every of [1, 2, 5]) for (const extra of [{}, { after: true }, { days: [0, 4] }, { count: 2 }, { until: '2027-02-01' }, { monthDay: 31 }, { monthDay: 31, after: true }]) for (const dates of [{}, { due: '2027-01-31' }, { due: '2026-11-30', start: '2026-11-28' }, { start: '2027-01-10' }]) {
  const t = { id: 't', text: 'x', done: false, percent: 40, doneCount: rnd(3), steps: [{ id: 's', text: 's', done: true }], repeat: { every, unit, ...extra }, ...dates };
  const patch = lib.rollOn(t, TODAY), after = clone({ ...t, ...patch });
  roll.push({ task: t, value: after });
}

// An import can be many thousands of occurrences behind.
for (const repeat of [{ unit: 'day', every: 3 }, { unit: 'week', every: 2, days: [0, 2, 4] }, { unit: 'month', every: 1 }, { unit: 'year', every: 4 }]) {
  const task = { id: 'old', text: 'Read', done: false, start: '1900-01-29', due: '1900-01-31', repeat };
  roll.push({ task, value: clone({ ...task, ...lib.rollOn(task, TODAY) }) });
}

// ---- the weekly schedule ----
const rule = (id, extra) => ({ id, label: 'R' + id, note: '', kind: 'deep', start: 600, end: 660, days: [0, 2, 4], since: '2027-01-04', ...extra });
const schedules = [
  { schedule: [rule('a', {}), rule('b', { every: 2, start: 480, end: 500, subject: 'S' })] },
  { schedule: [rule('a', { until: '2027-01-20' })], exceptions: [{ id: 'e', from: '2027-01-18', to: '2027-01-19', label: '', applies: 'all' }, { id: 'f', from: '2027-01-15', to: '2027-01-15', label: '', applies: ['a'] }] },
];
const repeats = [];
for (const settings of schedules) for (let n = -2; n < 24; n++) for (const kind of ['empty', 'placed', 'revised', 'seen', 'edited']) {
  const date = day(n);
  const base = { columns: [{ from: null, closedAt: null, blocks: [block('z', 900)] }], tasks: [], notes: '', metrics: {}, shutdown: { done: false, at: null, steps: {} } };
  if (kind === 'revised') base.columns.push({ from: 610, closedAt: null, blocks: [] });
  if (kind === 'seen') base.repeats = ['a'];
  if (kind === 'placed' || kind === 'edited') {
    base.repeats = ['a'];
    base.columns[0].blocks = [{ id: `a-${date}`, start: 600, end: kind === 'edited' ? 700 : 660, label: 'Ra', note: '', kind: 'deep', repeatId: 'a' }];
  }
  repeats.push({ settings, date, day: base, value: clone(lib.placeRepeats(clone(base), date, settings.schedule, settings.exceptions)) ?? null });
}

// ---- habits ----
const habits = [];
const defs = [{ kind: 'check' }, { kind: 'number', trackAsHabit: true, target: 2 }, { kind: 'number', trackAsHabit: true, target: 2, direction: 'avoid' }, { kind: 'number', target: 3 },
  { kind: 'check', frequency: { mode: 'days', days: [1, 2] } }, { kind: 'check', frequency: { mode: 'weekly', count: 2 } }, { kind: 'check', frequency: { mode: 'monthly', count: 3 } },
  { kind: 'check', frequency: { mode: 'interval', count: 3, anchor: '2027-01-01' } }, { kind: 'check', since: '2027-01-12' }, { kind: 'check', pauseRanges: [{ from: '2027-01-10', to: '2027-01-12' }] },
  { kind: 'check', archived: true }, { kind: 'number', trackAsHabit: true, target: 5, ruleHistory: [{ from: '2027-01-12', target: 1 }] }];
for (const def of defs) for (let round = 0; round < 4; round++) {
  const h = { id: 'h', name: 'H', unit: '', target: null, ...def }, docs = {};
  for (let n = -13; n <= 0; n++) {
    const r = rnd(5);
    if (r) docs[day(n)] = { metrics: r === 1 ? {} : { h: def.kind === 'number' ? rnd(5) : !!rnd(2) }, ...(r === 4 ? { skippedHabits: ['h'], metrics: {} } : {}) };
  }
  for (const date of [day(0), day(-1), day(-2)]) habits.push({ habit: h, date, docs, planned: lib.habits.planned(h, date), state: lib.habits.habitState(h, docs[date], date), due: lib.habits.habitDue(h, date, (d) => docs[d]) });
}

// ---- the timer: scripts of steps, the document after each ----
const focusSets = [{}, { autoFocus: true, longEvery: 2 }, { autoBreak: false, focusMin: 50 }];
const scripts = [
  [['start', 25], ['wait', 1500], ['finish'], ['wait', 300], ['finish']],
  [['start', 25], ['wait', 1510], ['finish'], ['wait', 1], ['finish', true]],
  [['start', 25], ['wait', 600], ['pause'], ['wait', 900], ['resume'], ['wait', 300], ['extend'], ['finish', true]],
  [['start', 25], ['wait', 30], ['finish', true]],
  [['start', 25], ['wait', 100], ['finish'], ['pause'], ['extend'], ['finish', true]],
  [['flow'], ['wait', 2400], ['extend'], ['finish', true], ['wait', 480], ['finish']],
  [['start', 1], ['wait', 60], ['finish'], ['start', 1], ['wait', 60], ['finish'], ['start', 1], ['wait', 60], ['finish'], ['start', 1], ['wait', 60], ['finish']],
  [['start', 25], ['cancel']],
];
const key = 'day:' + TODAY, metrics = [{ id: 'deep', name: 'Deep', kind: 'number', unit: 'h', target: 3 }], timer = [];
for (const focus of focusSets) for (const blockId of ['a', 'm', null]) for (const script of scripts) {
  const settings = { metrics, focus: { focusMin: 25, shortMin: 5, longMin: 15, longEvery: 4, sound: true, metricId: 'deep', ...focus } };
  now = RealDate.parse('2027-01-13T09:00:00.000Z');
  const start = { columns: [{ from: null, closedAt: null, blocks: [{ ...block('a', 540), task: { id: '1', list: 'day' }, subject: 'Maths' }, { ...block('m', 660), kind: 'meeting' }] }], tasks: [task('1')], notes: '', metrics: {}, shutdown: { done: false, at: null, steps: {} } };
  lib.docs.clear(); lib.docs.set(key, clone(start));
  const steps = [];
  for (const [op, arg] of script) {
    let result = null;
    if (op === 'wait') now += arg * 1000;
    if (op === 'start' || op === 'flow') await lib.focus.startFocus({ blockId, label: blockId ?? '', minutes: arg ?? 25, ...(op === 'flow' ? { countUp: true } : {}) });
    if (op === 'pause') await lib.focus.pauseFocus(key);
    if (op === 'resume') await lib.focus.resumeFocus(key);
    if (op === 'extend') await lib.focus.extendFocus(5, key);
    if (op === 'cancel') await lib.focus.cancelFocus(key);
    if (op === 'finish') result = await lib.focus.finishPhase(settings, !!arg, { key });
    steps.push({ op, arg: arg ?? null, now, result, day: clone(lib.docs.get(key)) });
  }
  timer.push({ settings, blockId, start, steps });
}

const views = [];
const listed = [{}, { due: day(0) }, { due: day(7) }, { due: day(8) }, { start: day(-1) }, { waiting: true, review: day(0) }, { waiting: true, due: day(0) }, { someday: true, due: day(0) }, { done: true }, { after: ['t1'], due: day(0) }, { after: ['t8'], due: day(0) }, { cancelled: true, due: day(0) }, { list: 'work' }]
  .map((x, i) => ({ id: 't' + i, text: 't', done: false, ...x }));
for (const view of ['all', 'today', 'week', 'waiting', 'someday', 'completed', 'inbox', 'work']) views.push({ view, items: listed, value: listed.filter((t) => lib.inView(t, view, listed, TODAY)).map((t) => t.id) });
const weeks = Array.from({ length: 40 }, (_, i) => day(i * 37 - 700)).map((date) => ({ date, value: lib.dates.weekOf(date) }));

// ---- how habits go, dates, repeats ahead, breaks, bills and grades ----
const span = Array.from({ length: 60 }, (_, i) => day(i - 56)), stats = [];
for (const def of defs) for (let round = 0; round < 3; round++) {
  const h = { id: 'h', name: 'H', unit: '', target: null, ...def }, docs = {};
  for (const d of span) if (d <= TODAY && rnd(5)) docs[d] = rnd(8) ? { metrics: { h: def.kind === 'number' ? rnd(5) : rnd(4) > 0 } } : { metrics: {}, skippedHabits: ['h'] };
  const get = (d) => docs[d], { rate: _, ...value } = lib.stats.habitStats(h, span, get, TODAY);
  stats.push({ habit: h, docs, dates: span, value, longest: lib.stats.habitLongest(h, span, get, TODAY), chain: lib.stats.habitChain(h, span, get, TODAY).map((x) => x.state) });
}
const calendar = [0, 1, 6].flatMap((start) => Array.from({ length: 30 }, (_, i) => day(i * 41 - 600)).map((date) => {
  const D = lib.dates, week = D.weekOf(date, start), month = D.monthOf(date), quarter = D.quarterOf(date);
  return { date, start, week, days: D.weekDays(week, start), next: D.addWeeks(week, 3), month: D.monthDays(month).length, later: D.addMonths(month, -14), quarter, range: D.quarterRange(quarter), weeks: D.quarterWeeks(quarter), after: D.addQuarters(quarter, 5) };
}));
const ahead = [];
for (const every of [undefined, 2, 3]) for (const until of [undefined, '2027-02-01']) for (const days of [[0, 2], [4], [6, 1]]) for (const exceptions of [[], [{ id: 'e', from: '2027-01-15', to: '2027-01-26', label: 'Off', applies: 'all' }]]) {
  const rule = { id: 'r', days, since: '2027-01-06', ...(every ? { every } : {}), ...(until ? { until } : {}) };
  for (const after of [TODAY, '2027-01-02']) ahead.push({ rule, after, exceptions, value: clone(lib.repeatPreview(rule, after, exceptions)) });
}
const runs = Array.from({ length: 60 }, () => {
  let at = 480; const blocks = [];
  for (let i = 0; i < 6; i++) { at += pick([0, 0, 5, 15, 30]); const end = at + pick([30, 45, 60, 90]); blocks.push({ id: 'b' + i, start: at, end, label: '', note: '', kind: pick(['deep', 'deep', 'deep', 'meeting', 'personal']) }); at = end; }
  return { blocks, value: lib.longRuns(blocks, 120).map((x) => [x.start, x.end]) };
});
const plans = Array.from({ length: 40 }, () => {
  const docs = Array.from({ length: 12 }, () => {
    const blocks = ['Essay', 'Mail', 'Maths'].map((label, i) => ({ id: 'p' + i, start: 540 + i * 120, end: 540 + i * 120 + pick([60, 90]), label, note: '', kind: i === 1 ? 'shallow' : 'deep', ...(rnd(4) ? {} : { subject: 'Thesis' }) }));
    const cut = rnd(3) ? 540 + rnd(24) * 15 : null, columns = [{ from: null, closedAt: cut, blocks }];
    if (cut != null) columns.push({ from: cut, closedAt: null, blocks: blocks.filter((b) => b.end > cut).map((b) => ({ ...b, id: b.id + 'x', start: Math.max(b.start, cut), end: b.end + pick([0, 30, 60]) })) });
    return { columns };
  });
  const v = lib.plans.insights(docs), b = block('q', 600);
  return { docs, value: { ...v, overruns: v.overruns.map((o) => [o.key, o.name, o.n]) }, suggested: ['Essay', 'Mail', 'Thesis'].map((label) => lib.plans.estimateFor(v, { ...b, label })?.suggested ?? null) };
});
const billItems = ['weekly', 'monthly', 'quarterly', 'yearly'].flatMap((cycle, i) => ['2026-08-31', '2027-01-15', '2024-02-29'].map((anchor, j) => ({ id: cycle + j, name: 'B' + ((i * 3 + j * 5) % 12), amount: 10 + i * 7 + j, kind: j ? 'bill' : 'subscription', cycle, anchor, autopay: j === 1, paid: j ? ['2027-01-15'] : [], ...(j === 2 ? { endsOn: '2027-03-01' } : {}) })));
const billed = [['2027-01-01', '2027-01-31'], ['2026-11-01', '2027-04-30'], [TODAY, day(29)]].map(([from, to]) => ({ from, to, value: lib.bills.dueIn(billItems, from, to).map((x) => [x.bill.id, x.date, lib.bills.isPaid(x, TODAY)]) }));
const bills = { items: billItems, due: billed, preview: billItems.map((b) => lib.bills.paymentPreview(b, TODAY)), monthly: billItems.map(lib.bills.monthlyEquivalent) };
const courses = Array.from({ length: 24 }, (_, i) => ({ id: 'c' + i, name: 'C' + i, ...(i % 3 ? { credits: i % 5 } : {}), ...(i % 7 === 6 ? { archived: true } : {}), parts: Array.from({ length: rnd(5) }, (_, j) => ({ id: 'p' + j, name: 'P', weight: pick([10, 20, 25, 40]), ...(rnd(3) ? { score: rnd(101) } : {}) })) }));
const grades = { courses, overall: lib.grades.overallGrade(courses) ?? null, needed: courses.map((c) => { const t = lib.grades.gradeTotals(c.parts); return { average: t.average ?? null, projected: lib.grades.projectedGrade(t, 70) ?? null, ...lib.grades.requiredGrade(t, 75, 100) }; }) };

const drafts = Array.from({ length: 150 }, () => {
  const blocks = [], events = [];
  for (let at = 480 + rnd(8) * 15; at < 1000; at += 60 + rnd(12) * 15) blocks.push({ id: 'b' + at, start: at, end: at + pick([30, 45, 60, 90]), label: 'B', note: '', kind: 'deep', ...(rnd(3) ? {} : { source: { calendar: 'c', uid: 'u' + at, date: TODAY, start: at, end: at + 30 } }) });
  if (rnd(2)) events.push({ id: 'e', uid: 'e', cal: 'c', title: 'E', start: 600 + rnd(20) * 10, end: 820 + rnd(10) * 10, allDay: false });
  const tasks = Array.from({ length: 2 + rnd(5) }, (_, i) => ({ id: 't' + i, text: 'T' + i, done: false, created: day(i - 9), ...(rnd(6) ? { estimate: pick([15, 20, 45, 60, 90, 120, 150, 200, 240]) } : {}), ...(rnd(2) ? {} : { priority: pick([1, 5, 9]) }), ...(rnd(2) ? {} : { due: day(rnd(4)) }), ...(i && !rnd(4) ? { after: ['t' + rnd(i)] } : {}) }));
  const split = tasks.filter(() => rnd(2)).map((t) => t.id), from = 480 + rnd(20) * 15, reserve = pick([0, 10, 15, 20]), buffer = pick([0, 0, 5, 10, 15]);
  const plan = lib.planScheduleDraft({ date: TODAY, from, blocks, events, tasks: tasks.map((task) => ({ task, list: 'inbox' })), allTasks: tasks, settings: { setupDone: true, startHour: 8, endHour: 18, wholeDay: false, interruptionReserve: reserve, appointmentBuffer: buffer }, options: { splitTaskIds: new Set(split) } });
  return { blocks, events, tasks, split, from, until: Math.min(plan.closing, 1080), reserve, buffer, placed: plan.placed.map((p) => [p.task.id, p.start, p.end, p.kind]), out: Object.fromEntries(plan.unplaced.map((u) => [u.task.id, [u.reason === 'prereq-unplaced' ? 'blocked' : u.reason, u.largestGap ?? null, u.splitCount ?? null]])) };
});

const quarters = Array.from({ length: 90 }, (_, n) => {
  const D = lib.dates, Q = lib.quarter, start = [1, 0, 6][n % 3], id = D.addQuarters('2026-Q4', rnd(5) - 1), key = `quarter:${id}`;
  D.setWeekStart(start);
  const [from, to] = D.quarterRange(id), shown = D.shownQuarterWeeks(id), own = D.quarterWeeks(id);
  const first = D.displayWeekStart(shown[0]), today = D.addDays(from, rnd(200) - 20), docs = {}, refs = [];
  const serve = (i, more) => ({ id: 'i' + i, text: 'I' + i, done: !rnd(3), ...(rnd(12) ? {} : { cancelled: true }), ...more });
  const goals = ['a', 'b', 'c'].map((g) => ({ id: g, text: rnd(9) ? 'Goal ' + g : ' ', done: !rnd(4) }));
  let at = 0;
  const put = (k, field, above) => { const up = pick(above); docs[k] ??= {}; (docs[k][field] ??= []).push(serve(++at, { up, ...(field === 'todos' || (k.startsWith('day:') && rnd(2)) ? { same: true } : {}) })); return { key: k, id: 'i' + at }; };
  const top = goals.slice(0, 1 + rnd(3)).map((g) => ({ key, id: g.id }));
  for (const m of D.quarterMonths(id)) if (rnd(3)) refs.push(put(`month:${m}`, pick(['goals', 'priorities', 'todos']), top));
  if (refs.length) for (const w of shown) if (!rnd(4)) refs.push(put(`week:${w}`, pick(['items', 'priorities', 'todos']), refs));
  if (refs.length) for (let d = 0; d < 95; d += 1 + rnd(20)) put(`day:${D.addDays(first, d)}`, 'tasks', refs);
  for (const m of D.quarterMonths(id)) if (!rnd(2)) (docs[`month:${m}`] ??= {}).dates = [{ id: 'd', date: `${m}-10`, text: pick(['Exam', 'Trip']) }];
  const settings = { ...(rnd(4) ? {} : { features: { exams: false } }), exams: [{ id: 'e', name: 'Exam', date: D.addDays(from, 9) }], exceptions: [{ id: 'x', from: D.addDays(from, -9), to: D.addDays(from, rnd(20) - 9), label: pick(['', 'Break']), applies: 'all' }],
    countdowns: [{ id: 'c', name: 'Birthday', date: '2000-02-29', time: null, yearly: true }, { id: 'o', name: 'Trip', date: day(rnd(200)), time: null }] };
  const doc = { goals, notes: '', ...(rnd(2) ? { nextReview: D.addDays(from, rnd(90)) } : {}), ...(rnd(5) ? {} : { checkin: { at: to, choices: {}, added: 0 } }), ...(rnd(3) ? {} : { carried: { a: D.addQuarters(id, 1) } }) };
  const of = (kind) => new Map(Object.keys(docs).filter((k) => k.startsWith(kind)).sort().map((k) => [k, docs[k]]));
  const all = { monthDocs: of('month:'), weekDocs: of('week:'), dayDocs: of('day:') }, last = D.addDays(D.displayWeekStart(shown.at(-1)), 6);
  const value = { shown, due: Q.quarterDue(id, doc, today), unsettled: Q.unsettled(doc).map((g) => g.id), marks: Q.marksIn(first, last, settings, all.monthDocs.values(), 'Off').map((m) => [m.from, m.to, m.text]),
    goals: goals.map((g) => { const w = Q.goalWork(key, g.id, all), gap = Q.goalGap(g.done, w, own, D.displayWeekOf(today)); return { linked: w.linked.length, months: w.months.map((x) => x.item.id), weeks: Object.fromEntries([...w.weeks].map(([k, l]) => [k, l.map((x) => x.item.id)])), gap: gap && [gap.kind.toLowerCase(), gap.weeks] }; }) };
  D.setWeekStart(1);
  return { id, start, today, settings, doc, docs: Object.fromEntries([all.monthDocs, all.weekDocs, all.dayDocs].flatMap((m) => [...m])), value };
});

const file = join(root, 'android/core/src/test/resources/vectors.json');
writeFileSync(file, JSON.stringify({ today: TODAY, lists, merge, parse, complete, roll, repeats, habits, timer, views, weeks, stats, calendar, ahead, runs, plans, bills, grades, drafts, quarters }) + '\n');
console.log(`${merge.length} merges (${merge.filter((m) => m.value).length} resolved), ${parse.length} lines, ${roll.length} repeats, ${repeats.length} days, ${habits.length} habits, ${timer.length} timers`);
