import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { launch } from '../lib/browser.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const shots = process.argv.includes('--shots') ? 'reports/shots/motion' : null;
const server = await startServer();
const browser = await launch();
const seed = [
  { id: 'motion-first', text: 'Review the release notes', done: false },
  { id: 'motion-anchor', text: 'Send the weekly update', done: false },
];
const anchor = '[data-id="motion-anchor"]';
const dayKey = `day:${iso(new Date())}`;
const noon = new Date(`${dayKey.slice(4)}T12:00:00`).getTime();
const upperViewport = { x: 0, y: 0, width: 1080, height: 440 };

const click = locator => locator.evaluate(button => button.click());
const quiet = page => page.waitForFunction(() => !document.getAnimations().some(animation => animation.playState === 'running'));

// Offset geometry excludes transform and scale. Compare the committed layout with the settled frame.
const layout = (page, selector) => page.locator(selector).evaluate(element =>
  [element.offsetLeft, element.offsetTop, element.offsetWidth, element.offsetHeight]);

async function checkMotion(page, { label, selector, measure = anchor, prepare, action, full, rowMotion = false, frameTimes = [], clip = upperViewport, effects = [] }) {
  const capture = full && shots && frameTimes.length;
  const screenshot = suffix => page.screenshot({ clip: clip ?? undefined, path: join(shots, `${label}-${suffix}.png`) });
  if (capture) await screenshot('0-before');
  await prepare?.();
  if (full) {
    await page.evaluate(({ selector, freeze, rowMotion, effects }) => {
      // Arm in the page so protocol round trips cannot miss a short transition.
      window.motionObservation = new Promise(resolve => {
        const deadline = performance.now() + 2000;
        const sample = () => {
          const running = document.getAnimations().filter(animation => animation.playState === 'running');
          const matching = running.filter(animation => animation.effect?.target?.closest?.(selector));
          const timed = matching.filter(animation => (!rowMotion || animation.constructor === Animation) &&
            Number(animation.effect.getTiming().duration) >= 90);
          const names = timed.map(animation => animation.animationName ?? animation.transitionProperty);
          const found = timed.length > 0 && effects.every(name => names.includes(name));
          if (!found && performance.now() < deadline) {
            requestAnimationFrame(sample);
            return;
          }
          if (freeze) {
            window.motionShot = matching;
            matching.forEach(animation => animation.pause());
          }
          resolve({ found, names });
        };
        requestAnimationFrame(sample);
      });
    }, { selector, freeze: !!capture, rowMotion, effects });
  }
  await action();
  if (full) {
    const state = await page.evaluate(() => window.motionObservation);
    assert.ok(state.found, `${label}: expected motion ${effects.join(', ')} (found ${state.names.join(', ')})`);
    if (effects.includes('stroke')) assert.ok(!state.names.includes('stroke-dashoffset'), `${label}: the new arc resets immediately`);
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
      await screenshot(`${index + 1}-motion`);
    }
    await page.evaluate(() => { for (const animation of window.motionShot) animation.play(); });
  }
  await page.waitForFunction(selector => !document.getAnimations().some(animation =>
    animation.playState === 'running' && animation.effect?.target?.closest?.(selector)), selector);
  assert.deepEqual(await layout(page, measure), committed, `${label}: committed layout is stable through the animation`);
  if (capture) await screenshot('settled');
}

async function checkFocus(page, full) {
  const panel = page.locator('.focus-panel');
  const room = page.locator('.focus-room');
  const button = (surface, name) => surface.getByRole('button', { name, exact: typeof name === 'string' });
  const focusMotion = (area, measure) => async (label, effects, action, capture = {}) =>
    checkMotion(page, { label, selector: `${area} :is(.ring, .focus-phase-label)`, measure, full, effects, clip: null, action, ...capture });
  const cardMotion = focusMotion('.focus-panel', '.focus-ring');
  const roomMotion = focusMotion('.focus-room', '.room-ring');
  const fade = ['fade-in', 'focus-phase-out'];

  await button(panel, 'Skip').waitFor();
  await quiet(page);
  await checkMotion(page, {
    label: 'focus-stop-question', selector: '.focus-stop-question', measure: '.focus-stop-question', effects: ['toast-in'], full,
    action: async () => { await click(button(panel, 'Stop')); await panel.locator('.focus-stop-question').waitFor({ state: 'attached' }); },
  });
  await checkMotion(page, {
    label: 'focus-skip-question', selector: '.skip-card-content', measure: '.skip-card-content', effects: ['toast-in'], full,
    action: async () => { await click(button(panel, 'Skip')); await panel.locator('.skip-card-content').waitFor({ state: 'attached' }); },
  });
  await page.keyboard.press('Escape');
  await panel.locator('.skip-card-content').waitFor({ state: 'detached' });
  await cardMotion('focus-short-break', ['stroke', ...fade], async () => {
    await click(button(panel, /^Count the time so far/));
    await panel.locator('.ring.phase-short').waitFor({ state: 'attached' });
  }, { frameTimes: [25, 100], prepare: () => button(panel, 'Skip').click() });
  await cardMotion('focus-pause', ['opacity', ...fade], async () => {
    await click(button(panel, 'Pause'));
    await panel.locator('.ring[data-paused="true"]').waitFor({ state: 'attached' });
  });
  await cardMotion('focus-resume', ['opacity', ...fade], async () => {
    await click(button(panel, 'Resume'));
    await panel.locator('.ring[data-paused="false"]').waitFor({ state: 'attached' });
  });
  await cardMotion('focus-after-short-break', ['stroke', ...fade], async () => {
    await click(button(panel, 'Skip'));
    await panel.locator('.ring.phase-focus').waitFor({ state: 'attached' });
  });
  await button(panel, 'Start focus').click();
  await button(panel, 'Focus room').click();
  await room.waitFor();
  await page.clock.setFixedTime(noon + 120_000);
  await quiet(page);
  await roomMotion('room-long-break', ['stroke', ...fade], async () => {
    await click(button(room, /^Count the time so far/));
    await room.locator('.ring.phase-long').waitFor({ state: 'attached' });
  }, { frameTimes: [25, 100], prepare: () => button(room, 'Skip').click() });
  await roomMotion('room-pause', ['opacity', ...fade], async () => {
    await click(button(room, 'Pause'));
    await room.locator('.ring[data-paused="true"]').waitFor({ state: 'attached' });
  });
  await roomMotion('room-resume', ['opacity', ...fade], async () => {
    await click(button(room, 'Resume'));
    await room.locator('.ring[data-paused="false"]').waitFor({ state: 'attached' });
  });
  await roomMotion('room-after-long-break', ['stroke', ...fade], async () => {
    await click(button(room, 'Skip'));
    await room.locator('.ring.phase-focus').waitFor({ state: 'attached' });
  });
}

async function checkRoutine(page, full) {
  const room = page.locator('.routine-room');
  await room.waitFor();
  await quiet(page);
  for (const [name, direction, effect] of [['Next', 'forward', 'step-in-right'], ['Back', 'back', 'step-in-left']]) {
    await checkMotion(page, {
      label: `routine-${direction}`, selector: '.routine-stage', measure: '.routine-cue', full,
      effects: [effect, 'transform'], frameTimes: [35, 105], clip: null,
      action: async () => {
        await click(room.getByRole('button', { name, exact: true }));
        await room.locator(`.routine-cue[data-step-direction="${direction}"]`).waitFor({ state: 'attached' });
      },
    });
  }
  await room.getByRole('button', { name: 'Next', exact: true }).click();
  await quiet(page);
  await checkMotion(page, {
    label: 'routine-complete', selector: '.routine-cue', measure: '.routine-cue', full, effects: ['settle', 'tick-draw'],
    frameTimes: [35, 105], clip: null,
    action: async () => {
      await click(room.getByRole('button', { name: 'Done', exact: true }));
      await room.locator('.routine-cue.m-settle').waitFor({ state: 'attached' });
    },
  });
}

try {
  if (shots) await mkdir(shots, { recursive: true });
  for (const preference of ['attribute', 'system', 'full']) {
    const full = preference === 'full';
    const api = await demoAccount(client(server.url), { email: `motion-${preference}@example.test`, history: 0 });
    await api.put('inbox', { items: seed });
    const settings = (await api.get('settings')).value;
    const day = (await api.get(dayKey)).value;
    await api.put('settings', { ...settings, features: { ...settings.features, routines: true, habits: true },
      focus: { ...settings.focus, longEvery: 2, autoBreak: true }, metrics: [{ id: 'motion-habit', name: 'Read', kind: 'check', unit: '', target: null }] });
    await api.put(dayKey, { ...day, focus: { sessions: [], active: {
      phase: 'focus', startedAt: new Date(noon - 600_000).toISOString(), plannedMin: 25, pausedLeft: null, blockId: null, label: 'Draft the opening',
    } } });
    await api.put('routines', { log: {}, routines: [{ id: 'motion-routine', name: 'Desk reset', steps: [
      { id: 'clear', text: 'Put away loose papers' }, { id: 'plan', text: 'Write down the first task', minutes: 2 },
    ] }] });
    const context = await browser.newContext({
      viewport: { width: 1080, height: 760 }, reducedMotion: preference === 'system' ? 'reduce' : 'no-preference',
    });
    try {
      await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
      const page = await context.newPage();
      await page.clock.setFixedTime(noon);
      // A stored grant of full motion must also yield to the system preference.
      await page.addInitScript(mode => localStorage.setItem('sc-motion', mode), preference === 'attribute' ? 'reduce' : 'full');
      await page.goto(server.url + '/tasks');
      await page.locator(anchor).waitFor();
      await quiet(page);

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

      await page.goto(server.url + '/focus');
      await checkFocus(page, full);
      await page.goto(server.url + '/routines?run=motion-routine');
      await checkRoutine(page, full);

      await page.goto(server.url);
      const habit = page.locator('.b-habits').getByRole('button', { name: 'Read', exact: true });
      await habit.waitFor();
      await quiet(page);
      await checkMotion(page, {
        label: 'habits-complete', selector: '.b-habits-complete', measure: '.b-habits-complete', full,
        effects: ['settle', 'tick-draw'], frameTimes: [35, 105], clip: null,
        action: async () => {
          await click(habit);
          await page.locator('.b-habits-complete').waitFor({ state: 'attached' });
        },
      });
      console.log(`PASS motion (${preference}): lists and overlays, focus phase and pause, routine navigation and completion, habits completion, stable layout`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
  server.stop();
}
