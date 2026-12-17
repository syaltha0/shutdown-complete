// npm run build && node tools/e2e/routines.mjs [--shots]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const shots = process.argv.includes('--shots') && resolve(import.meta.dirname, '../../reports/shots/routines');
const day = '2026-12-16';
const server = await startServer();
let browser;
let checks = 0;

async function check(name, test) {
  try {
    await test();
    checks++;
    console.log(`PASS  ${name}`);
  } catch (error) {
    console.error(`FAIL  ${name}`);
    throw error;
  }
}

async function saved(api, predicate, key = 'routines') {
  const deadline = Date.now() + 5000;
  do {
    const { value, version } = await api.get(key);
    if (value && predicate(value, version)) return value;
    await new Promise(resolve => setTimeout(resolve, 100));
  } while (Date.now() < deadline);
  assert.fail(`The expected ${key} document did not save`);
}

try {
  const api = await demoAccount(client(server.url), { lang: 'en', history: 0 });
  const settings = (await api.get('settings')).value;
  browser = await launch();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 }, locale: 'en-GB', timezoneId: 'Europe/Istanbul', reducedMotion: 'reduce',
  });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.install({ time: new Date(`${day}T12:00:00+03:00`) });

  const open = () => page.goto(`${server.url}/routines`);
  const button = (name, root = page) => root.getByRole('button', { name, exact: true });
  const heading = (name, root = page) => root.getByRole('heading', { name, exact: true });
  const card = name => page.locator('.routine-card').filter({ has: heading(name) });
  const editor = page.locator('dialog.routine-editor');
  const room = page.locator('dialog.routine-room');
  let morning;
  let completed;

  await check('enabling Routines exposes the screen and its three starters', async () => {
    await open();
    await page.waitForURL(`${server.url}/`);
    await api.put('settings', { ...settings, features: { ...settings.features, routines: true } });
    await open();
    await heading('Routines').waitFor();
    for (const label of ['Morning', 'Start studying or working', 'Weekly reset', 'Start from scratch']) await button(label).waitFor();
  });

  await check('the Morning starter creates and saves a three-step routine', async () => {
    await button('Morning').click();
    await heading('Morning', card('Morning')).waitFor();
    const doc = await saved(api, value => value.routines[0]?.name === 'Morning');
    morning = doc.routines[0];
    assert.equal(morning.steps.length, 3);
    assert.ok(await card('Morning').getByText('3 steps · 10 min').isVisible());
  });

  await check('editing text, minutes, and suggestions works with keyboard reordering', async () => {
    await button('Edit Morning').click();
    await editor.getByLabel('Step 1', { exact: true }).fill('Fill a glass of water');
    await editor.getByLabel('Minutes for step 1', { exact: true }).fill('4');
    await editor.getByLabel('Minutes for step 3', { exact: true }).fill('');
    await button('Move step 1 down', editor).press('Enter');
    assert.equal(await editor.getByLabel('Step 2', { exact: true }).inputValue(), 'Fill a glass of water');
    await button('Mon', editor).click();
    await button('Wed', editor).click();
    await editor.getByLabel('Suggested time').fill('13:10');
    await button('Save', editor).click();
    await editor.waitFor({ state: 'hidden' });
    await card('Morning').getByText('3 steps · 9 min').waitFor();
    const doc = await saved(api, value => value.routines[0]?.steps[1]?.text === 'Fill a glass of water');
    assert.equal(doc.routines[0].steps[1].minutes, 4);
    assert.deepEqual(doc.routines[0].days, [0, 2]);
    assert.equal(doc.routines[0].time, '13:10');
  });

  await check('Add to today saves a personal block at the suggested time and reports overlap', async () => {
    const key = `day:${day}`;
    const add = button('Add to today', card('Morning'));
    const blocksOf = value => value.columns.at(-1).blocks.filter(block => block.label === 'Morning');
    await add.click();
    await page.getByText('Routine added to today.', { exact: true }).waitFor();
    const view = page.getByRole('link', { name: 'View today' });
    assert.equal(await view.getAttribute('href'), `/day/${day}`);
    const result = await saved(api, value => blocksOf(value).length === 1, key);
    const [block] = blocksOf(result);
    assert.deepEqual(block, { id: block.id, label: 'Morning', note: '', kind: 'personal', start: 790, end: 799 });
    await add.click();
    await page.getByText('Routine added to today. It overlaps another block.', { exact: true }).waitFor();
    const overlap = blocksOf(await saved(api, value => blocksOf(value).length === 2, key));
    assert.notEqual(overlap[0].id, overlap[1].id);
    await view.click();
    await page.waitForURL(`${server.url}/day/${day}`);
  });

  await check('a direct run link opens after load and closing removes only run from history', async () => {
    await page.goto(`${server.url}/routines?run=${morning.id}&keep=1`);
    await heading('Stretch', room).waitFor();
    const historyLength = await page.evaluate(() => history.length);
    await page.keyboard.press('Escape');
    await room.waitFor({ state: 'hidden' });
    await page.waitForURL(`${server.url}/routines?keep=1`);
    assert.equal(await page.evaluate(() => history.length), historyLength);
  });

  await check('Home shows due routines with a Start link and hides them when the feature is off', async () => {
    const tile = page.locator('.b-today');
    const section = tile.getByRole('region', { name: 'Routines today' });
    const enabled = (await api.get('settings')).value;
    await page.goto(server.url);
    await section.getByText('9 min · 13:10').waitFor();
    const start = section.getByRole('link', { name: 'Start Morning' });
    assert.equal(await start.getAttribute('href'), `/routines?run=${morning.id}`);
    await page.setViewportSize({ width: 360, height: 800 });
    assert.ok((await start.boundingBox()).height >= 44);
    assert.ok(await section.evaluate(el => el.scrollWidth <= el.clientWidth));
    await start.click();
    await page.waitForURL(`${server.url}/routines?run=${morning.id}`);
    await heading('Stretch', room).waitFor();
    await api.put('settings', { ...enabled, features: { ...enabled.features, routines: false } });
    await page.goto(server.url);
    await tile.waitFor();
    assert.equal(await section.count(), 0);
    await api.put('settings', enabled);
    await page.setViewportSize({ width: 1440, height: 900 });
    await open();
  });

  await check('the run counts down timed steps, counts up untimed steps, and logs keyboard completion', async () => {
    const start = button('Start', card('Morning'));
    await start.click();
    await heading('Stretch', room).waitFor();
    assert.equal(await room.getByRole('timer').innerText(), '05:00\nTime remaining');
    await page.clock.fastForward(2100);
    await room.getByText(/^04:5[67]$/).waitFor();
    await page.keyboard.press('Space');
    await heading('Fill a glass of water', room).waitFor();
    await page.keyboard.press('Enter');
    await heading('Review today’s plan', room).waitFor();
    await room.getByText('Time elapsed', { exact: true }).waitFor();
    await page.clock.fastForward(2100);
    await room.getByText(/^00:0[23]$/).waitFor();
    await page.keyboard.press('Space');
    await heading('Routine complete', room).waitFor();
    assert.ok(await room.getByText('Total time').isVisible());
    await page.keyboard.press('Escape');
    await room.waitFor({ state: 'hidden' });
    assert.ok(await start.evaluate(el => el === document.activeElement));
    await card('Morning').getByText('Done today', { exact: true }).waitFor();
    await card('Morning').getByText('1 day this week', { exact: true }).waitFor();
    completed = await saved(api, value => value.log[day]?.includes(morning.id));
    assert.deepEqual(completed.log[day], [morning.id]);
  });

  await check('Home leaves completed routines out of today', async () => {
    await api.put('routines', { ...completed, routines: [...completed.routines,
      { id: 'afternoon', name: 'Afternoon', days: [2], steps: [{ id: 'walk', text: 'Take a walk' }] },
      { id: 'weekend', name: 'Weekend', days: [6], steps: [{ id: 'rest', text: 'Rest' }] },
    ] });
    await page.goto(server.url);
    const section = page.getByRole('region', { name: 'Routines today' });
    await section.getByRole('link', { name: 'Start Afternoon' }).waitFor();
    assert.equal(await section.getByRole('link').count(), 1);
    await api.put('routines', completed);
    await open();
  });

  await check('reload preserves the routine and completion, and deletion asks for confirmation', async () => {
    await page.reload();
    await card('Morning').getByText('Done today', { exact: true }).waitFor();
    await button('Edit Morning').click();
    await button('Delete routine', editor).click();
    const confirm = page.locator('dialog.routine-confirm');
    await confirm.waitFor();
    assert.ok(await confirm.getByText('Delete “Morning” and its completion history?').isVisible());
    await button('Cancel', confirm).click();
    assert.ok(await editor.isVisible());
    await button('Delete routine', editor).click();
    await button('Delete routine', confirm).click();
    await button('Morning').waitFor();
    await saved(api, value => !value.routines.length && !value.log[day]);
  });

  await check('360px list, editor and full-screen run fit, with 44px touch controls', async () => {
    await api.put('routines', completed);
    await page.setViewportSize({ width: 360, height: 800 });
    await open();
    await card('Morning').waitFor();
    async function fits(selector) {
      assert.ok(await page.evaluate(selector => {
        const view = document.querySelector(selector);
        return document.documentElement.scrollWidth <= innerWidth && view.scrollWidth <= view.clientWidth
          && [...view.querySelectorAll('button')].every(el => el.getBoundingClientRect().height >= 44);
      }, selector));
    }
    await fits('.routines-screen');
    await button('Edit Morning').click();
    await fits('.routine-editor .overlay-body');
    await page.keyboard.press('Escape');
    await button('Start', card('Morning')).click();
    await fits('.routine-room');
    const bounds = await room.boundingBox();
    assert.equal(bounds.width, 360);
    assert.equal(bounds.height, 800);
    await page.keyboard.press('Escape');
  });

  await check('Turkish renders the screen, history, editor and run', async () => {
    await api.put('settings', { ...(await api.get('settings')).value, lang: 'tr' });
    await open();
    await heading('Rutinler').waitFor();
    await card('Morning').getByText('Bugün tamamlandı', { exact: true }).waitFor();
    await button('Morning rutinini düzenle').click();
    await editor.getByLabel('Rutin adı').waitFor();
    await page.keyboard.press('Escape');
    await button('Başlat', card('Morning')).click();
    await room.getByText('3 adımdan 1. adım', { exact: true }).waitFor();
    await page.keyboard.press('Escape');
    assert.deepEqual(errors, []);
  });

  if (shots) {
    mkdirSync(shots, { recursive: true });
    const dayKey = `day:${day}`;
    const sampleDay = (await api.get(dayKey)).value;
    sampleDay.columns.at(-1).blocks.pop();
    const sample = {
      ...completed,
      routines: [...completed.routines,
        { id: 'study', name: 'Start studying or working', steps: [
          { id: 'clear', text: 'Clear your workspace', minutes: 2 },
          { id: 'ready', text: 'Gather what you need', minutes: 3 },
          { id: 'choose', text: 'Choose the first task' },
        ], days: [0, 1, 2, 3, 4], time: '09:00' },
        { id: 'reset', name: 'Weekly reset', steps: [
          { id: 'review', text: 'Review the past week', minutes: 10 },
          { id: 'inbox', text: 'Clear your inbox', minutes: 10 },
          { id: 'plan', text: 'Plan next week’s priorities', minutes: 10 },
        ], days: [6], time: '17:00' },
      ],
      log: { ...completed.log, '2026-12-14': ['study'], '2026-12-13': ['reset'], '2026-12-12': [morning.id] },
    };
    await api.put('settings', { ...(await api.get('settings')).value, lang: 'en' });
    for (const theme of ['light', 'dark']) {
      await page.evaluate(theme => localStorage.setItem('sc-theme', theme), theme);
      for (const width of [1440, 390]) {
        await api.put(dayKey, sampleDay);
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        const shot = async state => {
          await page.evaluate(() => document.fonts.ready.then(() => true));
          await page.mouse.move(0, 0);
          await page.screenshot({ path: resolve(shots, `${state}-${theme}-${width}.png`), animations: 'disabled' });
        };
        await api.put('routines', { routines: [], log: {} });
        await open();
        await page.waitForFunction(theme => document.documentElement.dataset.theme === theme, theme);
        await button('Morning').waitFor();
        await shot('empty');
        const { version: seededVersion } = await api.put('routines', sample);
        await open();
        await card('Weekly reset').waitFor();
        await shot('list');
        await page.goto(server.url);
        await page.locator('.b-today-routines').getByText('Start studying or working', { exact: true }).waitFor();
        await shot('home');
        await open();
        await button('Add to today', card('Morning')).click();
        await page.getByRole('link', { name: 'View today' }).waitFor();
        await shot('added');
        await button('Edit Morning').click();
        await editor.waitFor();
        await shot('editor');
        await page.keyboard.press('Escape');
        await button('Start', card('Morning')).click();
        await page.clock.fastForward(18000);
        await page.keyboard.press('Space');
        await heading('Fill a glass of water', room).waitFor();
        await page.clock.fastForward(26000);
        await shot('run');
        await page.keyboard.press('Enter');
        await page.clock.fastForward(10000);
        await page.keyboard.press('Space');
        await heading('Routine complete', room).waitFor();
        await shot('complete');
        await page.keyboard.press('Escape');
        await saved(api, (value, version) => version > seededVersion && value.log[day]?.includes(morning.id));
      }
    }
  }
  console.log(`all ${checks} checks passed`);
} finally {
  await browser?.close();
  server.stop();
}
