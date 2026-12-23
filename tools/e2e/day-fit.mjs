import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const shots = 'reports/day-fit';
const date = '2026-11-18';
const key = 'day:' + date;
const clock = new Date(date + 'T15:40:00Z');
const sizes = [[1440, 900], [1366, 768], [1920, 1080], [861, 600]];
await mkdir(shots, { recursive: true });
const server = await startServer();
try {
  const api = await demoAccount(client(server.url), { today: new Date(date + 'T12:00:00'), history: 0 });
  const settings = (await api.get('settings')).value;
  const metrics = [...settings.metrics, ...Array.from({ length: 16 }, (_, index) => ({
    id: 'fit-' + index, name: 'Metric ' + (index + 1), kind: 'check', unit: '', target: null,
  }))];
  const day = (await api.get(key)).value;
  const browser = await launch({ args: ['--mute-audio', '--force-color-profile=srgb'] });
  try {
    const context = await browser.newContext({ timezoneId: 'UTC', reducedMotion: 'reduce' });
    await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    let page;
    const freshPage = async (width, height) => {
      await page?.close();
      page = await context.newPage();
      await page.setViewportSize({ width, height });
      await page.clock.setFixedTime(clock);
    };
    const open = async (day = date) => {
      await page.goto(server.url + '/day/' + day);
      await page.locator('.grid-wrap .col.active').waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    };
    const measure = () => page.evaluate(() => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      const root = document.documentElement, grid = document.querySelector('.grid-wrap');
      return {
        vertical: root.scrollHeight - innerHeight,
        horizontal: root.scrollWidth - innerWidth,
        bottom: innerHeight - 32,
        scrollY,
        spread: rect('.spread').bottom,
        left: rect('.page-left').bottom,
        plan: rect('.plan').bottom,
        scrollTop: grid.scrollTop,
        gridTop: rect('.grid-wrap').top,
        gridBottom: rect('.grid-wrap').bottom,
        headTop: rect('.col.active .col-head').top,
        headBottom: rect('.col.active .col-head').bottom,
        now: rect('.now-line').top,
      };
    });
    const assertFit = async label => {
      const m = await measure();
      assert.ok(m.vertical <= 1 && m.horizontal <= 1 && m.scrollY === 0, label + ' document overflow ' + JSON.stringify(m));
      for (const edge of ['spread', 'left', 'plan']) {
        assert.ok(Math.abs(m[edge] - m.bottom) <= 1, label + ' ' + edge + ' bottom ' + JSON.stringify(m));
      }
      assert.ok(m.scrollTop > 0 && m.now > m.headBottom && m.now < m.gridBottom, label + ' now visibility ' + JSON.stringify(m));
      assert.ok(Math.abs(m.headTop - m.gridTop) <= 1, label + ' sticky header');
    };

    for (const variant of ['normal', 'dense', 'review']) {
      await api.put('settings', { ...settings, startHour: 7, endHour: 22, reviewDay: variant === 'review' ? 3 : 6,
        metrics: variant === 'dense' ? metrics : settings.metrics });
      for (const [width, height] of sizes) {
        await freshPage(width, height);
        await open();
        assert.equal(await page.locator('.day-dense').count(), Number(variant === 'dense'));
        assert.equal(await page.getByTestId('review-prompt').count(), Number(variant === 'review'));
        const label = variant + ' ' + width + 'x' + height;
        await assertFit(label);
        if (variant === 'normal' && width <= 1440 && width >= 1366) {
          for (const colorScheme of ['light', 'dark']) {
            await page.emulateMedia({ colorScheme });
            await page.screenshot({ path: `${shots}/${width}x${height}-${colorScheme}.png` });
          }
          await page.emulateMedia({ colorScheme: 'light' });
        }
        if (variant === 'review') {
          await page.getByTestId('review-prompt').locator('button').click();
          await assertFit(label + ' after dismissal');
          await page.evaluate(date => localStorage.removeItem('sc-review-' + date), date);
        }
        console.log('PASS ' + label);
      }
    }

    await freshPage(1366, 768);
    const future = '2026-11-19';
    const block = { id: 'fit-late', start: 960, end: 1020, label: 'Late block', kind: 'deep', note: '' };
    await api.put('day:' + future, { ...day, columns: [{ from: null, closedAt: null, blocks: [block] }], tasks: [
      { id: 'fit-task', text: 'Drag this task', done: false },
    ] });
    await open(future);
    await page.locator('.day-free').click();
    const gaps = page.locator('.day-gaps li button');
    assert.equal(await gaps.count(), 2);
    await gaps.last().click();
    await page.locator('#be-label').waitFor();
    assert.equal(await page.locator('#be-start').inputValue(), '1020');
    await page.keyboard.press('Escape');
    await page.locator('#be-label').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.col.active .block').count(), 1, 'cancelling the slot leaves the plan unchanged');
    const late = page.getByRole('button', { name: /Late block/ });
    const grid = page.locator('.grid-wrap');
    const bounds = await grid.boundingBox(), target = await late.boundingBox();
    const sticky = await page.locator('.col-head').boundingBox();
    assert.ok(await grid.evaluate(el => el.scrollTop) > 0 && target.y >= sticky.y + sticky.height &&
      target.y + target.height <= bounds.y + bounds.height, 'future day shows the first block');
    const x = target.x + target.width / 2, y = target.y + target.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 18, { steps: 6 });
    await page.mouse.up();
    await page.getByRole('button', { name: /Late block.*16:15/ }).waitFor();
    const grip = await page.locator('.check-row .grip').boundingBox();
    const body = await page.locator('.col.active .col-body').boundingBox();
    const dropY = body.y + (18 * 60 + 2 - 7 * 60) * 1.2;
    assert.ok(dropY > sticky.y + sticky.height && dropY < bounds.y + bounds.height, 'task drop point is inside the scroller');
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, dropY, { steps: 12 });
    await page.mouse.up();
    await page.locator('#be-label').waitFor();
    assert.equal(await page.locator('#be-label').inputValue(), 'Drag this task');
    await page.waitForFunction(() => [...document.querySelectorAll('.col.active .block')]
      .some(block => /Drag this task.*18:00/.test(block.getAttribute('aria-label'))));
    await page.keyboard.press('Escape');
    console.log('PASS first block, block drag and task drop inside the scrolled grid');

    await page.emulateMedia({ media: 'print' });
    assert.equal(await grid.evaluate(el => getComputedStyle(el).overflowY), 'visible');
    await api.put(key, { ...day, columns: [
      { from: null, closedAt: 900, blocks: [{ ...block, id: 'old-plan', label: 'Earlier plan' }] },
      { from: 900, closedAt: null, blocks: [
        { ...block, id: 'current-plan', start: 920, label: 'Current plan' },
        { ...block, id: 'narrow-1', start: 960, end: 975, label: 'First short block' },
        { ...block, id: 'narrow-2', start: 975, end: 990, label: 'Second short block' },
      ] },
    ] });
    await freshPage(360, 740);
    await open();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      document.documentElement.scrollHeight > innerHeight), 'phone uses natural document flow without horizontal overflow');
    await page.locator('.plan-head .phone-only button').first().press('Enter');
    assert.ok(await page.locator('.col.closed.shown').isVisible(), 'the earlier plan is selected on the phone');
    await page.getByTitle('Jump to the current time').press('Enter');
    const currentBlock = page.getByRole('button', { name: /Current plan,/ });
    assert.ok(await currentBlock.isVisible(), 'jumping to now switches to the current revision');
    assert.equal(await currentBlock.evaluate(el => el === document.activeElement), true, 'keyboard focus follows the jump');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#be-label').inputValue(), 'Current plan');
    await page.keyboard.press('Escape');
    await page.locator('#be-label').waitFor({ state: 'hidden' });
    assert.equal(await currentBlock.evaluate(el => el === document.activeElement), true, 'closing the editor returns to the current block');
    console.log('PASS keyboard jump from an earlier revision opens the current block');
    const firstShort = await page.getByRole('button', { name: /First short block/ }).boundingBox();
    const secondShort = await page.getByRole('button', { name: /Second short block/ }).boundingBox();
    assert.ok(firstShort.height >= 24 && secondShort.height >= 24, 'adjacent quarter-hour blocks have 24px touch targets');
    assert.ok(firstShort.y + firstShort.height <= secondShort.y, 'the touch targets do not overlap');
    console.log('PASS quarter-hour blocks fit separate 24px touch targets');
    await page.locator('.day-jumps button').first().click();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tasks-h');
    await page.locator('.plan-guide summary').click();
    assert.ok(await page.locator('.plan-actual-help').isVisible());
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    console.log('PASS print overflow, phone shortcuts and plan guide');
  } finally {
    await browser.close();
  }
} finally {
  await server.stop();
}
