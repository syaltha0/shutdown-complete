// npm run build && node tools/e2e/bills.mjs [--shots]
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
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
  const context = await browser.newContext({ bypassCSP: true,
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
      const out = [...document.querySelectorAll('.bills-page :is(button, select, .bills-check), .bills-dialog :is(button, input, select, textarea), .shutdown-bills .btn')]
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
    const form = page.locator('.bills-dialog'); // its title follows the chosen type
    await form.getByLabel('Name', { exact: true }).fill(name);
    await form.getByLabel('Amount (EUR)').fill(amount);
    await form.getByLabel('Next due date').fill(date);
    await form.getByRole('group', { name: 'Frequency' }).getByRole('button', { name: cycle, exact: false }).click();
    await form.getByRole('group', { name: 'Type' }).getByRole('button', { name: kind, exact: false }).click();
    await form.getByRole('button', { name: 'Save', exact: true }).click();
    await form.waitFor({ state: 'hidden' });
  }

  await page.goto(`${server.url}/bills`);
  await screen.getByRole('heading', { name: 'Bills & subscriptions', level: 1 }).waitFor();
  await button('Add your first bill').waitFor();
  assert.equal(await screen.locator('.bills-currency').innerText(), 'EUR');
  await capture('empty');
  await button('Add your first bill').click();
  const addSheet = dialog('Add a bill');
  await addSheet.waitFor();
  await capture('add-sheet');
  await addSheet.getByLabel('Next due date').fill('2026-01-31');
  const preview = addSheet.locator('.bill-preview time');
  assert.deepEqual(await preview.evaluateAll(dates => dates.map(el => el.dateTime)), ['2026-05-31', '2026-06-30', '2026-07-31']);
  await addSheet.locator('.bill-extras summary').click();
  await addSheet.getByLabel('End date (optional)').fill('2026-06-30');
  assert.equal(await preview.count(), 2);
  console.log('PASS upcoming dates respect month ends and the last payment date');
  await addSheet.getByLabel('End date (optional)').fill('2026-01-01');
  await addSheet.getByText('The end date cannot come before the first payment.').waitFor();
  await addSheet.getByLabel('End date (optional)').fill('');
  await addSheet.getByText('4 past payments will show as overdue.').waitFor();
  await addSheet.getByText('In shorter months the payment falls on the last day.').waitFor();
  await addSheet.getByRole('button', { name: 'Save', exact: true }).click();
  await addSheet.getByText('Enter a name.').waitFor();
  await page.waitForFunction(() => document.activeElement?.id === 'bill-name');
  await addSheet.getByRole('button', { name: 'Water', exact: true }).click();
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'bill-amount', 'a suggested name leads on to the amount');
  await page.keyboard.type('12x');
  await addSheet.getByText('Enter a valid amount using a dot or comma for decimals.').waitFor();
  await addSheet.getByLabel('Amount (EUR)').fill('12,50');
  assert.equal(await addSheet.locator('.bill-preview-head b').innerText(), `${eur(150)} a year`);
  assert.equal(await addSheet.locator('.bills-error').count(), 0);
  await page.addScriptTag({ content: readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8') });
  for (const [width, colorScheme] of [[1440, 'light'], [390, 'dark']]) {
    await page.setViewportSize({ width, height: 900 }); await page.emulateMedia({ colorScheme });
    await page.waitForFunction(theme => document.documentElement.dataset.theme === theme, colorScheme);
    assert.deepEqual(await page.evaluate(async () => (await window.axe.run('.bills-dialog', { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }))
      .violations.flatMap(v => v.nodes.map(n => `${v.id}: ${n.html.slice(0, 160)}`))), []);
  }
  await page.setViewportSize({ width: 1440, height: 900 }); await page.emulateMedia({ colorScheme: 'light' });
  await capture('add-sheet-filled');
  await addSheet.getByRole('group', { name: 'Type' }).getByRole('button', { name: 'Subscription' }).click();
  await dialog('Add a subscription').waitFor();
  console.log('PASS the form names each problem beside its field and says what the bill comes to');
  await page.keyboard.press('Escape');
  await page.locator('.bills-dialog').waitFor({ state: 'hidden' });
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
  assert.deepEqual(await month().locator('time.bills-overdue').evaluateAll(nodes => nodes.map(el => el.dateTime)), ['2026-05-08']);
  const rentPaid = () => month().getByRole('checkbox', { name: /^Paid: Rent,/ });
  await rentPaid().check();
  assert.equal(await metric('Still to pay this month').textContent(), eur(155));
  assert.equal(await metric('Paid this month').textContent(), eur(100.50));
  assert.equal(await month().locator('.bills-month-total').textContent(), eur(255.50) + ' in total · 1 of 3 paid');
  assert.equal(await month().locator('.bills-progress i').evaluate(el => Math.round(parseFloat(el.style.width))), 33);
  await month().getByLabel('Unpaid only').check();
  assert.equal(await rentPaid().count(), 0);
  assert.equal(await month().getByText('7 days overdue').count(), 1);
  const internet = month().getByRole('checkbox', { name: /^Paid: Internet,/ });
  // The unpaid filter removes the checkbox as soon as it is selected.
  await internet.click();
  assert.equal(await internet.count(), 0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  assert.equal(await internet.isChecked(), false);
  assert.equal(await rentPaid().count(), 0);
  assert.equal(await metric('Paid this month').textContent(), eur(100.50));
  await month().getByLabel('Unpaid only').uncheck();
  await button('Next 30 days').click();
  const upcoming = page.getByRole('region', { name: 'Next 30 days' });
  assert.equal(await upcoming.getByRole('checkbox', { name: /^Paid: Rent,/ }).isChecked(), true);
  assert.equal(await upcoming.getByText('Streaming subscription', { exact: true }).count(), 0);
  await saved(value => value.items.find(bill => bill.name === 'Rent')?.paid.includes('2026-05-18'));
  await button('Monthly').click();
  for (const [width, height] of [[1920, 1080], [1440, 900], [1366, 768], [1280, 650], [861, 600]]) {
    await page.setViewportSize({ width, height });
    const layout = await screen.evaluate(el => {
      const canvas = el.closest('.canvas').getBoundingClientRect();
      const [left, right] = [...el.querySelectorAll('.bills-columns > .panel')].map(panel => panel.getBoundingClientRect());
      return {
        width: right.right - left.left,
        offset: Math.abs((left.left - canvas.left) - (canvas.right - right.right)),
        difference: Math.max(Math.abs(left.width - right.width), Math.abs(left.top - right.top), Math.abs(left.bottom - right.bottom)),
        gutter: innerHeight - left.bottom,
        overflow: Math.max(document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight),
      };
    });
    assert.ok(layout.width <= 1200 && layout.offset <= 1 && layout.difference < 1 && Math.abs(layout.gutter - 32) <= 1 && layout.overflow <= 1, JSON.stringify({ width, height, layout }));
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await capture('this-month');
  console.log('PASS  add monthly and yearly bills, comma decimals, overdue date, upcoming list and updated totals');

  await button('Next month').click();
  await month().getByText('June 2026', { exact: true }).waitFor();
  assert.equal(await rentPaid().isChecked(), false);
  assert.equal(await month().getByText('Streaming subscription', { exact: true }).count(), 0);
  assert.equal(await metric('Paid this month').textContent(), eur(100.50));
  await button('This month').click();
  assert.equal(await rentPaid().isChecked(), true);
  await button('Next month').click();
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
  await edit.locator('.bill-extras summary').click();
  await edit.getByLabel('Note (optional)').fill('Home connection');
  await edit.getByRole('button', { name: 'Save', exact: true }).click();
  await saved(value => value.items.some(bill => bill.amount === 40.25 && bill.note === 'Home connection'));
  const search = screen.getByRole('searchbox', { name: 'Search names or notes' });
  await search.fill('HOME connection');
  assert.equal(await screen.locator('.bills-managed-row').count(), 1);
  await button('Subscriptions').click();
  await button('Clear filters').click();
  assert.equal(await search.inputValue(), '');
  await button('Subscriptions').click();
  assert.equal(await screen.locator('.bills-managed-row').count(), 1);
  assert.equal(await month().locator('.bills-row').count(), 3);
  await button('All').click();
  await button('Archive: Internet').click();
  await button('Archive').click();
  assert.equal(await screen.locator('.bills-managed-row').count(), 1);
  assert.equal(await month().getByText('Internet', { exact: true }).count(), 0);
  await button('Restore: Internet').click();
  await button('All').click();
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

  await screen.locator('.bills-currency').click();
  const picker = dialog('Currency');
  await picker.getByRole('searchbox').fill('Turkish lira');
  await picker.getByRole('button', { name: /^TRY/ }).click();
  await saved(value => value.currency === 'TRY');
  await api.put('settings', { ...enabled, lang: 'tr' });
  await page.reload();
  await screen.getByRole('heading', { name: 'Faturalar ve abonelikler', level: 1 }).waitFor();
  const tryFormat = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' }).format;
  assert.equal(await metric('Bu ay ödenen').textContent(), tryFormat(100.50));
  assert.equal(await screen.locator('.bills-currency').innerText(), 'TRY');
  await checkFit();
  console.log('PASS  chosen currency persists and Turkish labels and TRY formatting fit at 360px');

  const bills = (await api.get('bills')).value;
  const due = (id, name, anchor, extra = {}) => ({ id, name, anchor, amount: 15, cycle: 'yearly', kind: 'bill', paid: [], ...extra });
  await api.put('bills', { ...bills, items: [due('old', 'Old bill', '2024-10-01')] });
  await page.reload();
  await month().waitFor();
  for (let i = 0; i < 19; i++) await button('Önceki ay').click();
  await month().getByText('Ödeme geçmişi 18 ay saklanır.').waitFor();
  assert.equal(await month().locator('.bills-overdue, .bills-balance').count(), 0);
  assert.ok(await month().getByRole('checkbox').isDisabled());
  console.log('PASS expired payment history is not counted as unpaid');

  const once = (id, anchor, extra = {}) => due(id, id, anchor, { endsOn: anchor, ...extra });
  await api.put('bills', { ...bills, items: [
    once('expired', '2024-11-14'), once('boundary', '2024-11-15'),
    once('previous', '2026-04-30'), once('yesterday', '2026-05-14'), once('today', '2026-05-15'),
    once('paid', '2026-05-13', { paid: ['2026-05-13'] }), once('auto', '2026-05-12', { autopay: true }),
    once('archived', '2026-05-11', { archived: true }),
  ] });
  await page.reload();
  await button('Gecikenler (3)').click();
  const late = screen.locator('.bills-schedule');
  assert.deepEqual(await late.locator('.bills-name').allTextContents(), ['boundary', 'previous', 'yesterday']);
  assert.ok((await late.locator('.bills-month-total').textContent()).includes(tryFormat(45)));
  await checkFit();
  await late.getByRole('checkbox', { name: /previous/ }).focus();
  await page.keyboard.press('Space');
  assert.ok(await late.getByRole('checkbox', { name: /yesterday/ }).evaluate(el => el === document.activeElement));
  await button('Gecikenler (2)').waitFor();
  assert.ok((await late.locator('.bills-month-total').textContent()).includes(tryFormat(30)));
  await page.locator('.undo-note .btn').first().click();
  await button('Gecikenler (3)').waitFor();
  await saved(value => value.items.some(b => b.id === 'previous' && b.paid.length === 0));
  console.log('PASS overdue view includes prior months, respects the cutoff and supports undo');

  const many = Array.from({ length: 45 }, (_, i) => ({
    ...once('scheduled-' + i, '2026-05-20'), name: i === 0 ? 'A'.repeat(120) : 'Bill ' + i,
  }));
  await api.put('bills', { ...bills, items: many });
  await page.setViewportSize({ width: 861, height: 600 });
  await page.reload();
  await month().locator('.bills-row').last().waitFor();
  await checkFit();
  for (const selector of ['.bills-dates', '.bills-management']) {
    const list = screen.locator(selector);
    assert.ok(await list.evaluate(el => el.scrollHeight > el.clientHeight && el.scrollWidth <= el.clientWidth + 1));
    await list.locator('.bills-row').last().scrollIntoViewIfNeeded();
    assert.ok(await list.evaluate(el => el.scrollTop > 0));
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight), 0);
  await button('Ekle').click();
  const sheet = page.locator('.bills-dialog');
  await sheet.getByLabel('Ad', { exact: true }).fill('Aidat');
  await sheet.getByLabel('Tutar (TRY)').fill('300');
  await sheet.getByRole('button', { name: 'Kaydet ve yenisini ekle' }).click();
  await sheet.getByText('Aidat eklendi.').waitFor();
  assert.deepEqual([await sheet.getByLabel('Ad', { exact: true }).inputValue(), await page.evaluate(() => document.activeElement?.id)], ['', 'bill-name']);
  await capture('add-another');
  await page.setViewportSize({ width: 861, height: 600 });
  await sheet.getByLabel('Ad', { exact: true }).fill('Su'); await sheet.getByLabel('Tutar (TRY)').fill('90');
  await page.keyboard.press('Enter');
  await sheet.waitFor({ state: 'hidden' });
  await saved(value => ['Aidat', 'Su'].every(name => value.items.filter(bill => bill.name === name).length === 1));
  console.log('PASS several bills can be added in a row, and Enter saves and closes');
  console.log('PASS long bill names and 45 same-day payments stay inside the two desktop lists');

  await api.put('bills', { ...bills, currency: 'EUR', items: [...bills.items,
    due('overdue', 'Water bill', '2026-05-12'), due('today', 'Phone bill', '2026-05-15'),
    due('tomorrow', 'Power bill', '2026-05-16'), due('autopay', 'Cloud bill', '2026-05-14', { autopay: true }),
  ] });
  await api.put('settings', { ...enabled, lang: 'en' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(server.url);
  const ahead = page.locator('.b-ahead');
  const rentDay = ahead.locator('.b-calendar a[href="/day/2026-05-18"]');
  await rentDay.getByText('Rent', { exact: true }).waitFor();
  assert.ok((await rentDay.getAttribute('title')).includes(eur(100.50)));
  assert.ok(!(await rentDay.textContent()).includes(eur(100.50)));
  await capture('ahead-bills');

  const shutdownUrl = `${server.url}/shutdown/2026-05-15`;
  await page.goto(shutdownUrl);
  const open = page.locator('section[aria-labelledby="open-h"]');
  const reminders = open.getByRole('region', { name: 'Bills', exact: true });
  const water = reminders.getByText('Water bill', { exact: true });
  await water.waitFor();
  assert.ok(await reminders.locator('time.bills-overdue[datetime="2026-05-12"]').isVisible());
  assert.ok(await reminders.getByText('Phone bill', { exact: true }).isVisible());
  assert.ok(await reminders.getByText('Power bill', { exact: true }).isVisible());
  assert.equal(await reminders.getByText('Cloud bill', { exact: true }).count(), 0);
  assert.equal(await reminders.getByText('Rent', { exact: true }).count(), 0);
  assert.equal(await reminders.getByRole('link', { name: 'All bills' }).getAttribute('href'), '/bills');
  await capture('shutdown-bills');
  await page.setViewportSize({ width: 360, height: 800 });
  await checkFit();
  const markWaterPaid = reminders.getByRole('button', { name: /^Mark paid: Water bill/ });
  assert.ok((await markWaterPaid.boundingBox()).height >= 44);
  await markWaterPaid.click();
  await water.waitFor({ state: 'hidden' });
  await saved(value => value.items.find(bill => bill.id === 'overdue')?.paid.includes('2026-05-12'));
  await page.reload();
  await reminders.getByText('Power bill', { exact: true }).waitFor();
  assert.equal(await water.count(), 0);
  await reminders.getByRole('button', { name: /^Mark paid: Phone bill/ }).click();
  await reminders.getByRole('button', { name: /^Mark paid: Power bill/ }).click();
  await reminders.waitFor({ state: 'hidden' });
  const paid = await saved(value => ['today', 'tomorrow'].every(id => value.items.find(bill => bill.id === id)?.paid.length));

  await api.put('bills', { ...paid, items: paid.items.map(bill => bill.id === 'overdue' ? { ...bill, paid: [] } : bill) });
  await api.put('settings', { ...enabled, lang: 'en', features: { ...enabled.features, bills: false } });
  await page.goto(shutdownUrl);
  await open.waitFor();
  assert.equal(await reminders.count(), 0);
  await page.goto(server.url);
  await rentDay.waitFor();
  assert.ok(!(await rentDay.getAttribute('title')).includes('Rent'));
  console.log('PASS  Ahead shows a bill due in three days; Shutdown shows unpaid bills, persists payment, and hides bills when disabled');
} finally {
  try {
    await browser?.close();
  } finally {
    server.stop();
  }
}
