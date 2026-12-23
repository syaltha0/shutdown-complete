// Board cards from the keyboard: arrows go between cards and lists, Alt+arrow moves the card, focus stays with it, undo puts it back.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const server = await startServer(), browser = await launch();
const check = (ok, label) => { assert.ok(ok, label); console.log('PASS ' + label); };
try {
  const api = await demoAccount(client(server.url), { lang: 'en' });
  const s = (await api.get('settings')).value; await api.put('settings', { ...s, features: { ...s.features, boards: true } });
  const card = (id) => ({ id, title: id.toUpperCase(), description: '', labels: [], checklist: [], created: '2026-12-01' });
  const board = { id: 'b1', name: 'Board', labels: [], lists: [['l1', ['a', 'b', 'c']], ['l2', []], ['l3', ['d']]].map(([id, cards]) => ({ id, name: id, cards: cards.map(card) })) };
  await api.put('boards', { projects: [{ id: 'p1', name: 'Project', boards: [board] }], boards: [] });
  const c = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 800 } });
  await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const p = await c.newPage(); await p.goto(server.url + '/project/p1/b1'); await p.locator('[data-card=a]').waitFor();
  const at = () => p.evaluate(() => document.activeElement?.dataset.card);
  const lists = async () => (await api.get('boards')).value.projects[0].boards[0].lists.map((l) => l.cards.map((x) => x.id).join('')).join('|');
  const wait = async (want, label) => { for (const end = Date.now() + 10_000; Date.now() < end;) { if (await lists() === want) return check(true, label); await new Promise((r) => setTimeout(r, 80)); } assert.equal(await lists(), want, label); };
  await p.locator('[data-card=a]').focus();
  await p.keyboard.press('ArrowDown'); assert.equal(await at(), 'b');
  await p.keyboard.press('ArrowRight'); check(await at() === 'd', 'arrows pass over an empty list');
  await p.keyboard.press('ArrowLeft'); assert.equal(await at(), 'a');
  await p.keyboard.press('ArrowUp'); check(await at() === 'a', 'and stop at the edge');
  await p.keyboard.press('Alt+ArrowDown'); await wait('bac||d', 'Alt+Down moves the card in its list');
  check(await at() === 'a', 'the focus stays on it');
  await p.keyboard.press('Alt+ArrowRight'); await wait('bc|a|d', 'Alt+Right moves it to the next list');
  check(await at() === 'a' && p.url().endsWith('/project/p1/b1'), 'with the focus, and the browser stays on the page');
  await p.keyboard.press('Alt+ArrowRight'); await wait('bc||ad', 'and on');
  check((await p.locator('.undo-note').innerText()).startsWith('A: l3, 1 of 2'), 'where it went is said');
  await p.keyboard.press('Alt+ArrowRight'); await p.waitForTimeout(300); await wait('bc||ad', 'the last list is the last');
  await p.keyboard.press('Control+z'); await wait('bc|a|d', 'undo');
  await p.keyboard.press('Control+z'); await wait('bac||d', 'step by step');
  await p.locator('[data-card=a]').focus(); await p.keyboard.press('Enter'); await p.locator('dialog[open]').waitFor(); check(true, 'Enter still opens the card');
} finally { await browser.close(); server.stop(); }
