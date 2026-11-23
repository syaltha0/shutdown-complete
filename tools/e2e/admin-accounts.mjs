import { pushService } from '../../server/src/push.mjs';
import { weeklyMails } from '../../server/src/weekly.mjs';
import { launch } from '../lib/browser.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../../server/src/db.mjs';
import { hashPassword } from '../../server/src/password.mjs';
import { startServer, client } from '../lib/server.mjs';
const srv = await startServer();
const owner = client(srv.url), other = client(srv.url);
const password = 'Example-password-123';
const db = openDb(join(srv.dir, 'planner.db'));
const sql = new DatabaseSync(join(srv.dir, 'planner.db'));
const check = (name, actual, expected) => { assert.deepEqual(actual, expected, name); console.log('PASS ' + name); };
try {
  check('owner setup', (await owner.call('/api/auth/setup', { email: 'owner@example.test', password })).status, 200);
  const actor = (await owner.call('/api/admin/state')).body.users[0];
  const target = db.users.create({ email: 'target@example.test', name: 'Target', password: hashPassword(password), verified: true });
  const login = () => other.call('/api/auth/login', { email: target.email, password });
  check('target login', (await login()).status, 200);
  const actions = ['suspend', 'resume', 'logout', 'reset-password', 'promote', 'demote', 'delete'];
  const act = (kind, current = password, id = target.id) => owner.call(`/api/admin/users/${id}${kind === 'delete' ? '' : '/' + kind}`, { current }, kind === 'delete' ? 'DELETE' : 'POST');
  for (const kind of actions) check('non-admin forbidden ' + kind, (await other.call(`/api/admin/users/${actor.id}${kind === 'delete' ? '' : '/' + kind}`, { current: password }, kind === 'delete' ? 'DELETE' : 'POST')).status, 403);
  check('non-admin approve forbidden', (await other.call(`/api/admin/users/${actor.id}/approve`, {})).status, 403);
  for (const kind of ['delete', 'suspend', 'demote']) check('self / last admin protected ' + kind, (await act(kind, password, actor.id)).status, 400);
  const badOrigin = await fetch(srv.url + `/api/admin/users/${target.id}/suspend`, { method: 'POST', headers: { cookie: owner.cookie, origin: 'https://invalid.test', 'content-type': 'application/json' }, body: '{}' });
  check('cross-origin forbidden', badOrigin.status, 403);
  const appPassword = 'testdevicepassword';
  const hash = createHash('sha256').update(appPassword).digest('hex');
  db.appPasswords.add(target.id, 'Test device', hash);
  const davRequest = () => fetch(srv.url + '/dav/', { method: 'PROPFIND', headers: { authorization: 'Basic ' + Buffer.from(target.email + ':' + appPassword).toString('base64') } });
  check('active DAV device works', (await davRequest()).status, 207);
  const feedToken = 'a'.repeat(43);
  db.feeds.set(target.id, createHash('sha256').update(feedToken).digest('hex'), 'UTC', false);
  check('active public feed', (await fetch(srv.url + '/ics/' + feedToken + '.ics')).status, 200);
  db.users.set(target.id, { totp_enabled: 1 });
  const ticket = (await login()).body.ticket;
  db.users.set(target.id, { totp_enabled: 0 });
  check('suspend', (await act('suspend')).status, 200);
  check('open session revoked', (await other.call('/api/account')).status, 401);
  check('suspended password login generic failure', (await login()).body.error, 'wrong');
  const dav = await fetch(srv.url + '/dav/', { headers: { authorization: 'Basic ' + Buffer.from(target.email + ':' + password).toString('base64') } });
  check('suspended DAV rejected', dav.status, 401);
  check('suspended DAV app password rejected', (await davRequest()).status, 401);
  let pushes = 0;
  const push = pushService(db, { timers: false, send: async () => { pushes++; return new Response(); } });
  check('suspended test push rejected', await push.test(target.id), 'no-subscriptions');
  await push.tick();
  check('suspended push sends nothing', pushes, 0);
  let mailReads = 0, mailSends = 0;
  const weekly = weeklyMails({ db: { users: { list: () => [{ id: target.id, suspended: 1 }] }, docs: { get: () => { mailReads++; } } }, send: async () => { mailSends++; }, baseUrl: () => srv.url });
  await weekly();
  check('suspended weekly skips documents', mailReads, 0);
  check('suspended weekly sends nothing', mailSends, 0);
  check('suspended public feed', (await fetch(srv.url + '/ics/' + feedToken + '.ics')).status, 404);
  check('suspended TOTP ticket rejected', (await other.call('/api/auth/login/2fa', { ticket, code: '000000' })).status, 410);
  check('forgot remains generic', (await other.call('/api/auth/forgot', { email: target.email })).body, (await other.call('/api/auth/forgot', { email: 'unknown@example.test' })).body);
  check('resume', (await act('resume')).status, 200);
  check('resumed login', (await login()).status, 200);
  check('logout', (await act('logout')).status, 200);
  check('logout preserves DAV app password', (await davRequest()).status, 207);
  check('logout revokes sessions', (await other.call('/api/account')).status, 401);
  await login();
  check('force reset', (await act('reset-password')).status, 200);
  check('reset revokes sessions', (await other.call('/api/account')).status, 401);
  await login();
  check('reset requires change even with strong existing password', (await other.call('/api/auth/state')).body.user.mustChange, 2);
  const browser = await launch();
  try {
    const context = await browser.newContext();
    await context.addCookies([{ name: 'sc_session', value: other.cookie.split('=')[1], url: srv.url }]);
    const page = await context.newPage();
    await page.goto(srv.url);
    await page.locator('[data-view="must-change"], .auth-form input[type="password"]').first().waitFor();
    check('forced password screen has password fields', await page.locator('.auth-form input[type="password"]').count() > 0, true);
    await owner.put('settings', { setupDone: true });
    const adminContext = await browser.newContext();
    await adminContext.addCookies([{ name: 'sc_session', value: owner.cookie.split('=')[1], url: srv.url }]);
    const adminPage = await adminContext.newPage();
    await adminPage.goto(srv.url + '/settings/server');
    await adminPage.locator('.user-row button[aria-label]').first().click();
    check('account action menu displays operations', await adminPage.locator('.kb-pop button').count() >= 5, true);
    const pkUser = db.users.create({ email: 'passkey@example.test', name: 'Passkey', password: hashPassword(password), verified: true });
    const pkClient = client(srv.url);
    check('passkey user password login', (await pkClient.call('/api/auth/login', { email: pkUser.email, password })).status, 200);
    await pkClient.put('settings', { setupDone: true, lang: 'en' });
    const pkContext = await browser.newContext({ locale: 'en-US' });
    await pkContext.addCookies([{ name: 'sc_session', value: pkClient.cookie.split('=')[1], url: srv.url }]);
    const pkPage = await pkContext.newPage();
    const cdp = await pkContext.newCDPSession(pkPage);
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    await pkPage.goto(srv.url + '/settings/account');
    await pkPage.getByRole('button', { name: 'Add a passkey' }).click();
    await pkPage.getByText('Passkey added.').waitFor();
    check('real virtual passkey registered', (await pkClient.call('/api/account/passkeys')).body.length, 1);
    await act('suspend', password, pkUser.id);
    await pkContext.clearCookies();
    await pkPage.goto(srv.url + '/login');
    const rejected = pkPage.waitForResponse(r => r.url().endsWith('/api/auth/passkey') && r.request().method() === 'POST');
    await pkPage.getByRole('button', { name: 'Sign in with a passkey' }).click();
    check('suspended passkey assertion rejected', (await rejected).status(), 401);
  } finally { await browser.close(); }
  check('planner blocked until password change' , (await other.call('/api/doc/settings')).body.error, 'must-change');
  check('wrong admin password promotion', (await act('promote', 'incorrect')).status, 403);
  check('promote', (await act('promote')).status, 200);
  check('demote', (await act('demote')).status, 200);
  check('wrong admin password deletion', (await act('delete', 'incorrect')).status, 403);
  check('wrong password keeps admin session', (await owner.call('/api/admin/state')).status, 200);
  const waiting = db.users.create({ email: 'waiting@example.test', name: 'Waiting', password: hashPassword(password), approved: false });
  check('pending rejection without password', (await owner.call('/api/admin/users/' + waiting.id, {}, 'DELETE')).status, 200);
  check('pending rejection removes account', db.users.byId(waiting.id), null);
  check('active deletion still needs password', (await act('delete', '')).status, 403);
  check('normal user list omits storage scan', Object.hasOwn(db.users.list()[0], 'bytes'), false);
  const survivor = db.users.create({ email: 'survivor@example.test', name: 'Survivor', password: hashPassword(password), verified: true });
  const now = new Date().toISOString();
  for (const u of [target.id, survivor.id]) sql.prepare('INSERT INTO user_docs (user_id,key,value,version,updated_at,fmt) VALUES (?,?,?,?,?,?)').run(u, 'settings', '{"hello":true}', 1, now, 1);
  sql.prepare('INSERT INTO teams (id,owner,value,version,created_at,updated_at,fmt) VALUES (?,?,?,?,?,?,?)').run('shared', target.id, '{}', 1, now, now, 1);
  for (const u of [target.id, survivor.id]) sql.prepare('INSERT INTO team_members VALUES (?,?,?,?)').run('shared', u, u === target.id ? 'owner' : 'member', now);
  sql.prepare('INSERT INTO teams (id,owner,value,version,created_at,updated_at,fmt) VALUES (?,?,?,?,?,?,?)').run('empty-team', target.id, '{}', 1, now, now, 1);
  for (const id of ['joined-room', 'invited-room']) {
    sql.prepare('INSERT INTO rooms VALUES (?,?,?,?,?,?)').run(id, target.id, 25, now, '', now);
    sql.prepare('INSERT INTO room_people VALUES (?,?,?)').run(id, survivor.id, id === 'joined-room' ? 1 : 0);
  }
  const before = sql.prepare('SELECT * FROM user_docs WHERE user_id=?').all(survivor.id);
  const row = (await owner.call('/api/admin/state')).body.users.find(u => u.id === target.id);
  check('document bytes', row.bytes, Buffer.byteLength('{"hello":true}'));
  assert.ok(row.lastSeen);
  check('delete', (await act('delete')).status, 200);
  check('survivor document unchanged', sql.prepare('SELECT * FROM user_docs WHERE user_id=?').all(survivor.id), before);
  check('shared team preserved and ownership transferred', sql.prepare('SELECT owner FROM teams WHERE id=?').get('shared').owner, survivor.id);
  for (const { name } of sql.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()) {
    const columns = sql.prepare(`PRAGMA table_info("${name}")`).all().map(c => c.name).filter(c => ['user_id', 'owner', 'host', 'created_by', 'a', 'b', 'requested_by'].includes(c));
    for (const col of columns) check(`deleted references ${name}.${col}`, sql.prepare(`SELECT count(*) AS n FROM "${name}" WHERE "${col}"=?`).get(target.id).n, 0);
  }
  check('empty team deleted', sql.prepare('SELECT count(*) n FROM teams WHERE id=?').get('empty-team').n, 0);
  check('joined member becomes host', sql.prepare('SELECT host FROM rooms WHERE id=?').get('joined-room').host, survivor.id);
  check('invited-only room deleted', sql.prepare('SELECT count(*) n FROM rooms WHERE id=?').get('invited-room').n, 0);
  db.users.set(survivor.id, { is_admin: 1 });
  const peer = client(srv.url);
  await peer.call('/api/auth/login', { email: survivor.email, password });
  const results = await Promise.all([owner.call('/api/admin/users/' + survivor.id + '/demote', { current: password }), peer.call('/api/admin/users/' + actor.id + '/demote', { current: password })]);
  check('concurrent demotions keep one active admin', db.users.list().filter(u => u.is_admin && !u.suspended).length, 1);
  check('only one concurrent demotion succeeds', results.filter(r => r.status === 200).length, 1);
  check('deleted user absent', db.users.byId(target.id), null);
  check('foreign keys consistent', sql.prepare('PRAGMA foreign_key_check').all(), []);
} finally { sql.close(); db.close(); srv.stop(); await srv.exited; }

// Verify suspended reset requests with SMTP enabled and a working delivery control.
const { createServer } = await import('node:net');
let envelope = '', message = '';
const sockets = new Set();
const smtp = createServer(socket => {
 sockets.add(socket); socket.on('close',()=>sockets.delete(socket));
 socket.write('220 localhost test\r\n');
 let buffer = '', data = false;
 socket.on('data', chunk => {
  buffer += chunk;
  while(buffer.includes('\r\n')) {
   const pos = buffer.indexOf('\r\n'), line = buffer.slice(0,pos); buffer = buffer.slice(pos+2);
   if(data) { if(line === '.') { data = false; socket.write('250 accepted\r\n'); } else message += line+'\n'; }
   else if(line.startsWith('EHLO')) socket.write('250 localhost\r\n');
   else if(line === 'DATA') { data = true; socket.write('354 continue\r\n'); }
   else if(line === 'QUIT') socket.end('221 bye\r\n');
   else { if(line.startsWith('RCPT TO:')) envelope += line; socket.write('250 ok\r\n'); }
  }
 });
});
await new Promise(resolve=>smtp.listen(0,'127.0.0.1',resolve));
let mailServer;
try {
 mailServer = await startServer({env:{SMTP_URL:'smtp://127.0.0.1:'+smtp.address().port}});
 const owner = client(mailServer.url);
 assert.equal((await owner.call('/api/auth/setup',{email:'mailowner@example.test',password})).status,200);
 const mailDb = openDb(join(mailServer.dir,'planner.db'));
 try {
  const active=mailDb.users.create({email:'active@example.test',name:'Active',password:hashPassword(password),verified:true});
  const suspended=mailDb.users.create({email:'suspended@example.test',name:'Suspended',password:hashPassword(password),verified:true});
  mailDb.users.set(suspended.id,{suspended:1});
  const activeReply=await owner.call('/api/auth/forgot',{email:active.email});
  await new Promise(r=>setTimeout(r,500));
  assert.ok(envelope.includes(active.email));
  envelope=''; message='';
  const suspendedReply=await owner.call('/api/auth/forgot',{email:suspended.email});
  assert.equal(suspendedReply.status,activeReply.status); assert.deepEqual(suspendedReply.body,activeReply.body);
  await new Promise(r=>setTimeout(r,500));
  assert.equal(envelope,''); assert.equal(message,'');
  console.log('PASS SMTP-enabled suspended forgot sends no mail and keeps identical response');
 } finally {mailDb.close();}
} finally {await mailServer?.stop(); for(const socket of sockets)socket.destroy(); await new Promise(r=>smtp.close(r));}
