// Flowtime focus mode: count-up timer, mode remembered per device, mini timer elapsed, proportional break, 3h soft cap.
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';

const s = await startServer();
const api = await demoAccount(client(s.url), { lang: 'en' });
const b = await launch();
const c = await b.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
const p = await c.newPage();
const D = iso(new Date());
let passed = 0;
const check = (name, ok) => { if (!ok) throw Error(name); passed++; console.log('PASS ' + name); };
const doc = async () => (await api.get('day:' + D)).value;
const until = async (fn, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await p.waitForTimeout(150); } return false; };

try {
  // Install fake clock anchored at today 10:00 local time
  const baseTime = new Date(`${D}T10:00:00`);
  await p.clock.install({ time: baseTime });

  await p.goto(s.url + '/focus');
  await p.locator('.focus-mode').waitFor();

  // 1. Switch to Flowtime mode -> shows 00:00 and is remembered across reload
  await p.locator('.focus-mode button', { hasText: 'Flowtime' }).click();
  check('flowtime idle clock shows 00:00', (await p.locator('.focus-read [role="timer"]').textContent())?.trim() === '00:00');
  await p.reload();
  await p.locator('.focus-mode').waitFor();
  check('flowtime mode remembered on device', (await p.locator('.focus-mode button', { hasText: 'Flowtime' }).getAttribute('aria-pressed')) === 'true');

  // 2. Start Flowtime, fast-forward 40 min -> counts up to 40:00, no +5m, Finish button shown
  await p.locator('.focus-setup button[type="submit"]').click();
  await p.locator('.focus-run').waitFor();
  await p.clock.fastForward(40 * 60_000);
  check('timer counts up to 40:00', (await p.locator('.focus-read [role="timer"]').textContent())?.trim() === '40:00');
  check('no +5m button in count-up mode', (await p.locator('.focus-secondary button', { hasText: '+5' }).count()) === 0);
  check('Finish button shown instead of Skip', (await p.locator('.focus-secondary button', { hasText: 'Finish' }).count()) === 1);

  // 3. Mini timer on /day shows elapsed time (40:00)
  await p.goto(s.url + '/day');
  await p.locator('.mini-timer').waitFor();
  check('mini timer shows elapsed 40:00', (await p.locator('.mini-timer .mt-trigger b').textContent())?.trim() === '40:00');

  // 4. Back to /focus, press Finish -> logs 40 min session and starts 8 min proportional break (20% of 40)
  await p.goto(s.url + '/focus');
  await p.locator('.focus-secondary button', { hasText: 'Finish' }).click();
  const afterFinish = await until(async () => {
    const d = await doc();
    return d.focus?.sessions?.length === 1 && d.focus?.active?.phase === 'short' ? d.focus : null;
  });
  check('40 min session logged', !!afterFinish && afterFinish.sessions[0].minutes === 40);
  check('proportional break is 8 min (carries countUp for auto-focus)', !!afterFinish && afterFinish.active.plannedMin === 8 && afterFinish.active.countUp === true);

  // Stop the break
  await p.locator('.focus-stop').click();
  await p.locator('.focus-setup').waitFor();

  // 5. Soft cap at 3h (180 min) auto-finishes and starts clamped 20 min break
  await p.locator('.focus-setup button[type="submit"]').click();
  await p.locator('.focus-run').waitFor();
  await p.clock.fastForward(180 * 60_000 + 2000);
  const afterCap = await until(async () => {
    const d = await doc();
    return d.focus?.sessions?.length === 2 && d.focus?.active?.phase === 'short' ? d.focus : null;
  });
  check('3h soft cap auto-finishes and logs 180 min', !!afterCap && afterCap.sessions[1].minutes === 180);
  check('3h soft cap break clamped to 20 min', !!afterCap && afterCap.active.plannedMin === 20);

  console.log(`ALL PASSED (${passed})`);
} finally {
  await b.close();
  await s.stop();
}
