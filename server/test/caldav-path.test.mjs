import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Hono } from 'hono';
import { sha256 } from '../src/auth.mjs';
import { davRoutes } from '../src/caldav.mjs';
import { openDb } from '../src/db.mjs';

test('CalDAV reads a percent-encoded task name in GET and multiget', async (t) => {
  const db = openDb(':memory:');
  t.after(() => db.close());
  const user = db.users.create({ email: 'planner@example.test', name: 'Planner', password: 'unused' });
  const app = new Hono();
  const dav = davRoutes(app, { db, sha256, clientIp: () => 'loopback' });
  const password = dav.create(user.id, 'Test calendar');
  const headers = { authorization: 'Basic ' + Buffer.from(`${user.email}:${password}`).toString('base64') };
  const name = '50% complete.ics';
  const list = `/dav/calendars/${user.id}/inbox/`;
  const href = list + encodeURIComponent(name);
  db.docs.put(user.id, 'inbox', { items: [{ id: 'meeting', href: name, text: 'Plan the meeting', done: false }] }, 0);

  const get = await app.request(href, { headers });
  assert.equal(get.status, 200);
  assert.match(await get.text(), /SUMMARY:Plan the meeting/);

  const report = await app.request(list, {
    method: 'REPORT',
    headers,
    body: `<c:calendar-multiget xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:d="DAV:"><d:prop><c:calendar-data/></d:prop><d:href>${href}</d:href></c:calendar-multiget>`,
  });
  assert.equal(report.status, 207);
  const xml = await report.text();
  assert.ok(xml.includes(`<d:href>${href}</d:href>`));
  assert.match(xml, /SUMMARY:Plan the meeting/);
});

test('a list made or renamed from an app is called what was typed there', async (t) => {
  const db = openDb(':memory:');
  t.after(() => db.close());
  const user = db.users.create({ email: 'planner@example.test', name: 'Planner', password: 'unused' });
  const app = new Hono();
  const dav = davRoutes(app, { db, sha256, clientIp: () => 'loopback' });
  const headers = { authorization: 'Basic ' + Buffer.from(`${user.email}:${dav.create(user.id, 'Phone')}`).toString('base64') };
  const send = (method, name) => app.request(`/dav/calendars/${user.id}/rd/`, { method, headers, body: `<x xmlns:d="DAV:"><d:set><d:prop><d:displayname>${name}</d:displayname></d:prop></d:set></x>` });
  const names = () => db.docs.get(user.id, 'inbox').value.lists.map((l) => l.name);
  assert.equal((await send('MKCALENDAR', 'R&amp;D &lt;lab&gt;')).status, 201);
  assert.deepEqual(names(), ['R&D <lab>']);
  assert.equal((await send('PROPPATCH', '<![CDATA[Ev & bahçe]]>')).status, 207);
  assert.deepEqual(names(), ['Ev & bahçe']);
  assert.equal((await send('PROPPATCH', 'Caf&#233; &amp;amp;')).status, 207);
  assert.deepEqual(names(), ['Café &amp;']);
});
