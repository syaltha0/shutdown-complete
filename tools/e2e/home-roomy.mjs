// Overview cards use the room they are given and give it back: a larger ring, five weeks of shutdowns, a taller plan
// bar and habit rows, more list rows; two small cards beside a tall one stand over each other.
import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const server = await startServer(), browser = await launch();
const check = (ok, label) => { assert.ok(ok, label); console.log('PASS ' + label); };
try {
  const now = new Date(2026, 11, 23, 11, 20);
  const api = await demoAccount(client(server.url), { lang: 'en', today: now }), settings = (await api.get('settings')).value;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(now);
  const show = async (...cards) => {
    await api.put('settings', { ...settings, home: { version: 1, cards: cards.map(([id, size]) => ({ id, size, hidden: false, options: {} })) } });
    await page.goto(server.url); await page.locator('[data-home-card] .panel').first().waitFor(); await page.waitForTimeout(300);
  };
  const box = (selector) => page.locator(selector).first().boundingBox();
  const size = async () => ({ ring: (await box('.b-ring')).width, weeks: await page.locator('.b-streak-weeks').isVisible(), track: (await box('.b-track')).height, row: (await box('.b-habit-row')).height, next: await page.locator('.b-hello-side ul li').count(), cards: await page.locator('[data-home-card]').evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().height))) });
  await show(['focus', 'medium'], ['streak', 'medium'], ['timeline', 'medium'], ['habits', 'medium'], ['hello', 'medium']);
  const before = await size();
  check(before.ring < 60 && !before.weeks && before.next === 3, 'cards of their own height look as they did');
  await page.evaluate(() => { document.querySelector('.home').style.gridAutoRows = '460px'; }); await page.waitForTimeout(200);
  const big = await size();
  check(big.ring > 180, 'a tall focus card has a large ring');
  check(big.weeks && !await page.locator('.b-streak-days').isVisible(), 'a tall streak card shows five weeks');
  check(big.track > 120 && big.row > 40 && big.next > 3, 'the plan bar, the habit rows and the list of what is next grow too');
  check(await page.locator('.home-card .panel').evaluateAll((l) => l.every((e) => e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1)), 'nothing overflows');
  await page.evaluate(() => { document.querySelector('.home').style.gridAutoRows = ''; }); await page.waitForTimeout(200);
  assert.deepEqual(await size(), before); console.log('PASS the cards shrink back to where they were');

  for (const [label, cards, side] of [['before', [['focus', 'small'], ['streak', 'small'], ['ahead', 'tall']], 0], ['after', [['ahead', 'tall'], ['focus', 'small'], ['streak', 'small']], 1]]) {
    await show(...cards);
    const [f, s, a] = [await box('[data-home-card="focus"]'), await box('[data-home-card="streak"]'), await box('[data-home-card="ahead"]')];
    check(s.y > f.y + f.height && Math.abs(s.x - f.x) < 1 && Math.abs(f.width - a.width) < 2 && (f.x > a.x) === !!side && Math.abs(s.y + s.height - a.y - a.height) < 2,
      `two small cards ${label} a tall one stand over each other beside it`);
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); server.stop(); }
