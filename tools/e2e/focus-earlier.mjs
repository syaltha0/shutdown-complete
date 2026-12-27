// A timer started late: the clock moves on by the minutes given, the session is logged from when the work began, never
// into the session before it, and it can be taken back.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const server = await startServer(), browser = await launch(), now = new Date(2027, 0, 13, 10, 0);
const shots = process.argv.find((arg) => arg.startsWith('--shots='))?.slice(8);
try {
  const api = await demoAccount(client(server.url), { lang: 'en', history: 0, today: now });
  const day = async () => (await api.get('day:2027-01-13')).value;
  const base = { ...(await day()), focus: { active: null, sessions: [] } };
  await api.put('day:2027-01-13', base);
  const c = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const p = await c.newPage(); p.setDefaultTimeout(8000); await p.clock.install({ time: now });
  await p.goto(server.url + '/focus');
  await p.getByRole('button', { name: 'Start focusing' }).or(p.locator('.focus-go button')).first().click();
  await p.clock.runFor(2000);
  const late = p.getByRole('button', { name: 'I started earlier' });
  await late.click();
  const steps = p.locator('.focus-earlier-steps button');
  if (shots) { await p.clock.runFor(600); await p.screenshot({ path: `${shots}/focus-earlier0.png` }); }
  await steps.first().waitFor();
  assert.deepEqual(await steps.allTextContents(), ['5 m', '10 m', '15 m', '20 m'], 'a 25 minute timer keeps some time to run');
  if (shots) await p.screenshot({ path: `${shots}/focus-earlier.png` });
  await steps.nth(1).click(); await p.clock.runFor(1500);
  assert.match(await p.locator('.focus-read b').innerText(), /^14:5\d$/);
  const ran = async () => (Date.parse(await p.evaluate(() => new Date().toISOString())) - Date.parse((await day()).focus.active.startedAt)) / 60_000;
  // the page's clock stands still for the test while the save travels in real time: ask until it has arrived
  const saved = async (is) => { for (let i = 0; i < 60; i++) { if (await is()) return true; await p.clock.runFor(100); await new Promise((ok) => setTimeout(ok, 50)); } return false; };
  assert.ok(await saved(async () => Math.abs(await ran() - 10) < 0.2), 'ten minutes counted: ' + await ran());
  await p.locator('.undo-note button, .undo button').first().click(); await p.clock.runFor(1500);
  assert.ok(await saved(async () => await ran() < 0.3), 'taken back');
  // paused, and with a session that ended six minutes ago
  const at = (m) => new Date(now.getTime() - m * 60_000).toISOString();
  await api.put('day:2027-01-13', { ...(await day()), focus: { active: { phase: 'focus', startedAt: at(0), plannedMin: 25, pausedLeft: 24 * 60, blockId: null, label: '' }, sessions: [{ id: 's', blockId: null, label: 'Before', kind: null, start: at(26), end: at(6), minutes: 20 }] } });
  await p.reload(); await late.click(); await steps.first().waitFor();
  assert.deepEqual(await steps.allTextContents(), ['5 m'], 'not into the session before');
  await steps.first().click(); await p.clock.runFor(1500);
  assert.ok(await saved(async () => (await day()).focus.active.pausedLeft === 19 * 60), 'a paused one too');
  assert.equal(await late.count(), 0, 'nothing further back to give');
  // the room has it too, on a phone and on a wide screen
  await api.put('day:2027-01-13', { ...(await day()), focus: { active: { phase: 'focus', startedAt: await p.evaluate(() => new Date().toISOString()), plannedMin: 25, pausedLeft: null, blockId: null, label: '' }, sessions: [] } });
  for (const [name, width, height] of [['phone', 390, 844], ['wide', 1280, 800]]) {
    await p.setViewportSize({ width, height }); await p.goto(server.url + '/focus');
    await p.getByRole('button', { name: /focus room/i }).first().click();
    const room = p.locator('.focus-room'); await room.waitFor();
    await room.getByRole('button', { name: 'I started earlier' }).click(); await p.clock.runFor(600);
    const box = await room.locator('.focus-earlier-pop').boundingBox();
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height, `${name}: the choice is on the screen ${JSON.stringify(box)}`);
    if (shots) await p.screenshot({ path: `${shots}/focus-earlier-room-${name}.png` });
    const before = await ran(); await room.locator('.focus-earlier-steps button').first().click(); await p.clock.runFor(1500);
    assert.ok(await saved(async () => await ran() - before > 4.9), 'five minutes more');
  }
  console.log('PASS started earlier');
} finally { await browser.close(); server.stop(); }
