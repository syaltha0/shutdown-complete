import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount, weekOf, WORDS } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const today = '2026-12-19'; // Saturday, so opening the week must scroll horizontally.
const now = new Date(2026, 11, 19, 10);
const findings = [];
const pass = name => console.log('PASS ' + name);

async function withPage(browser, server, api, options, test) {
  const context = await browser.newContext({ reducedMotion: 'reduce', timezoneId: 'Europe/Istanbul',
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, ...options });
  try {
    await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    const page = await context.newPage();
    await page.clock.setFixedTime(new Date(`${today}T10:00:00+03:00`));
    await test(page);
  } finally {
    await context.close();
  }
}

// Finding #2
findings.push(async (browser, server, api) => {
  await withPage(browser, server, api, {}, async page => {
    await page.goto(`${server.url}/day/${today}`);
    const schedule = page.getByRole('button', { name: `Schedule “${WORDS.en.task2}”`, exact: true });
    const box = await schedule.boundingBox();
    assert.ok(box && box.width >= 24 && box.height >= 24);
    assert.equal(await schedule.evaluate(el => getComputedStyle(el.closest('.row-tools')).opacity), '1');
    await schedule.tap();
    const dialog = page.locator('dialog.block-editor-sheet[open]');
    await dialog.waitFor();
    assert.ok(await dialog.locator('input, textarea').evaluateAll((fields, task) => fields.some(el => el.value === task), WORDS.en.task2));
    await page.keyboard.press('Escape');
    assert.equal(await schedule.evaluate(el => el === document.activeElement), true);
    pass('Day task has a visible 24px touch scheduling action and restores focus');
  });
});

// Run findings
const server = await startServer();
let browser;
try {
  const api = await demoAccount(client(server.url), { today: now, history: 5 });
  browser = await launch();
  for (const test of findings) await test(browser, server, api);
} finally {
  await browser?.close();
  await server.stop();
}
