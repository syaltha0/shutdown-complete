import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { openDb } from '../src/db.mjs';
import { davSync } from '../src/davsync.mjs';
import { blockIcs, eventBlock } from '../src/plansync.mjs';

const TZ = 'Europe/Istanbul';
const iso = (n = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(Date.now() + n * 86_400_000));
const utc = (date, h, m = 0) => `${date.replaceAll('-', '')}T${String(h).padStart(2, '0')}${String(m).padStart(2, '0')}00Z`;
const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const block = (id, start, end, label = id, more = {}) => ({ id, start, end, label, note: '', kind: 'deep', ...more });
const day = (...blocks) => ({ columns: [{ from: null, closedAt: null, blocks }], tasks: [], notes: 'kept', metrics: {}, shutdown: { done: false, at: null, steps: {} } });
const vevent = (uid, lines) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', `UID:${uid}`, ...lines, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');

/** A small CalDAV server with a calendar of tasks, one of events and whatever is made on it. */
async function fixture(t) {
  const db = openDb(':memory:');
  const id = db.users.create({ email: 'plan@example.test', name: 'Plan', password: 'unused', isAdmin: true }).id;
  const cals = new Map([['/home/tasks/', 'VTODO'], ['/home/personal/', 'VEVENT']]), files = new Map(), colors = new Map(), names = new Map(), requests = [];
  const bin = new Set(); // deleted calendars keep their address there for a while
  const locked = new Set(), plain = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  let n = 0, hook = null, unready = null;
  const server = createServer(async (req, res) => {
    let body = ''; for await (const chunk of req) body += chunk;
    const path = req.url, reply = (status, text = '', headers = {}) => { res.writeHead(status, headers); res.end(text); };
    requests.push(`${req.method} ${path}`);
    if (hook) { const h = hook; if (h(req.method, path)) hook = null; }
    if (req.method === 'PROPFIND') {
      if (path !== '/home/') return reply(207, '<d:multistatus><d:response><d:href>/</d:href><d:propstat><d:prop><c:calendar-home-set><d:href>/home/</d:href></c:calendar-home-set></d:prop></d:propstat></d:response></d:multistatus>');
      return reply(207, `<d:multistatus>${[...cals].map(([p, comp]) => `<d:response><d:href>${p}</d:href><d:propstat><d:prop><d:resourcetype><c:calendar/></d:resourcetype><d:displayname>${xml(names.get(p) ?? p.split('/')[2])}</d:displayname>${colors.has(p) ? `<ic:calendar-color>${colors.get(p)}</ic:calendar-color>` : ''}<c:supported-calendar-component-set><c:comp name="${comp}"/></c:supported-calendar-component-set></d:prop></d:propstat></d:response>`).join('')}</d:multistatus>`);
    }
    if (req.method === 'MKCALENDAR') { if (cals.has(path) || bin.has(path)) return reply(405); cals.set(path, /name="(\w+)"/.exec(body)[1]); names.set(path, plain(/displayname>([^<]*)</.exec(body)[1])); return reply(201); }
    if (req.method === 'PROPPATCH') {
      const ok = !locked.has(path); if (ok) names.set(path, plain(/displayname>([^<]*)</.exec(body)[1]));
      return reply(207, `<d:multistatus><d:response><d:href>${path}</d:href><d:propstat><d:prop><d:displayname/></d:prop><d:status>HTTP/1.1 ${ok ? '200 OK' : '403 Forbidden'}</d:status></d:propstat></d:response></d:multistatus>`);
    }
    if (req.method === 'REPORT') {
      const range = /start="(\w+)" end="(\w+)"/.exec(body);
      const hit = ([p, f]) => p.startsWith(path) && (!range || ((s) => !s || (s >= range[1].slice(0, 8) && s <= range[2].slice(0, 8)))(/DTSTART[^:]*:(\d{8})/.exec(f.ics)?.[1]));
      // an empty calendar as Nextcloud answers it
      if (![...files].some(hit)) return reply(207, '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav"/>');
      return reply(207, `<d:multistatus>${[...files].filter(hit).map(([p, f]) => `<d:response><d:href>${p}</d:href><d:propstat><d:prop><d:getetag>${xml(f.etag)}</d:getetag>${p === unready ? '' : `<c:calendar-data>${xml(f.ics)}</c:calendar-data>`}</d:prop></d:propstat></d:response>`).join('')}</d:multistatus>`);
    }
    const old = files.get(path);
    if (req.method === 'GET') return old ? reply(200, old.ics, { etag: old.etag }) : reply(404);
    if ((req.headers['if-none-match'] === '*' && old) || (req.headers['if-match'] && req.headers['if-match'] !== old?.etag)) return reply(412);
    if (req.method === 'PUT') { const etag = `"${++n}"`; files.set(path, { ics: body, etag }); return reply(old ? 204 : 201, '', { etag }); }
    if (req.method === 'DELETE') { if (cals.delete(path)) { for (const p of files.keys()) if (p.startsWith(path)) files.delete(p); return reply(204); } return reply(files.delete(path) ? 204 : 404); }
    reply(405);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  let told = 0;
  const syncer = davSync({ db, feedProblem: async () => null, onDays: () => told++ });
  t.after(async () => { syncer.disconnect(id); await new Promise((r) => server.close(r)); });
  const put = (date, value) => assert.ok(db.docs.put(id, `day:${date}`, value, db.docs.get(id, `day:${date}`)?.version ?? 0).doc);
  const get = (date) => db.docs.get(id, `day:${date}`)?.value;
  const blocks = (date) => get(date)?.columns.at(-1).blocks ?? [];
  const edit = (path, fn) => files.set(path, { ics: fn(files.get(path).ics), etag: `"${++n}"` });
  const sync = async () => { assert.deepEqual(await syncer.sync(id), { ok: true }); };
  const connect = async () => { const r = await syncer.connect(id, { url, username: 'u', password: 'p', timezone: TZ }, true); assert.ok(r.ok, JSON.stringify(r)); await sync(); };
  return { bin, colors, names, locked, db, id, syncer, files, cals, requests, put, get, blocks, edit, sync, connect, told: () => told, hook: (h) => { hook = h; }, hide: (p) => { unready = p; }, touch: (path, ics) => files.set(path, { ics, etag: `"${++n}"` }) };
}
const P = '/home/sc-time-blocks/';

test('linking makes a calendar of the blocks, in the zone of the device', async (t) => {
  const f = await fixture(t), d = iso(1);
  f.put(d, day(block('a', 9 * 60, 10 * 60 + 30, 'Write, edit', { note: 'one\ntwo' })));
  await f.connect();
  assert.equal(f.cals.get(P), 'VEVENT');
  const { ics } = f.files.get(`${P}a.ics`);
  assert.match(ics, new RegExp(`DTSTART:${utc(d, 6)}\r\nDTEND:${utc(d, 7, 30)}\r\nSUMMARY:Write\\\\, edit\r\nDESCRIPTION:one\\\\ntwo\r\nCATEGORIES:deep`));
  const s = f.syncer.status(f.id);
  assert.equal(s.plan, true);
  assert.deepEqual(s.calendars, [{ id: 'nc-personal', name: 'personal', shown: true }]);
  f.requests.length = 0;
  await f.sync();
  assert.ok(!f.requests.some((r) => /^(PUT|DELETE|GET)/.test(r)), 'nothing changed, nothing is sent');
});

test('an event moved, renamed or added there changes the plan here and keeps the rest of the block and the day', async (t) => {
  const f = await fixture(t), d = iso(1), e = iso(3);
  f.put(d, day(block('a', 540, 600, 'Old', { subject: 'Maths' })));
  await f.connect();
  f.edit(`${P}a.ics`, (ics) => ics.replace('SUMMARY:Old', 'SUMMARY:New').replace(/DTSTART.*/, `DTSTART;TZID=${TZ}:${e.replaceAll('-', '')}T140000`).replace(/DTEND.*/, `DTEND;TZID=${TZ}:${e.replaceAll('-', '')}T150000`).replace('END:VEVENT', 'LOCATION:Library\r\nEND:VEVENT'));
  f.touch(`${P}phone.ics`, vevent('phone-1', [`DTSTART:${utc(d, 5)}`, 'DURATION:PT45M', 'SUMMARY:Run']));
  f.touch(`${P}all.ics`, vevent('all-day', [`DTSTART;VALUE=DATE:${d.replaceAll('-', '')}`, 'SUMMARY:Holiday']));
  f.touch(`${P}rep.ics`, vevent('rep', [`DTSTART:${utc(d, 5)}`, 'DURATION:PT45M', 'RRULE:FREQ=DAILY', 'SUMMARY:Repeats']));
  await f.sync();
  assert.deepEqual(f.blocks(e), [{ id: 'a', start: 840, end: 900, label: 'New', note: '', kind: 'deep', subject: 'Maths' }]);
  assert.deepEqual(f.blocks(d).map((b) => [b.start, b.end, b.label, b.kind]), [[480, 525, 'Run', 'meeting']]);
  assert.equal(f.get(d).notes, 'kept');
  assert.ok(f.told() > 0);
  // a change here keeps what the other app added
  f.put(e, day(block('a', 840, 930, 'New')));
  await f.sync();
  assert.match(f.files.get(`${P}a.ics`).ics, /LOCATION:Library/);
  assert.match(f.files.get(`${P}a.ics`).ics, new RegExp(`DTEND:${utc(e, 12, 30)}`));
  assert.equal(f.files.size, 4);
});

test('deletions go both ways; an event moved far ahead is not taken for a deleted one', async (t) => {
  const f = await fixture(t), d = iso(1), far = iso(90);
  f.put(d, day(block('a', 540, 600), block('b', 600, 660), block('c', 700, 760), block('d', 800, 860)));
  await f.connect();
  f.files.delete(`${P}a.ics`);
  f.put(d, day(block('a', 540, 600), block('c', 700, 760), block('d', 800, 860)));
  f.edit(`${P}c.ics`, (ics) => ics.replace(/DTSTART.*/, `DTSTART:${utc(far, 9)}`).replace(/DTEND.*/, `DTEND:${utc(far, 10)}`));
  f.hide(`${P}d.ics`);
  await f.sync();
  assert.deepEqual(f.blocks(d).map((b) => b.id), ['d']);
  assert.ok(!f.files.has(`${P}b.ics`));
  assert.deepEqual(f.blocks(far).map((b) => b.id), ['c']);
  assert.ok(f.files.has(`${P}c.ics`));
});

test('when both sides changed a block the plan here wins; a block edited while the sync runs is not overwritten', async (t) => {
  const f = await fixture(t), d = iso(2);
  f.put(d, day(block('a', 540, 600), block('b', 660, 720)));
  await f.connect();
  f.edit(`${P}a.ics`, (ics) => ics.replace('SUMMARY:a', 'SUMMARY:theirs'));
  f.edit(`${P}b.ics`, (ics) => ics.replace('SUMMARY:b', 'SUMMARY:theirs'));
  f.put(d, day(block('a', 540, 600, 'mine'), block('b', 660, 720)));
  f.hook((method) => { if (method !== 'PUT') return false; f.put(d, day(block('a', 540, 600, 'mine'), block('b', 660, 720, 'typed now'))); return true; });
  assert.deepEqual(await f.syncer.sync(f.id), { ok: false, error: 'busy' });
  assert.equal(f.blocks(d)[1].label, 'typed now');
  await f.sync();
  assert.match(f.files.get(`${P}a.ics`).ics, /SUMMARY:mine/);
  assert.match(f.files.get(`${P}b.ics`).ics, /SUMMARY:typed now/);
});

test('the calendar deleted there stops the sync and leaves the plan alone; a new link takes the calendar up again', async (t) => {
  const f = await fixture(t), d = iso(1);
  f.put(d, day(block('a', 540, 600)));
  await f.connect();
  f.touch(`${P}own.ics`, vevent('own', [`DTSTART:${utc(d, 9)}`, `DTEND:${utc(d, 10)}`, 'SUMMARY:Theirs']));
  await f.sync();
  await f.connect();
  assert.equal(f.blocks(d).length, 2, 'linking again does not double the blocks');
  assert.equal(f.files.size, 2);
  f.cals.delete(P); f.files.clear(); f.bin.add(P);
  await f.sync();
  assert.equal(f.blocks(d).length, 2);
  assert.equal(f.syncer.status(f.id).plan, false);
  await f.sync();
  assert.equal([...f.cals.keys()].filter((p) => p.startsWith('/home/sc-time')).length, 0);
  assert.ok(f.syncer.choose(f.id, { plan: true }));
  await f.sync();
  assert.deepEqual([...f.files.keys()].map((p) => p.split('/')[2]), ['sc-time-blocks-2', 'sc-time-blocks-2']);
  assert.deepEqual(f.syncer.status(f.id).calendars.map((c) => c.name), ['personal']);
});

test('a redrawn day keeps its morning; blocks of private tasks are marked and events already there are not sent back', async (t) => {
  const f = await fixture(t), d = iso(0);
  const v = day();
  v.columns = [{ from: null, closedAt: 600, blocks: [block('m', 480, 540), block('cut', 570, 660)] }, { from: 600, closedAt: null, blocks: [block('later', 700, 760, 'x', { task: { id: 'secret' } }), block('ev', 800, 860, 'Meeting', { source: { calendar: 'nc-personal', uid: 'u', date: d } })] }];
  v.tasks = [{ id: 'secret', text: 'x', done: false, privacy: 'PRIVATE' }];
  f.put(d, v);
  await f.connect();
  assert.deepEqual([...f.files.keys()].sort(), ['cut', 'later', 'm'].map((x) => `${P}${x}.ics`));
  assert.match(f.files.get(`${P}cut.ics`).ics, new RegExp(`DTEND:${utc(d, 7)}`));
  assert.match(f.files.get(`${P}later.ics`).ics, /CLASS:PRIVATE/);
});

test('calendars are shown or hidden by choice, and a failing one is named', async (t) => {
  const f = await fixture(t), d = iso(1);
  f.touch('/home/personal/x.ics', vevent('x', [`DTSTART:${utc(d, 9)}`, `DTEND:${utc(d, 10)}`, 'SUMMARY:Dentist']));
  assert.equal(f.syncer.shows(f.id), false);
  await f.connect();
  assert.equal(f.syncer.shows(f.id), true);
  const [cal] = await f.syncer.eventsBetween(f.id, d, d);
  assert.equal(cal.id, 'nc-personal'); assert.match(cal.ics, /Dentist/);
  assert.equal(f.syncer.choose(f.id, { id: 'nc-missing', shown: true }), false);
  assert.equal(f.syncer.choose(f.id, { id: 'nc-personal', shown: false }), true);
  assert.deepEqual(await f.syncer.eventsBetween(f.id, d, d), []);
  assert.equal(f.syncer.shows(f.id), false);
});

test('an event in the small hours belongs to the planning day before', () => {
  const ics = blockIcs('n@shutdown-complete', '2026-03-01', block('n', 1500, 1560), false, TZ);
  const e = eventBlock(ics, TZ, 180);
  assert.deepEqual([e.date, e.start, e.end], ['2026-03-01', 1500, 1560]);
});

test('the weekly schedule reaches the calendar before its days are opened, and opening one changes nothing there', async (t) => {
  const f = await fixture(t), all = [0, 1, 2, 3, 4, 5, 6];
  const rule = { id: 'gym', label: 'Gym', note: '', kind: 'personal', start: 1080, end: 1140, days: all, since: iso(1), until: iso(3) };
  const settings = (schedule) => f.db.docs.put(f.id, 'settings', { schedule }, f.db.docs.get(f.id, 'settings')?.version ?? 0);
  settings([rule]);
  await f.connect();
  const path = (n) => `${P}gym-${iso(n)}.ics`;
  assert.deepEqual([...f.files.keys()].sort(), [path(1), path(2), path(3)].sort());
  assert.equal(f.get(iso(1)), undefined, 'syncing does not make the days');
  // one is moved there: that day now exists, with the block where it was put
  f.edit(path(2), (ics) => ics.replace(/DTSTART.*/, `DTSTART:${utc(iso(2), 5)}`).replace(/DTEND.*/, `DTEND:${utc(iso(2), 6)}`));
  // another is deleted there: it does not come back
  f.files.delete(path(3));
  await f.sync();
  assert.deepEqual(f.blocks(iso(2)).map((b) => [b.id, b.start]), [[`gym-${iso(2)}`, 480]]);
  assert.deepEqual([f.blocks(iso(3)), f.get(iso(3)).repeats], [[], ['gym']]);
  f.requests.length = 0;
  await f.sync();
  assert.ok(!f.requests.some((r) => /^(PUT|DELETE)/.test(r)), f.requests.join());
  // a rule changed here moves the days still unopened, and one taken away empties them
  settings([{ ...rule, start: 1020, end: 1080 }]);
  await f.sync();
  assert.match(f.files.get(path(1)).ics, new RegExp(`DTSTART:${utc(iso(1), 14)}`));
  settings([]);
  await f.sync();
  assert.deepEqual([...f.files.keys()], [path(2)]);
});

test('a list follows the colour of its calendar, but keeps one chosen here until the calendar changes', async (t) => {
  const f = await fixture(t), L = '/home/tasks/';
  const color = () => f.db.docs.get(f.id, 'inbox').value.lists.find((l) => l.id === 'tasks').color;
  const choose = (c) => { const cur = f.db.docs.get(f.id, 'inbox'); f.db.docs.put(f.id, 'inbox', { ...cur.value, lists: cur.value.lists.map((l) => (l.id === 'tasks' ? { ...l, color: c } : l)) }, cur.version); };
  const forget = () => { const l = f.db.davLinks.get(f.id), { tints, ...state } = l.state; f.db.davLinks.saveState(f.id, state, null); };
  f.colors.set(L, '#7c31cc');
  await f.connect();
  assert.equal(color(), 'violet');
  choose('red'); await f.sync();
  assert.equal(color(), 'red');
  f.colors.set(L, '#31CC7CFF'); await f.sync();
  assert.equal(color(), 'green');
  // lists linked before this was known: only a grey one, which a violet or a bright green used to become, is caught up
  choose('grey'); forget(); await f.sync();
  assert.equal(color(), 'green');
  choose('blue'); forget(); await f.sync();
  assert.equal(color(), 'blue');
  choose('grey'); await f.sync();
  assert.equal(color(), 'grey', 'grey chosen on purpose stays');
});

test('a list and its calendar take each other\'s new name; linking renames nothing', async (t) => {
  const f = await fixture(t), P = '/home/tasks/';
  const inbox = () => f.db.docs.get(f.id, 'inbox'), name = () => inbox().value.lists.find((l) => l.id === 'tasks').name;
  const call = (to) => { const d = inbox(); assert.ok(f.db.docs.put(f.id, 'inbox', { ...d.value, lists: d.value.lists.map((l) => (l.id === 'tasks' ? { ...l, name: to } : l)) }, d.version).doc); };
  f.names.set(P, 'Errands');
  await f.connect(); assert.equal(name(), 'Errands');
  // linked before names were kept, with another name here: both stay as they are
  call('Chores'); const l = f.db.davLinks.get(f.id), { names, ...state } = l.state; f.db.davLinks.saveState(f.id, state, null);
  await f.sync(); assert.deepEqual([name(), f.names.get(P)], ['Chores', 'Errands']);
  call('Home & garden'); await f.sync(); assert.equal(f.names.get(P), 'Home & garden');
  f.names.set(P, 'House'); await f.sync(); assert.equal(name(), 'House');
  f.names.set(P, 'There'); call('Here'); await f.sync(); assert.deepEqual([name(), f.names.get(P)], ['Here', 'Here'], 'both changed: this one');
  f.locked.add(P); call('Mine'); await f.sync(); f.requests.length = 0; await f.sync();
  assert.deepEqual([name(), f.names.get(P)], ['Mine', 'Here']);
  assert.ok(!f.requests.some((r) => r.startsWith('PROPPATCH')), 'a name that may not be changed there is not tried again and again');
});

test('a series with explicit dates cannot become one editable block', () => {
  const series = vevent('extra', ['DTSTART:20261201T090000Z', 'DURATION:PT1H', 'RDATE:20261203T090000Z']);
  assert.equal(eventBlock(series, TZ).date, null);
});
