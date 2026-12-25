import assert from 'node:assert/strict';
import {startServer,client} from '../lib/server.mjs';
import {demoAccount} from '../lib/demo.mjs';
import {launch} from '../lib/browser.mjs';
import {mkdirSync} from 'node:fs';
const server=await startServer({env:{SOURCE_URL:'https://example.invalid/a/b'}});let browser;
try {
 const admin=await demoAccount(client(server.url));const normal=await demoAccount(client(server.url),{lang:'tr'});
 assert.equal((await normal.call('/api/admin/server-status')).status,403);
 for (const kind of ['email','push']) assert.equal((await normal.call('/api/admin/test-'+kind,{})).status,403);
 const origin = await fetch(server.url+'/api/admin/test-push',{method:'POST',headers:{cookie:admin.cookie,origin:'https://example.invalid'}});
 assert.equal(origin.status,403);
 let r=await admin.call('/api/admin/server-status');assert.equal(r.status,200);assert.ok(r.body.warnings.includes('appUrlMissing'));assert.ok(r.body.warnings.includes('backupOld'));assert.equal(r.body.accounts,2);
 const text=JSON.stringify(r.body);for(const secret of ['@','password','token','endpoint',server.dir])if(secret)assert.ok(!text.includes(secret));
 assert.equal((await admin.call('/api/admin/backups',{})).status,200);r=await admin.call('/api/admin/server-status');assert.equal(r.body.backup.attempt.ok,true);assert.ok(r.body.backup.last.size>0);
 const copies = (await admin.call('/api/admin/backups')).body.list;
 assert.ok(copies.length); const copy = copies[0];
 const download = await fetch(server.url+'/api/admin/backups/'+copy.name,{headers:{cookie:admin.cookie}});
 assert.equal(download.status,200); assert.match(download.headers.get('content-disposition'),/^attachment;/);
 assert.equal(download.headers.get('cache-control'),'no-store'); assert.equal((await download.arrayBuffer()).byteLength,copy.size);
 for (const path of ['/api/admin/backups','/api/admin/backups/'+copy.name]) assert.equal((await normal.call(path)).status,403);
 for (const name of ['..%2fx','../x','%2e%2e%5cx','%252e%252e%252fx','unknown.db.gz','C:%5cbackup.db.gz']) {
   const result = await admin.call('/api/admin/backups/'+name); assert.ok([400,404].includes(result.status),name+': '+result.status);
 }
 browser=await launch();mkdirSync('reports/shots/server-status',{recursive:true});
 for(const lang of ['en','tr'])for(const theme of ['light','dark'])for(const width of [1440,390]){
 const settings=(await admin.get('settings')).value; await admin.put('settings',{...settings,lang});
 const ctx=await browser.newContext({viewport:{width,height:1000},colorScheme:theme});await ctx.addCookies([{name:'sc_session',value:admin.cookie.split('=')[1],url:server.url}]);const page=await ctx.newPage();await page.goto(server.url);await page.evaluate(({lang,theme})=>{localStorage.setItem('sc-lang',lang);localStorage.setItem('sc-theme',theme);},{lang,theme});await page.goto(server.url+'/settings/status');await page.getByText(lang==='tr'?'Sunucu durumu':'Server status',{exact:true}).first().waitFor();await page.goto(server.url+'/settings/server');await page.locator('#status-health').waitFor();for(const id of ['status-backup','status-health','status-storage','status-connections'])assert.equal(await page.locator('#'+id).count(),1);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.locator('[aria-labelledby="status-connections"]').getByRole('button',{name:lang==='tr'?'Test gönder':'Send a test',exact:true}).click();assert.equal(await page.getByRole('button',{name:lang==='tr'?'Test e-postası gönder':'Send test e-mail',exact:true}).isDisabled(),true);
 if(lang==='en' && theme==='light' && width===1440){await page.getByRole('button',{name:'Send test notification',exact:true}).click();await page.getByRole('status').filter({hasText:'No notification subscriptions on this account'}).waitFor();
 assert.equal((await admin.call('/api/admin/test-email',{})).body.error,'smtp-disabled');
 assert.equal((await admin.call('/api/admin/test-push',{})).body.error,'no-subscriptions');

 assert.equal((await admin.call('/api/admin/test-email',{})).status,429);
 } else await page.keyboard.press('Escape');
 await page.locator('[aria-labelledby="status-backup"]').getByRole('button',{name:lang==='tr'?'Yeni yedek':'New backup',exact:true}).click();await page.getByRole('button',{name:lang==='tr'?'Şimdi yedek al':'Back up now',exact:true}).click();await page.locator('.status-backup-file').first().waitFor();assert.equal(await page.locator('[aria-labelledby="status-backup"] input[type="file"]').count(),1);assert.ok(await page.locator('.status-backup-file .set-menu button').first().isVisible());await page.waitForFunction(()=>!document.querySelector('.status-refresh')?.disabled);const event = page.locator('.log-item').first();
 const [time, action, detail] = await event.evaluate(row => [...row.children].map(el => el.getBoundingClientRect().left));
 assert.ok(action > time && action - time < 90, 'event follows its time');
 assert.ok(width < 700 ? detail === action : detail > action, 'details align with the event on phones and follow it on desktop');
 await page.screenshot({path:'reports/shots/server-status/'+lang+'-'+theme+'-'+width+'.png',fullPage:true});await ctx.close();
 }
 console.log('server-status: API authorization, privacy, warnings, backup and screenshots passed');
}finally{await browser?.close();await server.stop();}

// A local SMTP sink verifies delivery through the real admin route without external mail.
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
 const owner = await demoAccount(client(mailServer.url));
 const account = (await owner.call('/api/auth/state')).body;
 assert.equal((await owner.call('/api/admin/test-email',{})).status,200);
 assert.ok(envelope.includes(account.user.email));
 assert.ok(message.includes('Subject: Test e-mail'));
 assert.ok(message.includes('This is a test e-mail from Shutdown Complete'));
 console.log('server-status: local SMTP delivery to administrator passed');
} finally { await mailServer?.stop(); for(const socket of sockets)socket.destroy(); await new Promise(resolve=>smtp.close(resolve)); }
