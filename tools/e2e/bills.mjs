// npm run build && node tools/e2e/bills.mjs [--shots]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const screenshotDir = process.argv.includes('--shots') ? resolve('reports/shots/bills') : null;
const server = await startServer();
let browser;

try {
  const api = await demoAccount(client(server.url), { history: 0 });
  const settings = (await api.get('settings')).value;
  const enabled = { ...settings, features: { ...settings.features, bills: true } };
  await api.put('settings', enabled);
  browser = await launch();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'en-GB', timezoneId: 'UTC', colorScheme: 'light', reducedMotion: 'reduce', hasTouch: true,
  });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(new Date('2026-05-15T12:00:00Z'));
  const screen = page.locator('.bills-page');
  const button = name => screen.getByRole('button', { name, exact: true });
  const month = () => page.locator('section[aria-labelledby="bills-month"]');
  const dialog = name => page.getByRole('dialog', { name });
  const eur = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'EUR' }).format;
  const metric = label => screen.locator('.bills-summary > div').filter({ has: page.getByText(label, { exact: true }) }).locator('dd');

  async function saved(predicate) {
    for (let attempt = 0; attempt < 40; attempt++) {
      const { value } = await api.get('bills');
      if (value && predicate(value)) return value;
      await delay(100);
    }
    assert.fail('Timed out waiting for the bills document to save');
  }

  async function checkFit() {
    assert.deepEqual(await page.evaluate(() => {
      const out = [...document.querySelectorAll('.bills-page :is(button, select, .bills-check), .bills-dialog :is(button, input, select, textarea)')]
        .filter(element => {
          const bounds = element.getBoundingClientRect();
          return bounds.width && (bounds.left < 0 || bounds.right > innerWidth);
        }).map(element => element.outerHTML);
      if (document.documentElement.scrollWidth > innerWidth) out.push('Document overflows');
      return out;
    }), []);
  }

  async function capture(state) {
    if (!screenshotDir) return;
    mkdirSync(screenshotDir, { recursive: true });
    for (const width of [1440, 390]) {
      const height = width === 390 && state === 'this-month' ? 1650 : 900;
      await page.setViewportSize({ width, height });
      for (const colorScheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme });
        await page.waitForFunction(theme => document.documentElement.dataset.theme === theme, colorScheme);
        await page.evaluate(async () => { await document.fonts.ready; window.scrollTo(0, 0); });
        await checkFit();
        await page.screenshot({ path: resolve(screenshotDir, `${state}-${colorScheme}-${width}.png`), fullPage: true });
      }
    }
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 1440, height: 900 });
  }

  async function add({ name, amount, date, cycle = 'monthly', kind = 'bill' }) {
    const form = dialog('Add a bill');
    await form.getByLabel('Name', { exact: true }).fill(name);
    await form.getByLabel('Amount (EUR)').fill(amount);
    await form.getByLabel('Next due date').fill(date);
    await form.getByLabel('Frequency').selectOption(cycle);
    await form.getByLabel('Type', { exact: true }).selectOption(kind);
    await form.getByRole('button', { name: 'Save', exact: true }).click();
    await form.waitFor({ state: 'hidden' });
  }

  await page.goto(`${server.url}/bills`);
  await screen.getByRole('heading', { name: 'Bills & subscriptions', level: 1 }).waitFor();
  await button('Add your first bill').waitFor();
  assert.equal(await screen.getByLabel('Currency').inputValue(), 'EUR');
  await capture('empty');
  await button('Add your first bill').click();
  const addSheet = dialog('Add a bill');
  await addSheet.waitFor();
  await capture('add-sheet');
  await page.keyboard.press('Escape');
  await addSheet.waitFor({ state: 'hidden' });
  assert.ok(await button('Add your first bill').evaluate(el => el === document.activeElement));
  await button('Add your first bill').click();
  await add({ name: 'Rent', amount: '100,50', date: '2026-05-18' });
  await button('Add').click();
  await add({ name: 'Streaming subscription', amount: '120', date: '2026-05-08', cycle: 'yearly', kind: 'subscription' });
  await button('Add').click();
  await add({ name: 'Internet', amount: '35', date: '2026-05-24' });
  assert.equal(await metric('Still to pay this month').textContent(), eur(255.50));
  assert.equal(await metric('Paid this month').textContent(), eur(0));
  assert.equal(await metric('Monthly subscription cost').textContent(), eur(10));
  assert.equal(await metric('Estimated yearly total').textContent(), eur(1746));
  assert.deepEqual(await month().locator('.bills-overdue').evaluateAll(nodes => nodes.map(el => el.dateTime)), ['2026-05-08']);
  const rentPaid = () => month().getByRole('checkbox', { name: /^Paid: Rent,/ });
  await rentPaid().check();
  assert.equal(await metric('Still to pay this month').textContent(), eur(155));
  assert.equal(await metric('Paid this month').textContent(), eur(100.50));
  const upcoming = page.getByRole('region', { name: 'Next 30 days' });
  assert.equal(await upcoming.getByRole('checkbox', { name: /^Paid: Rent,/ }).isChecked(), true);
  assert.equal(await upcoming.getByText('Streaming subscription', { exact: true }).count(), 0);
  await saved(value => value.items.find(bill => bill.name === 'Rent')?.paid.includes('2026-05-18'));
  await capture('this-month');
  console.log('PASS  add monthly and yearly bills, comma decimals, overdue date, upcoming list and updated totals');

  await button('Next month').click();
  await month().getByText('June 2026', { exact: true }).waitFor();
  assert.equal(await rentPaid().isChecked(), false);
  assert.equal(await month().getByText('Streaming subscription', { exact: true }).count(), 0);
  assert.equal(await metric('Paid this month').textContent(), eur(100.50));
  await button('Previous month').click();
  assert.equal(await rentPaid().isChecked(), true);
  await page.reload();
  await rentPaid().waitFor();
  assert.equal(await rentPaid().isChecked(), true);
  assert.equal(await metric('Paid this month').textContent(), eur(100.50));
  console.log('PASS  month navigation separates due dates and reload keeps payment history');

  await page.setViewportSize({ width: 360, height: 800 });
  await checkFit();
  const paidTarget = rentPaid().locator('..');
  assert.ok((await paidTarget.boundingBox()).height >= 44);
  await button('Edit: Internet').click();
  const edit = dialog('Edit bill');
  await checkFit();
  await edit.getByLabel('Amount (EUR)').fill('40.25');
  await edit.getByLabel('Note (optional)').fill('Home connection');
  await edit.getByRole('button', { name: 'Save', exact: true }).click();
  await saved(value => value.items.some(bill => bill.amount === 40.25 && bill.note === 'Home connection'));
  await button('Archive: Internet').click();
  assert.equal(await month().getByText('Internet', { exact: true }).count(), 0);
  await button('Restore: Internet').click();
  await month().getByText('Internet', { exact: true }).waitFor();
  console.log('PASS  360px fits with 44px payment targets, editing, archive and restore');

  await button('Delete: Streaming subscription').click();
  const confirm = dialog('Delete this bill?');
  await confirm.waitFor();
  await page.keyboard.press('Escape');
  await confirm.waitFor({ state: 'hidden' });
  assert.ok(await button('Delete: Streaming subscription').evaluate(el => el === document.activeElement));
  await button('Delete: Streaming subscription').click();
  await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
  await saved(value => value.items.length === 2);
  assert.equal(await metric('Monthly subscription cost').textContent(), eur(0));
  console.log('PASS  delete requires confirmation and Escape restores focus');

  await screen.getByLabel('Currency').selectOption('TRY');
  await saved(value => value.currency === 'TRY');
  await api.put('settings', { ...enabled, lang: 'tr' });
  await page.reload();
  await screen.getByRole('heading', { name: 'Faturalar ve abonelikler', level: 1 }).waitFor();
  const tryFormat = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' }).format;
  assert.equal(await metric('Bu ay ödenen').textContent(), tryFormat(100.50));
  assert.equal(await screen.getByLabel('Para birimi').inputValue(), 'TRY');
  await checkFit();
  console.log('PASS  chosen currency persists and Turkish labels and TRY formatting fit at 360px');
} finally {
  try {
    await browser?.close();
  } finally {
    server.stop();
  }
}
