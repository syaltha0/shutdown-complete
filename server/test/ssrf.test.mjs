import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { feedProblem, forgetFeed, loadFeed, privateAllowed } from '../src/calendar.mjs';
import { guardedFetch, privateAddress } from '../src/safefetch.mjs';
import { openDb } from '../src/db.mjs';
import { davSync } from '../src/davsync.mjs';

test('IPv6 spellings of private and local addresses are private (the hex form of ::ffff:127.0.0.1 slipped through)', () => {
  for (const ip of ['::1', '::', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a00:1', '::ffff:c0a8:101', '::7f00:1', '64:ff9b::7f00:1', '64:ff9b::a9fe:a9fe',
    '2002:7f00:1::', '2002:a00:1::1', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'fe81::1', 'febf::1', 'fec0::1', 'ff02::1', '2001:0:4136:e378:8000:63bf:3fff:fdd2',
    '0:0:0:0:0:ffff:7f00:1', '169.254.169.254', '100.64.0.1', '198.18.0.1', '224.0.0.1', '0.0.0.0']) assert.equal(privateAddress(ip), true, ip);
  for (const ip of ['8.8.8.8', '93.184.216.34', '2606:4700:4700::1111', '2001:4860:4860::8888', '::ffff:808:808', '::ffff:8.8.8.8', '64:ff9b::808:808']) assert.equal(privateAddress(ip), false, ip);
});

test('a feed address in IPv6 brackets is refused when it names this machine or a private network', async () => {
  const prev = { a: process.env.CALENDAR_ALLOW_PRIVATE, h: process.env.CALENDAR_PRIVATE_HOSTS };
  delete process.env.CALENDAR_ALLOW_PRIVATE; delete process.env.CALENDAR_PRIVATE_HOSTS;
  try {
    for (const u of ['http://[::ffff:127.0.0.1]/a.ics', 'http://[::ffff:7f00:1]/a.ics', 'http://[::1]/a.ics', 'http://[::ffff:a9fe:a9fe]/', 'http://[fd00::1]/', 'http://2130706433/', 'http://0x7f.1/', 'webcal://127.0.0.1/a.ics']) {
      assert.equal(await feedProblem(u), 'private', u);
    }
  } finally {
    if (prev.a !== undefined) process.env.CALENDAR_ALLOW_PRIVATE = prev.a;
    if (prev.h !== undefined) process.env.CALENDAR_PRIVATE_HOSTS = prev.h;
  }
});

test('the address connected to is checked, so a name that turns private after the first look (DNS rebinding) is refused', async () => {
  let asked = 0;
  const rebind = (host, opts, cb) => { asked++; cb(null, [{ address: '127.0.0.1', family: 4 }]); };
  await assert.rejects(guardedFetch('http://calendar.example.test/a.ics', { resolve: rebind }), { code: 'private' });
  assert.equal(asked, 1);
  const mixed = (host, opts, cb) => cb(null, [{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.5', family: 4 }]);
  await assert.rejects(guardedFetch('http://calendar.example.test/a.ics', { resolve: mixed }), { code: 'private' });
  await assert.rejects(guardedFetch('http://[::ffff:7f00:1]:9/'), { code: 'private' });
});

test('with the owner\'s grant a local server is reached; its answer is read with a size cap and compression', async () => {
  const srv = createServer((req, res) => {
    if (req.url === '/big') { res.end('x'.repeat(2000)); return; }
    if (req.url === '/gz') { res.writeHead(200, { 'content-encoding': 'gzip' }); res.end(gzipSync('BEGIN:VCALENDAR\r\nEND:VCALENDAR')); return; }
    if (req.url === '/bomb') { res.writeHead(200, { 'content-encoding': 'gzip' }); res.end(gzipSync('y'.repeat(1_000_000))); return; }
    res.writeHead(302, { location: '/gz' }); res.end();
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://localhost:${srv.address().port}`;
  try {
    await assert.rejects(guardedFetch(`${base}/gz`), { code: 'private' });
    const ok = await guardedFetch(`${base}/gz`, { allowPrivate: true });
    assert.equal(ok.status, 200);
    assert.match(ok.body.toString(), /BEGIN:VCALENDAR/);
    assert.equal((await guardedFetch(base + '/', { allowPrivate: true })).headers.location, '/gz');
    await assert.rejects(guardedFetch(`${base}/big`, { allowPrivate: true, maxBytes: 1000 }), { code: 'too-big' });
    await assert.rejects(guardedFetch(`${base}/bomb`, { allowPrivate: true, maxBytes: 100_000 }), { code: 'too-big' });
  } finally { srv.close(); srv.closeAllConnections?.(); }
});

const SAMPLE_ICS = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:ssrf-policy-1\r\nSUMMARY:Standup\r\nDTSTART:20261210T090000Z\r\nDTEND:20261210T093000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';

function setCalendarEnv(t, { allow, hosts } = {}) {
  const prev = { allow: process.env.CALENDAR_ALLOW_PRIVATE, hosts: process.env.CALENDAR_PRIVATE_HOSTS };
  if (allow === undefined) delete process.env.CALENDAR_ALLOW_PRIVATE; else process.env.CALENDAR_ALLOW_PRIVATE = allow;
  if (hosts === undefined) delete process.env.CALENDAR_PRIVATE_HOSTS; else process.env.CALENDAR_PRIVATE_HOSTS = hosts;
  t.after(() => {
    if (prev.allow === undefined) delete process.env.CALENDAR_ALLOW_PRIVATE; else process.env.CALENDAR_ALLOW_PRIVATE = prev.allow;
    if (prev.hosts === undefined) delete process.env.CALENDAR_PRIVATE_HOSTS; else process.env.CALENDAR_PRIVATE_HOSTS = prev.hosts;
  });
}

async function listenLocal(t, handler) {
  const srv = createServer(handler);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => { srv.close(); srv.closeAllConnections?.(); });
  return srv.address().port;
}

test('unset private-calendar grants deny private destinations', async (t) => {
  setCalendarEnv(t, {});
  let hits = 0;
  const port = await listenLocal(t, (req, res) => { hits++; res.end(SAMPLE_ICS); });
  const url = `http://127.0.0.1:${port}/private.ics`;
  t.after(() => forgetFeed(url));

  assert.equal(privateAllowed('127.0.0.1'), false);
  assert.equal(privateAllowed('localhost'), false);
  assert.equal(privateAllowed('cloud.internal'), false);
  assert.equal(await feedProblem(url), 'private');
  await assert.rejects(loadFeed(url), { code: 'private' });
  assert.equal(hits, 0);
});

test('exact CALENDAR_PRIVATE_HOSTS grant allows that host on any HTTP(S) port and keeps feeds working', async (t) => {
  setCalendarEnv(t, { hosts: '127.0.0.1' });
  const portA = await listenLocal(t, (req, res) => { res.end(SAMPLE_ICS); });
  const portB = await listenLocal(t, (req, res) => { res.end(SAMPLE_ICS); });
  const urlA = `http://127.0.0.1:${portA}/a.ics`;
  const urlB = `http://127.0.0.1:${portB}/b.ics`;
  t.after(() => { forgetFeed(urlA); forgetFeed(urlB); });

  assert.equal(privateAllowed('127.0.0.1'), true);
  assert.equal(privateAllowed('localhost'), false);
  assert.equal(privateAllowed('other.internal'), false);
  assert.equal(await feedProblem(urlA), null);
  assert.equal(await feedProblem(urlB), null);

  const feedA = await loadFeed(urlA);
  const feedB = await loadFeed(urlB);
  assert.equal(feedA[0]?.title, 'Standup');
  assert.equal(feedB[0]?.title, 'Standup');

  // Broad server-wide switch permits any private host
  process.env.CALENDAR_ALLOW_PRIVATE = 'on';
  assert.equal(privateAllowed('localhost'), true);
  assert.equal(privateAllowed('other.internal'), true);
});

test('redirect from an allowlisted private host to an unrelated private host stays blocked', async (t) => {
  setCalendarEnv(t, { hosts: '127.0.0.1' });
  let allowedHits = 0, targetHits = 0;
  const targetPort = await listenLocal(t, (req, res) => { targetHits++; res.end(SAMPLE_ICS); });
  const allowedPort = await listenLocal(t, (req, res) => {
    allowedHits++;
    res.writeHead(302, { location: `http://localhost:${targetPort}/secret.ics` });
    res.end();
  });
  const url = `http://127.0.0.1:${allowedPort}/redirect.ics`;
  t.after(() => forgetFeed(url));

  await assert.rejects(loadFeed(url), { code: 'private' });
  assert.equal(allowedHits, 1);
  assert.equal(targetHits, 0);
});

test('DAV credentials never go to a different origin than the configured server', async (t) => {
  setCalendarEnv(t, {});
  const db = openDb(':memory:');
  const user = db.users.create({ email: 'dav-origin@example.test', name: 'DAV', password: 'unused', isAdmin: true });
  const sync = davSync({ db, feedProblem: async () => null });
  t.after(() => sync.disconnect(user.id));

  const otherRequests = [];
  const otherPort = await listenLocal(t, (req, res) => {
    otherRequests.push({ method: req.method, url: req.url, auth: req.headers.authorization });
    res.writeHead(200); res.end();
  });

  let mode = 'redirect';
  let primaryAuthCount = 0;
  const primaryPort = await listenLocal(t, (req, res) => {
    if (req.headers.authorization) primaryAuthCount++;
    if (mode === 'redirect') {
      res.writeHead(302, { location: `http://127.0.0.1:${otherPort}/remote.php/dav/` });
      res.end();
      return;
    }
    res.writeHead(207, { 'content-type': 'application/xml; charset=utf-8' });
    res.end(`<d:multistatus xmlns:d="DAV:"><d:response><d:href>/</d:href><d:propstat><d:status>HTTP/1.1 200 OK</d:status><d:prop><d:current-user-principal><d:href>http://127.0.0.1:${otherPort}/principal/</d:href></d:current-user-principal></d:prop></d:propstat></d:response></d:multistatus>`);
  });

  const primaryUrl = `http://127.0.0.1:${primaryPort}`;
  const rRedirect = await sync.connect(user.id, { url: primaryUrl, username: 'alice', password: 'secret-dav-password' }, true);
  assert.equal(rRedirect.error, 'no-caldav');
  assert.ok(primaryAuthCount > 0);
  assert.equal(otherRequests.length, 0);

  mode = 'href';
  const rHref = await sync.connect(user.id, { url: primaryUrl, username: 'alice', password: 'secret-dav-password' }, true);
  assert.equal(rHref.error, 'url');
  assert.equal(otherRequests.length, 0);
});
