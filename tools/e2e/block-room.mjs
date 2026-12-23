// Dragging a block onto its neighbour on the day: the neighbour makes room (shown while dragging), one undo restores all, and the plan ends where its hours end.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const now = new Date(2026, 11, 23, 9, 15), key = 'day:2026-12-23', server = await startServer(), browser = await launch();
const shots = process.env.BLOCK_ROOM_SHOTS ?? `${process.env.TEMP ?? '/tmp'}/block-room`; mkdirSync(shots, { recursive: true });
const check = (ok, label) => { assert.ok(ok, label); console.log('PASS ' + label); };
try {
  const api = await demoAccount(client(server.url), { lang: 'tr', today: now });
  const day = (await api.get(key)).value, block = (id, start, end, kind = 'deep') => ({ id, start, end, label: id, note: '', kind });
  const plan = [block('Mail', 540, 570, 'shallow'), block('Taslak', 570, 690), block('Yemek', 720, 780, 'personal'), block('Randevu', 780, 840, 'meeting')];
  await api.put(key, { ...day, columns: [{ from: null, closedAt: null, blocks: plan }] });
  const c = await browser.newContext({ viewport: { width: 1440, height: 1350 }, reducedMotion: 'reduce' });
  await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const p = await c.newPage(); await p.clock.install({ time: now }); await p.goto(`${server.url}/day/2026-12-23`);
  const at = (id) => p.locator('.col.active .block:not(.ghost)').filter({ hasText: id }).first(); await at('Mail').waitFor(); await p.waitForTimeout(400);
  const times = async () => (await api.get(key)).value.columns[0].blocks.map((b) => `${b.id} ${b.start}-${b.end}`).join(', ');
  const wait = async (want, label) => { for (const end = Date.now() + 10_000; Date.now() < end;) { if (await times() === want) return check(true, label); await new Promise((r) => setTimeout(r, 80)); } assert.equal(await times(), want, label); };
  const original = plan.map((b) => `${b.id} ${b.start}-${b.end}`).join(', ');
  const hour = (await at('Randevu').boundingBox()).height + 2;
  const drag = async (id, minutes, drop = true) => { const r = await at(id).boundingBox(), x = r.x + r.width / 2, y = r.y + r.height / 2; await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x, y + minutes / 60 * hour, { steps: 8 }); if (drop) { await p.mouse.up(); await p.clock.runFor(900); } };

  await drag('Mail', 10, false);
  const [mail, draft] = [await at('Mail').boundingBox(), await at('Taslak').boundingBox()];
  check(Math.abs(mail.width - draft.width) < 25 && draft.y >= mail.y + mail.height - 8, 'while dragging, the neighbour already moves aside at full width');
  await p.screenshot({ path: `${shots}/dragging.png` });
  await p.mouse.up(); await p.clock.runFor(900);
  await wait('Mail 550-580, Taslak 580-690, Yemek 720-780, Randevu 780-840', 'a small overlap shortens the neighbour only');
  check((await p.locator('.undo-note').innerText()).includes('yanındaki yer açtı'), 'it is said');
  await p.locator('.undo-note').getByRole('button', { name: 'Geri al' }).click(); await p.clock.runFor(900);
  await wait(original, 'one undo puts both back');
  await drag('Yemek', 30); await wait('Mail 540-570, Taslak 570-690, Yemek 750-810, Randevu 780-840', 'an appointment keeps its hour');
  await p.keyboard.press('Control+z'); await p.clock.runFor(900); await wait(original, 'undone');
  await at('Mail').focus(); await p.keyboard.press('Alt+ArrowDown'); await p.clock.runFor(900);
  await wait(original.replace('540-570', '545-575'), 'a keyboard step does not eat the neighbour');
  const [panel, wrap] = [await p.locator('.plan').first().boundingBox(), await p.locator('.col.active .col-body').boundingBox()];
  check(panel.y + panel.height - (wrap.y + wrap.height) < 24, 'no empty strip under the last hour in a tall window');
  await p.screenshot({ path: `${shots}/day.png` });
} finally { await browser.close(); server.stop(); }
