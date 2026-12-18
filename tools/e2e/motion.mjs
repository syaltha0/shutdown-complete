import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const shots = process.argv.includes('--shots') ? 'reports/shots/motion' : null;
const server = await startServer();
const browser = await launch();
const seed = [
  { id: 'motion-first', text: 'Review the release notes', done: false },
  { id: 'motion-anchor', text: 'Send the weekly update', done: false },
];
const anchor = '[data-id="motion-anchor"]';

// Offset geometry excludes transform and scale. Compare the committed layout with the settled frame.
const layout = (page, selector) => page.locator(selector).evaluate(element =>
  [element.offsetLeft, element.offsetTop, element.offsetWidth, element.offsetHeight]);

async function checkMotion(page, { label, selector, measure = anchor, action, full, rowMotion = false, frameTimes = [] }) {
  const clip = { x: 0, y: 0, width: 1080, height: 440 };
  const capture = full && shots && frameTimes.length;
  if (capture) await page.screenshot({ clip, path: join(shots, `${label}-0-before.png`) });
  if (full) {
    await page.evaluate(({ selector, freeze, rowMotion }) => {
      // Arm in the page so protocol round trips cannot miss a short transition.
      window.motionObservation = new Promise(resolve => {
        const deadline = performance.now() + 2000;
        const sample = () => {
          const running = document.getAnimations().filter(animation => animation.playState === 'running');
          const matching = running.filter(animation => animation.effect?.target?.closest?.(selector));
          const timed = matching.filter(animation => (!rowMotion || animation.constructor === Animation) &&
            Number(animation.effect.getTiming().duration) >= 90);
          if (!timed.length && performance.now() < deadline) {
            requestAnimationFrame(sample);
            return;
          }
          if (freeze) {
            window.motionShot = matching;
            matching.forEach(animation => animation.pause());
          }
          resolve({ total: running.length, matching: timed.length });
        };
        requestAnimationFrame(sample);
      });
    }, { selector, freeze: !!capture, rowMotion });
  }
  await action();
  if (full) {
    const state = await page.evaluate(() => window.motionObservation);
    assert.ok(state.matching > 0, `${label}: expected motion (found ${state.total} animations overall)`);
  } else {
    const running = await page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').length);
    assert.equal(running, 0, `${label}: reduced motion must have no active animations`);
  }
  const committed = await layout(page, measure);
  assert.ok(committed[2] > 0 && committed[3] > 0, `${label}: committed element is laid out immediately`);

  if (capture) {
    for (const [index, time] of frameTimes.entries()) {
      await page.evaluate(time => {
        for (const animation of window.motionShot) {
          animation.currentTime = Math.min(time, animation.effect.getComputedTiming().endTime);
        }
      }, time);
      await page.screenshot({ clip, path: join(shots, `${label}-${index + 1}-motion.png`) });
    }
    await page.evaluate(() => { for (const animation of window.motionShot) animation.play(); });
  }
  await page.waitForFunction(selector => !document.getAnimations().some(animation =>
    animation.playState === 'running' && animation.effect?.target?.closest?.(selector)), selector);
  assert.deepEqual(await layout(page, measure), committed, `${label}: committed layout is stable through the animation`);
  if (capture) await page.screenshot({ clip, path: join(shots, `${label}-settled.png`) });
}

try {
  if (shots) await mkdir(shots, { recursive: true });
  for (const preference of ['attribute', 'system', 'full']) {
    const full = preference === 'full';
    const api = await demoAccount(client(server.url), { email: `motion-${preference}@example.test`, history: 0 });
    await api.put('inbox', { items: seed });
    const context = await browser.newContext({
      viewport: { width: 1080, height: 760 }, reducedMotion: preference === 'system' ? 'reduce' : 'no-preference',
    });
    try {
      await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
      const page = await context.newPage();
      await page.goto(server.url + '/tasks');
      await page.locator(anchor).waitFor();
      // A stored grant of full motion must also yield to the system preference.
      await page.evaluate(mode => { document.documentElement.dataset.motion = mode; }, preference === 'attribute' ? 'reduce' : 'full');
      await page.waitForFunction(() => !document.getAnimations().some(animation => animation.playState === 'running'));

      await checkMotion(page, {
        label: 'task-tick', selector: '.m-ghost, .tk-row', full, rowMotion: true, frameTimes: [125, 310],
        action: () => page.locator('[data-id="motion-first"] .check').evaluate(check => check.click()),
      });
      assert.equal(await page.locator('[data-id="motion-first"]').count(), 0);
      await page.locator('.undo-note').getByRole('button', { name: 'Undo', exact: true }).click();
      await page.locator('[data-id="motion-first"]').waitFor();

      await checkMotion(page, {
        label: 'dialog-open', selector: 'dialog.keys-sheet', measure: 'dialog.keys-sheet', full,
        action: async () => { await page.locator('#tk-new').blur(); await page.keyboard.press('?'); },
      });
      await page.keyboard.press('Escape');
      await page.locator('dialog.keys-sheet').waitFor({ state: 'hidden' });

      await checkMotion(page, {
        label: 'menu-open', selector: '.tk-tools-body', measure: '.tk-tools-body', full, frameTimes: [90],
        action: () => page.locator('.tk-tools summary').evaluate(trigger => trigger.click()),
      });
      await page.keyboard.press('Escape');
      await page.locator('.tk-tools-body').waitFor({ state: 'hidden' });

      const input = page.locator('#tk-new');
      const added = '.tk-row:has-text("Prepare the agenda")';
      await checkMotion(page, {
        label: 'list-add', selector: '.tk-row', measure: added, full, rowMotion: true, frameTimes: [55],
        action: async () => { await input.fill('Prepare the agenda'); await input.press('Enter'); },
      });
      assert.equal(await page.locator(added).count(), 1);
      console.log(`PASS motion (${preference}): task tick and undo, dialog, menu, list add, stable layout`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
  server.stop();
}
