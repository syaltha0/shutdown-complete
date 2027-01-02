import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const total = 5000;
const server = await startServer();
let browser;
try {
  const api = await demoAccount(client(server.url), { lang: 'en' });
  const items = Array.from({ length: total }, (_, index) => ({
    id: `large-${index}`,
    text: `Task ${String(index).padStart(4, '0')}`,
    done: false,
    tags: [index % 2 ? 'odd' : 'even'],
    after: index % 2 ? ['large-0'] : undefined,
  })).reverse();
  await api.put('inbox', { items, filters: [{ id: 'odd-filter', name: 'Odd tasks', tag: 'odd' }] });
  browser = await launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  await context.addInitScript(() => localStorage.setItem('sc-tasks-sort', 'title'));
  const page = await context.newPage();
  await page.goto(server.url + '/tasks');
  const rows = page.locator('.tk-rows .tk-row');
  await rows.first().waitFor();
  const mounted = await rows.count();
  console.log(`Mounted task rows at unfiltered load: ${mounted}/${total}`);
  if (!process.argv.includes('--measure-only')) {
    assert.ok(mounted <= total / 2);
    const row = (index) => page.locator(`.tk-row[data-id="large-${index}"]`);
    assert.equal(await rows.first().getAttribute('data-id'), 'large-0');
    assert.match(await row(1).locator('.tk-blocked-by').innerText(), /Task 0000/);
    assert.equal(await row(64).count(), 0);

    const star = row(63).locator('.tk-star');
    const firstRow = await row(0).elementHandle();
    await star.focus();
    await row(64).waitFor({ state: 'attached' });
    const search = page.locator('.tk-search input[type="search"]');
    await search.fill('Task 0');
    await row(64).waitFor({ state: 'detached' });
    assert.ok(await firstRow.evaluate(node => node.isConnected));
    await search.clear();
    assert.equal(await rows.count(), mounted);
    assert.ok(await firstRow.evaluate(node => node.isConnected));
    await star.focus();
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.closest('.tk-row')?.dataset.id), 'large-64');
    const open = row(64).locator('.tk-open');
    await open.click();
    const detail = page.locator('.tk-detail');
    await detail.waitFor();
    assert.equal(await detail.locator('.tk-d-title').inputValue(), 'Task 0064');
    await detail.locator('.tk-advanced summary').click();
    const deps = detail.locator('#tk-deps-search');
    const choices = detail.locator('.tk-deps-opt');
    await deps.focus();
    await choices.first().waitFor();
    assert.deepEqual(await choices.allTextContents(), Array.from({ length: 8 }, (_, i) => `Task ${total - i - 1}`));
    await deps.fill('Task 0001');
    await choices.filter({ hasText: 'Task 0001' }).waitFor();
    assert.deepEqual(await choices.allTextContents(), ['Task 0001']);
    await detail.getByRole('button', { name: 'Close', exact: true }).click();
    assert.ok(await open.evaluate((button) => document.activeElement === button));

    const grip = row(64).locator('.tk-grip');
    await grip.press('ArrowDown');
    await page.waitForFunction(() => {
      const moved = document.querySelector('.tk-row[data-id="large-64"]');
      return moved.previousElementSibling?.dataset.id === 'large-65' && moved.contains(document.activeElement);
    });

    await page.getByRole('button', { name: /Odd tasks/ }).click();
    await rows.first().waitFor();
    assert.equal(await rows.first().getAttribute('data-id'), 'large-1');
    assert.match(await page.locator('.tk-views button', { hasText: 'Odd tasks' }).innerText(), /2500/);
    await page.getByRole('button', { name: 'Select', exact: true }).click();
    await page.getByRole('button', { name: 'Select all', exact: true }).click();
    await page.getByRole('toolbar', { name: '2500 selected' }).waitFor();
    await page.getByRole('button', { name: 'Done selecting', exact: true }).click();

    const source = row(1).locator('.tk-grip');
    await source.scrollIntoViewIfNeeded();
    const start = await source.boundingBox();
    const scrollport = page.locator('.tk-rows');
    const viewport = await scrollport.boundingBox();
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(viewport.x + viewport.width / 2, viewport.y + viewport.height - 8);
    await page.waitForFunction(() => {
      const edge = document.querySelector('.tk-row[data-id="large-129"]');
      const { top, height } = document.querySelector('.tk-rows').getBoundingClientRect();
      return edge && edge.getBoundingClientRect().bottom < top + height / 2;
    }, null, { timeout: 20_000 });
    const point = { x: viewport.x + viewport.width / 2, y: viewport.y + viewport.height / 2 };
    await page.mouse.move(point.x, point.y);
    const hit = await page.waitForFunction(({ x, y }) => {
      const element = document.elementFromPoint(x, y)?.closest('.tk-row.drop-before, .tk-row.drop-after');
      return element && { id: element.dataset.id, after: element.classList.contains('drop-after') };
    }, point);
    const target = await hit.jsonValue();
    assert.ok(Number(target.id.split('-')[1]) > 127);
    await page.mouse.up();
    await page.waitForFunction(({ id, after }) => {
      const moved = document.querySelector('.tk-row[data-id="large-1"]');
      return (after ? moved?.previousElementSibling : moved?.nextElementSibling)?.dataset.id === id;
    }, target);
    console.log('Large list checks passed for keyboard order, focus, filtering, bulk selection and drag across batches');
  }
} finally {
  await browser?.close();
  server.stop();
}
