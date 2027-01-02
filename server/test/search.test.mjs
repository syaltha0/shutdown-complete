import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.mjs';
import { normalize, search, snippet, termPattern } from '../src/search.mjs';
test('Turkish case, accents and dotted/dotless i', () => {
  assert.equal(normalize('Iİıi ŞĞÇÖÜ'), 'iiii sgcou');
});
test('all words, snippets, date order, nested tasks and account/team isolation', () => {
  const db = openDb(':memory:');
  const a = db.users.create({email:'a@test.dev',name:'A',password:'hash'}).id;
  const b = db.users.create({email:'b@test.dev',name:'B',password:'hash'}).id;
  const put = (u,key,value) => db.docs.put(u,key,value,0);
  put(a,'day:2026-11-01',{notes:'ŞİŞLİ çalışma',tasks:[{id:'t',text:'Other',steps:[{id:'s',text:'Şişli çalışma'}]}],columns:[]});
  put(a,'day:2026-11-02',{notes:'çalışma Şişli',tasks:[],columns:[]});
  put(b,'day:2026-11-03',{notes:'Şişli çalışma SECRET',tasks:[],columns:[]});
  const team = db.teams.create(b,{name:'Team',boards:[{id:'b',name:'Board',lists:[{id:'l',name:'List',cards:[{id:'c',title:'Şişli',description:'çalışma',created:'2026-11-04'}]}]}]});
  assert.equal(search(db,a,'sisli calisma').length,3);
  db.teams.add(team,a);
  let hits = search(db,a,'sisli calisma');
  assert.equal(hits.length,4); assert.equal(hits[0].kind,'card');
  assert.equal(hits[0].href,`/team/${team}/b/c`);
  assert.ok(hits.every(r=>!r.snippet.includes('SECRET')));
  assert.equal(search(db,a,'sisli absent').length,0);
  assert.equal(search(db,a,'s').length,0);
  assert.equal(search(db,a,'sisli',1).length,1);
  db.teams.drop(team,a); hits=search(db,a,'sisli'); assert.ok(hits.every(r=>!r.key.startsWith('team:')));
  assert.equal(hits[0].date,'2026-11-02');
});
test('snippet includes distant match without splitting surrogate pairs', () => {
  const s=snippet('😀'.repeat(100)+' İSTANBUL '+ 'x'.repeat(100),['istanbul']);
  assert.ok(s.includes('İSTANBUL')); assert.ok([...s].length<=82); assert.ok(s.startsWith('…'));
});
test('feature documents are searchable only for their owner with the feature enabled', (t) => {
  const db = openDb(':memory:');
  t.after(() => db.close());
  const owner = db.users.create({ email: 'owner@test.dev', name: 'Owner', password: 'hash' }).id;
  const other = db.users.create({ email: 'other@test.dev', name: 'Other', password: 'hash' }).id;
  db.docs.put(owner, 'courses', { courses: [{ id: 'c+&?', name: 'Astronomy', parts: [{ name: 'Orbit quiz' }] }] }, 0);
  db.docs.put(owner, 'routines', { routines: [{ name: 'Desk reset', steps: [{ text: 'Wipe the monitor' }] }] }, 0);
  db.docs.put(owner, 'bills', { items: [{ name: 'Fibre Internet', note: 'Router rental included' }] }, 0);
  const examples = [
    ['astronomy', 'Astronomy', 'grades', '/grades?course=c%2B%26%3F'],
    ['orbit quiz', 'Orbit quiz', 'grades', '/grades?course=c%2B%26%3F'],
    ['desk reset', 'Desk reset', 'routines', '/routines'],
    ['wipe the monitor', 'Wipe the monitor', 'routines', '/routines'],
    ['fibre internet', 'Fibre Internet', 'bills', '/bills'],
    ['router rental', 'Router rental', 'bills', '/bills'],
  ];
  for (const [query] of examples) assert.deepEqual(search(db, owner, query), []);

  const features = { grades: true, routines: true, bills: true };
  db.docs.put(owner, 'settings', { features }, 0);
  db.docs.put(other, 'settings', { features }, 0);
  for (const [query, match, kind, href] of examples) {
    const hits = search(db, owner, query);
    assert.equal(hits.length, 1);
    assert.ok(hits[0].title);
    assert.ok(hits[0].snippet.includes(match));
    assert.equal(hits[0].kind, kind);
    assert.equal(hits[0].href, href);
    assert.deepEqual(search(db, other, query), []);
  }

  db.docs.put(owner, 'settings', { features: { grades: false, routines: true, bills: 'true' } }, 1);
  for (const [query, , kind] of examples) assert.equal(search(db, owner, query).length, kind === 'routines' ? 1 : 0);
});
test('every document surface and calendar period order', () => {
  const docs = [
    {key:'day:2026-01-02',value:{notes:'needle',columns:[{blocks:[{label:'needle',note:'detail'}]}],tasks:[{text:'needle',notes:'detail'}]}},
    {key:'week:2026-W03',value:{items:[{text:'needle'}],notes:'needle'}},
    {key:'month:2026-02',value:{goals:[{text:'needle'}],notes:'needle'}},
    {key:'quarter:2026-Q2',value:{goals:[{text:'needle'}],notes:'needle'}},
    {key:'year:2026',value:{good:'needle',change:'needle'}},
    {key:'inbox',value:{items:[{text:'needle'}],lists:[{id:'l',name:'needle'}]}},
    {key:'settings',value:{countdowns:[{name:'needle',date:'2026-06-01'}],exams:[{name:'needle',date:'2026-06-02'}]}},
    {key:'boards',value:{projects:[{id:'p',boards:[{id:'b',lists:[{cards:[{id:'c',title:'needle',description:'detail',created:'2026-05-01'}]}]}]}]}},
    {key:'team:untrusted',value:{boards:[{id:'b',lists:[{cards:[{title:'needle'}]}]}]}}
  ];
  const db={docs:{all:()=>docs},teams:{of:()=>[]}};
  const hits=search(db,'u','needle');
  assert.deepEqual(Object.fromEntries(docs.filter(d=>d.key!=='team:untrusted').map(d=>[d.key,hits.filter(h=>h.key===d.key).length])), {
    'day:2026-01-02':3,'week:2026-W03':2,'month:2026-02':2,'quarter:2026-Q2':2,'year:2026':2,inbox:2,settings:2,boards:1
  });
  assert.deepEqual(new Set(hits.map(x=>x.kind)),new Set(['day-note','block','task','goal','note','inbox','list','countdown','exam','card']));
  assert.equal(hits[0].kind,'exam');
  assert.ok(hits.findIndex(x=>x.key==='quarter:2026-Q2')<hits.findIndex(x=>x.key==='month:2026-02'));
  assert.ok(hits.some(x=>x.href==='/project/p/b/c'));
  assert.ok(hits.every(x=>x.key!=='team:untrusted'));
});

test('a task of the lists opens by its link, also from a step; a carried block is found once', () => {
  const db = openDb(':memory:'), user = db.users.create({ email: 'c@test.dev', name: 'C', password: 'hash' }).id;
  db.docs.put(user, 'inbox', { items: [{ id: 'a/1', text: 'Statics homework', steps: [{ id: 's', text: 'Statics question 2' }] }], lists: [] }, 0);
  const block = (id, label) => ({ id, label, note: '', start: 540, end: 600, kind: 'deep' });
  db.docs.put(user, 'day:2026-12-28', { columns: [{ from: null, closedAt: 560, blocks: [block('1', 'Statics'), block('2', 'Statics review')] }, { from: 560, closedAt: null, blocks: [block('3', 'Statics')] }], tasks: [] }, 0);
  const hits = search(db, user, 'statics');
  assert.deepEqual(hits.filter((x) => x.kind === 'inbox').map((x) => x.href), ['/tasks/all?task=a%2F1', '/tasks/all?task=a%2F1']);
  assert.deepEqual(hits.filter((x) => x.kind === 'block').map((x) => x.title), ['Statics', 'Statics review']);
});

test('snippets use the same contextual lowercase as the full search and preserve original offsets', () => {
  const prefix = '😀e\u0301İ'.repeat(1100);
  const text = prefix + ' ΟΣ ' + 'x'.repeat(120);
  const expected = '…' + [...prefix].slice(-29).join('') + ' ΟΣ ' + 'x'.repeat(47) + '…';
  assert.equal(snippet(text, [normalize('ΟΣ')]), expected);
  const db = { docs: { all: () => [{ key: 'day:2026-01-01', value: { notes: text } }] }, teams: { of: () => [] } };
  assert.equal(search(db, 'u', 'ΟΣ xx')[0].snippet, expected);
});

test('long ASCII snippets center on the first match regardless of query order', () => {
  const text = 'x'.repeat(8000) + 'first second' + 'y'.repeat(200);
  assert.equal(snippet(text, ['second', 'first']), '…' + 'x'.repeat(30) + 'first second' + 'y'.repeat(38) + '…');
});
test('looking in text that is not folded finds what folding it finds', () => {
  const pieces = [...'aAiIİıŞşsSçcğgÖoüz09-&.*(]^/âéK≠Σ ', '\u0307', '\u0327', '\u0301', '🙂'];
  let seed = 11;
  const pick = (n) => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) % n;
  const write = (n) => Array.from({ length: n }, () => pieces[pick(pieces.length)]).join('');
  let found = 0;
  for (let i = 0; i < 20_000; i++) {
    const text = write(pick(14));
    const term = normalize(pick(2) ? text.slice(pick(5), 5 + pick(6)) : write(1 + pick(3))).trim().split(/\s+/)[0];
    const pattern = term && termPattern(term);
    if (!pattern) continue;
    const there = normalize(text).includes(term);
    if (there) found++;
    assert.equal(pattern.test(text), there, JSON.stringify([text, term]));
    if (there) assert.ok(pattern.test(JSON.stringify(text)));
  }
  assert.ok(found > 2000);
  // only what lies below the CJK blocks can be read as ASCII
  for (let code = 0x3000; code < 0x110000; code++) {
    if (code >= 0xd800 && code < 0xe000) continue;
    if (/[ -~]/.test(normalize(String.fromCodePoint(code)))) assert.fail(code.toString(16));
  }
});
test('quotes, backslashes and the separator are found although stored JSON writes them differently', () => {
  const db = openDb(':memory:'), a = db.users.create({ email: 'a@test.dev', name: 'A', password: 'hash' }).id;
  db.docs.put(a, 'inbox', { items: [{ id: 'q', text: 'Say "çay"', notes: 'C:\\İş\\plan' }, { id: 'z', text: 'other' }], lists: [] }, 0);
  for (const query of ['"cay"', 'say "çay', 'c:\\is', 'cay" ·', 'IS\\PLAN', 'c: pla']) assert.deepEqual(search(db, a, query).map((r) => r.title), ['Say "çay"'], query);
  for (const query of ['"plan"', 'notes', '":"']) assert.equal(search(db, a, query).length, 0, query);
});
