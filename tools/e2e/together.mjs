import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
const s = await startServer(), b = await launch();
let passed = 0;
const check = (n, ok) => { if (!ok) throw Error(n); console.log('PASS '+n); passed++; };
// Set TOGETHER_SHOTS=reports/shots/focus-together-v2 to capture the extra panel states.
const shotDir = process.env.TOGETHER_SHOTS;
const a = await demoAccount(client(s.url), {lang:'en'});
const z = await demoAccount(client(s.url), {lang:'en',email:'guest@example.test'});
const D = iso(new Date());
const ctx = async (api) => { const c = await b.newContext({viewport:{width:1440,height:1100},reducedMotion:'reduce'}); if(api) await c.addCookies([{name:'sc_session',value:api.cookie.split('=')[1],url:s.url}]); return c; };
const room = async () => (await a.call('/api/rooms',{minutes:25,invite:[]})).body;
const link = async (r) => (await a.call(`/api/rooms/${r.id}/link`,{})).body.path;
const token = (l) => l.split('=')[1];
const panel = (page) => page.getByRole('region', { name: 'Focus together' });
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

async function shots(page, state, ready) {
  await ready.waitFor();
  await page.evaluate(() => document.fonts.ready);
  mkdirSync(shotDir, { recursive: true });
  for (const width of [1440, 390, 360]) {
    await page.setViewportSize({ width, height: 1100 });
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      check(`${state}, ${theme}, ${width}px overflow ok`, await noOverflow(page));
      check(`${state}, ${theme}, ${width}px no primary button ok`,
        await page.evaluate(() => document.querySelectorAll('.friends .btn.primary').length === 0));
      if (state === 'no-friends') {
        check(`${theme}, ${width}px empty card fits its content ok`, await panel(page).evaluate((card) => {
          const bottomGap = card.getBoundingClientRect().bottom - card.lastElementChild.getBoundingClientRect().bottom;
          return bottomGap <= parseFloat(getComputedStyle(card).paddingBottom) + 2;
        }));
      }
      if (width === 360) continue;
      await panel(page).scrollIntoViewIfNeeded();
      await page.mouse.move(0, 0);
      await page.screenshot({
        path: join(shotDir, `${state}-${width}-${theme}.png`),
        fullPage: true,
        animations: 'disabled',
        style: '#together-url { -webkit-text-security: disc; }',
      });
    }
  }
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
}

async function peopleShots(guestId) {
  const host = await ctx(a), guest = await ctx(z);
  const page = await host.newPage(), visitor = await guest.newPage();
  const card = panel(page), visitorCard = panel(visitor);
  const focus = () => page.goto(s.url + '/focus');
  try {
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await page.route('**/api/friends', async (route) => {
      await held;
      await route.fulfill({ status: 503, json: { error: 'unavailable' } });
    });
    try { await focus(); await shots(page, 'loading', card.getByText('Loading friends and invitations…')); }
    finally { release(); }
    await shots(page, 'error', card.getByText('Couldn’t refresh friends and invitations.'));
    await page.unrouteAll({ behavior: 'wait' });
    await card.getByRole('button', { name: 'Retry' }).click();
    await shots(page, 'sharing-off', card.getByText('Your activity is private.'));
    await card.getByRole('button', { name: 'People & sharing' }).click();
    await shots(page, 'sharing-settings', card.getByRole('checkbox', { name: 'Show me online' }));
    await card.getByRole('checkbox', { name: 'Friends see when I am focusing' }).click();
    await card.getByRole('checkbox', { name: 'Friends see when I am focusing', checked: true }).waitFor();
    await card.getByRole('button', { name: 'People & sharing' }).click();
    await shots(page, 'no-friends', card.getByRole('button', { name: 'Add friend' }));
    check('add form is initially hidden', await card.getByRole('textbox', { name: 'Add friend' }).count() === 0);

    await card.getByRole('button', { name: 'Add friend' }).click();
    const email = card.getByRole('textbox', { name: 'Add friend' });
    await email.and(page.locator(':focus')).waitFor();
    await email.press('Escape');
    await card.getByRole('button', { name: 'Add friend' }).and(page.locator(':focus')).click();
    await email.fill('guest@example.test');
    await card.getByRole('button', { name: 'Add', exact: true }).click();
    await shots(page, 'outgoing-request', card.getByText('Request pending'));
    await visitor.goto(s.url + '/focus');
    await shots(visitor, 'incoming-request', visitorCard.getByRole('button', { name: 'Accept', exact: true }));
    await visitorCard.getByRole('button', { name: 'Accept', exact: true }).click();
    await visitorCard.getByText('Offline', { exact: true }).waitFor();

    await focus();
    await shots(page, 'friend-offline', card.getByText('Offline', { exact: true }));
    await card.getByRole('button', { name: 'Invite friends' }).click();
    await card.getByRole('checkbox', { name: 'Invite Robin' }).check();
    await shots(page, 'select-friends', card.getByRole('button', { name: 'Invite selected' }));
    await z.call('/api/friends/share', { online: true, focus: true, label: true }, 'PUT');
    await z.call('/api/friends');
    await focus();
    await shots(page, 'friend-idle', card.getByText('Online', { exact: true }));
    await z.call('/api/presence', { state: 'focus', endsAt: new Date(Date.now() + 12 * 60_000).toISOString(), label: 'Chapter draft' }, 'PUT');
    await focus();
    await shots(page, 'friend-focusing', card.getByText(/Focusing.*left/));
    await z.call('/api/presence', { state: 'paused' }, 'PUT');
    await focus();
    await shots(page, 'friend-paused', card.getByText('Paused', { exact: true }));
    await z.call('/api/presence', { state: 'short', endsAt: new Date(Date.now() + 4 * 60_000).toISOString() }, 'PUT');
    await focus();
    await shots(page, 'friend-on-break', card.getByText(/On a break.*left/));
  } finally {
    await host.close();
    await guest.close();
    await z.call('/api/presence', {}, 'PUT');
    await z.call('/api/friends/share', { online: false, focus: false, label: false }, 'PUT');
    await a.call('/api/friends/share', { focus: false }, 'PUT');
    await a.call(`/api/friends/${guestId}`, null, 'DELETE');
  }
}

try {
  const hidden = (await z.call('/api/friends')).body;
  check('online visibility defaults off', !hidden.share.online);
  check('hidden account is absent', !(await a.call('/api/friends')).body.online.length);
  await z.call('/api/friends/share',{online:true},'PUT');
  const online=(await a.call('/api/friends')).body.online;
  check('opted in account appears without friendship',online.length===1 && hidden.friends.length===0);
  const zid=online[0].id;
  await z.call('/api/friends/share',{online:false},'PUT');
  if (shotDir) await peopleShots(zid);
  const r=await room();
  check('hidden account cannot be invited directly',(await a.call(`/api/rooms/${r.id}/invite`,{userId:zid})).status===404);
  await z.call('/api/friends/share',{online:true},'PUT');
  check('direct invitation succeeds',(await a.call(`/api/rooms/${r.id}/invite`,{userId:zid})).status===200);
  check('invitation reaches recipient',(await z.call('/api/friends')).body.invites.some(x=>x.id===r.id));
  const cz=await ctx(z), pz=await cz.newPage();
  if (shotDir) {
    await pz.goto(s.url + '/focus');
    await shots(pz, 'session-invitation', panel(pz).getByRole('button', { name: 'Join', exact: true }));
  }
  await pz.goto(s.url+'/day/'+D);
  await pz.locator('.friend-note').waitFor({timeout:8000}).catch(async e => { console.log(await pz.locator('body').innerText()); throw e; });
  check('watcher offers join and decline',await pz.locator('.friend-note').getByRole('button',{name:'Join',exact:true}).isVisible() && await pz.locator('.friend-note').getByRole('button',{name:'Decline',exact:true}).count()>0);
  await z.call(`/api/rooms/${r.id}/invite`,null,'DELETE');
  check('decline removes invitation',(await z.call('/api/friends')).body.invites.length===0);
  check('declined invitation cannot join',(await z.call(`/api/rooms/${r.id}/join`,{})).status===404);
  await a.call(`/api/rooms/${r.id}/invite`,{userId:zid});
  const accepted=await z.call(`/api/rooms/${r.id}/join`,{});
  check('accept joins shared timeline',accepted.status===200 && accepted.body.startsAt===r.startsAt && accepted.body.minutes===r.minutes);
  const l=await link(r);
  const anon=await ctx(), p=await anon.newPage();
  await p.goto(s.url+l);
  await p.locator('#email').waitFor();
  check('signed out link asks for login and preserves token',await p.evaluate(()=>sessionStorage.getItem('together'))===token(l));
  await p.locator('#email').fill('guest@example.test');
  await p.locator('#password').fill('Demo-password-1');
  await p.locator('form button[type=submit]').click();
  await p.locator('.focus-controls').waitFor();
  let active;
  for(let i=0;i<50;i++) { active=(await z.get('day:'+D)).value?.focus?.active; if(active) break; await p.waitForTimeout(100); }
  check('linked focus document is saved', !!active);
  check('login returns to focus and joins linked room',new URL(p.url()).pathname==='/focus' && active.roomId===r.id);
  check('linked timer ends with host',Date.parse(active.startedAt)+active.plannedMin*60000===Date.parse(r.startsAt)+r.minutes*60000);
  const reset = p.getByRole('button', {name:'Reset',exact:true});
  check('shared room cannot reset its local timeline', await reset.isDisabled());
  const resetHint = await reset.getAttribute('aria-describedby');
  check('shared reset restriction has an explanation', !!resetHint && (await p.locator(`[id="${resetHint}"]`).innerText()).includes('shared'));
  check('used link is rejected',(await z.call('/api/room-links/join',{token:token(l)})).status===404);
  const expired=await link(r);
  const db=new DatabaseSync(join(s.dir,'planner.db'));
  const hash=createHash('sha256').update(token(expired)).digest('hex');
  check('only token hash stored',!!db.prepare('SELECT 1 FROM room_links WHERE hash=?').get(hash) && !db.prepare('SELECT 1 FROM room_links WHERE hash=?').get(token(expired)));
  db.prepare('UPDATE room_links SET expires=? WHERE hash=?').run(Date.now()-1000,hash);
  check('expired link rejected',(await z.call('/api/room-links/join',{token:token(expired)})).status===404);
  const ended=await room(), endedLink=await link(ended);
  db.prepare('UPDATE rooms SET starts_at=? WHERE id=?').run(new Date(Date.now()-26*60000).toISOString(),ended.id);
  check('ended room link rejected',(await z.call('/api/room-links/join',{token:token(endedLink)})).status===404);
  db.close();
  const ca=await ctx(a), pa=await ca.newPage();
  await pa.emulateMedia({ reducedMotion: 'no-preference' });
  await pa.setViewportSize({ width: 1440, height: 780 });
  await pa.goto(s.url+'/focus');
  await panel(pa).getByRole('button', { name: 'Invite link', exact: true }).waitFor();
  await pa.evaluate(() => Promise.allSettled(document.getAnimations().filter((animation) => animation.effect.getComputedTiming().endTime < Infinity).map((animation) => animation.finished)));
  check('the card remains visible after entry animation', await panel(pa).evaluate((el) => getComputedStyle(el).opacity === '1'));
  await pa.setViewportSize({ width: 1440, height: 1100 });
  await panel(pa).getByLabel('Length').selectOption('30');
  await panel(pa).getByRole('button',{name:'Invite link',exact:true}).click();
  await pa.locator('.together-link input').waitFor();
  check('host UI creates selectable link',(await pa.locator('.together-link input').inputValue()).includes('/focus#together='));
  if (shotDir) await shots(pa, 'host-link-ready', panel(pa).getByRole('textbox', { name: 'Invitation link ready' }));
  for(const width of [1440,390,360]) {
    await pa.setViewportSize({width,height:1100});
    await pa.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    check(`no overflow at ${width} ok`,await noOverflow(pa));
  }
  const hostLink = await pa.locator('.together-link input').inputValue();
  const guestDoc = (await z.get('day:'+D)).value;
  guestDoc.focus.active = null;
  await z.put('day:'+D, guestDoc);
  await p.goto(hostLink);
  await p.waitForFunction(() => !sessionStorage.getItem('together'));
  let joined;
  for(let i=0;i<50;i++) { joined=(await z.get('day:'+D)).value?.focus?.active; if(joined?.roomId!==r.id && joined) break; await p.waitForTimeout(100); }
  let hosted;
  for(let i=0;i<50;i++) { hosted=(await a.get('day:'+D)).value?.focus?.active; if(hosted) break; await pa.waitForTimeout(100); }
  check('both browser timers share the new room',joined?.roomId===hosted?.roomId && !!hosted);
  check('both timers use the selected 30 minutes', hosted.plannedMin === 30 && joined.plannedMin === 30);
  if (shotDir) await shots(p, 'guest-active-room', panel(p).getByText(/Shared session in progress/));
  const end=Date.parse(hosted.startedAt)+hosted.plannedMin*60000;
  await pa.clock.install({time:end+1500});
  await p.clock.install({time:end+1500});
  let done=false;
  for(let i=0;i<50;i++) {
    const x=(await a.get('day:'+D)).value.focus, y=(await z.get('day:'+D)).value.focus;
    done=x.sessions.some(v=>Date.parse(v.end)===end) && y.sessions.some(v=>Date.parse(v.end)===end);
    if(done) break;
    await pa.waitForTimeout(100);
  }
  check('both sessions finish at the shared end',done);
  console.log(`${passed} passed, 0 failed`);
} finally { await b.close(); s.stop(); }
