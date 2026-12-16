import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';

const stage = process.env.ROOM_STAGE ?? 'after';
const out = 'reports/shots/focus-room';
const states = ['idle', 'running', 'paused', 'short', 'long', 'stop'];
const sizes = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 360, height: 640 },
];
const copy = {
  en: { open: 'Focus room', stop: 'Stop', label: 'Chapter draft', intent: 'Revise the opening paragraph' },
  tr: { open: 'Odak odas\u0131', stop: 'Durdur', label: 'B\u00f6l\u00fcm tasla\u011f\u0131', intent: 'A\u00e7\u0131l\u0131\u015f paragraf\u0131n\u0131 d\u00fczenle' },
};
mkdirSync(out, { recursive: true });

const s = await startServer();
let browser;
let shots = 0;
try {
  browser = await launch();
  for (const [lang, words] of Object.entries(copy)) {
    const api = await demoAccount(client(s.url), { lang, history: 0 });
    const key = 'day:' + iso(new Date());
    const day = (await api.get(key)).value;
    for (const viewport of sizes) {
      const touch = viewport.width < 600;
      const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' });
      await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
      const page = await context.newPage();
      const trigger = page.getByRole('button', { name: words.open, exact: true });
      const room = page.locator('.focus-room');
      for (const state of states) {
        const phase = state === 'short' || state === 'long' ? state : 'focus';
        const minutes = phase === 'short' ? 5 : phase === 'long' ? 15 : 25;
        const elapsed = phase === 'short' ? 1 : phase === 'long' ? 4 : 6;
        const now = Date.now();
        day.focus = {
          sessions: [],
          skippedRounds: phase === 'short' ? 1 : phase === 'long' ? 4 : 0,
          active: state === 'idle' ? null : {
            blockId: null, label: words.label, intent: words.intent, phase, plannedMin: minutes,
            startedAt: new Date(now - elapsed * 60_000).toISOString(),
            endsAt: new Date(now + (minutes - elapsed) * 60_000).toISOString(),
            pausedLeft: state === 'paused' ? (minutes - elapsed) * 60 : null,
          },
        };
        await api.put(key, day);
        await page.goto(s.url + '/focus');
        await trigger.click();
        await room.waitFor();
        const stop = room.getByRole('button', { name: words.stop, exact: true });
        if (state !== 'idle') await stop.waitFor();
        await page.evaluate(() => document.fonts.ready);
        if (state === 'stop') {
          await stop.click();
          if (stage !== 'before') await room.locator('.room-stop.danger').waitFor();
          // The original room stops immediately, so its capture shows the result of the first press.
          else await stop.waitFor({ state: 'detached' });
        }
        for (const theme of ['light', 'dark']) {
          await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
          if (!touch && state !== 'stop') await page.mouse.move(0, 0);
          if (stage !== 'before' && state === 'stop') await room.locator('.room-stop.danger').waitFor();
          if (viewport.width > 360) {
            await page.screenshot({ path: `${out}/${stage}-${lang}-${state}-${viewport.width}x${viewport.height}-${theme}.png` });
            shots++;
          } else if (stage !== 'before') {
            const fits = await room.evaluate(el => {
              const visible = ['.room-top', '.room-stage', '.room-tasks'].map(selector => el.querySelector(selector).getBoundingClientRect());
              return document.documentElement.scrollWidth <= innerWidth && el.scrollWidth <= innerWidth
                && el.scrollHeight <= el.clientHeight
                && visible.every(rect => rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight);
            });
            assert.ok(fits, `room overflow at 360x640: ${lang} ${state} ${theme}`);
            assert.ok(await room.locator('.room-hint').isHidden(), 'keyboard hint is visible on touch');
            console.log(`ok 360x640 ${lang} ${state} ${theme}`);
          }
        }
        if (stage !== 'before' && state === 'stop') {
          const confirmation = room.locator('.room-stop.danger');
          await page.keyboard.press('Escape');
          await stop.waitFor();
          await stop.click();
          await confirmation.click();
          await room.locator('.room-stop').waitFor({ state: 'detached' });
        }
        if (stage !== 'before' && state === 'running' && !touch) {
          const controls = room.locator('.room-controls');
          await page.waitForFunction(() => getComputedStyle(document.querySelector('.room-controls')).opacity === '0');
          for (const theme of ['light', 'dark']) {
            await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
            await page.screenshot({ path: `${out}/${stage}-${lang}-rested-${viewport.width}x${viewport.height}-${theme}.png` });
            shots++;
          }
          await page.mouse.move(32, 100);
          await page.waitForFunction(() => getComputedStyle(document.querySelector('.room-controls')).opacity === '1');
          assert.ok(await controls.isVisible());
        }
        if (stage !== 'before' && state === 'idle' && viewport.width === 360) {
          const sound = room.locator('.room-sound');
          await sound.locator('summary').click();
          assert.ok(await sound.locator('.room-sound-pick').evaluate(group => {
            const { left, right, top } = group.getBoundingClientRect();
            const buttons = [...group.querySelectorAll('button')];
            return left >= 0 && right <= innerWidth && buttons.length === 5
              && buttons.every(button => button.getBoundingClientRect().top === top);
          }), 'sound choices did not fit on one row at 360px');
          await page.keyboard.press('Escape');
          await sound.locator('.room-sound-panel').waitFor({ state: 'hidden' });
        }
        await page.keyboard.press('Tab');
        assert.ok(await room.evaluate(el => el.contains(document.activeElement)), 'Tab escaped the focus room');
        await page.keyboard.press('Escape');
        await room.waitFor({ state: 'hidden' });
        if (stage !== 'before') assert.ok(await trigger.evaluate(el => el === document.activeElement), 'focus did not return to the trigger');
      }
      await context.close();
    }
  }
  console.log(`PASS ${shots} ${stage} screenshots`);
} finally {
  await browser?.close();
  s.stop();
}
