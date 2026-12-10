// Applying a day template shows what each block will do first; Cancel writes nothing, Confirm adds only the eligible blocks.
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';

const s = await startServer(), api = await demoAccount(client(s.url), { lang: 'en' }), b = await launch();
const c = await b.newContext({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce' });
await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
const p = await c.newPage();
const check = (ok, label) => { if (!ok) throw Error('FAIL ' + label); console.log('PASS ' + label); };
const target = new Date(); target.setHours(12, 0, 0, 0); target.setDate(target.getDate() + 12);
const key = 'day:' + iso(target);
const block = (id, start, end, label) => ({ id, start, end, label, note: '', kind: 'deep' });

try {
  const settings = (await api.get('settings')).value;
  await api.put('settings', {
    ...settings, wholeDay: false, startHour: 9, endHour: 18, schedule: [],
    templates: [...(settings.templates ?? []), { id: 'tpl-preview', name: 'Preview template', days: [], blocks: [
      { start: 600, end: 660, label: 'Valid block', note: '', kind: 'deep' },
      { start: 420, end: 480, label: 'Early block', note: '', kind: 'deep' },
      { start: 780, end: 840, label: 'Clashing block', note: '', kind: 'deep' },
    ] }],
  });
  const base = (await api.get(key)).value;
  await api.put(key, { ...base, columns: [{ from: null, closedAt: null, blocks: [block('existing', 810, 870, 'Existing meeting')] }] });
  const before = (await api.get(key)).value;

  const open = async () => {
    await p.getByRole('button', { name: 'Templates', exact: true }).click();
    await p.locator('dialog[open] .tpl-row').filter({ hasText: 'Preview template' }).getByRole('button').click();
    await p.locator('dialog[open] [data-testid=tpl-preview-list]').waitFor();
  };
  await p.goto(`${s.url}/day/${iso(target)}`); await p.getByText('Existing meeting').first().waitFor();
  await open();
  const outcome = async (label) => p.locator('dialog[open] [data-testid=tpl-preview-list] .tpl-row').filter({ hasText: label }).getAttribute('data-outcome');
  check(await outcome('Valid block') === 'add', 'the free block will be added');
  check(await outcome('Early block') === 'before-floor', 'the block before the day starts is skipped');
  check(await outcome('Clashing block') === 'overlap', 'the block over an existing one is skipped');
  await p.screenshot({ path: 'proje/reports/shots/goal-f2/preview.png' }).catch(() => {});

  await p.locator('dialog[open]').getByRole('button', { name: 'Cancel', exact: true }).click();
  await p.waitForTimeout(1200);
  check(JSON.stringify((await api.get(key)).value) === JSON.stringify(before), 'Cancel writes nothing');

  await open();
  await p.locator('dialog[open] button.btn.primary').click();
  await p.getByText('Valid block').first().waitFor();
  await p.waitForTimeout(1200);
  const after = (await api.get(key)).value.columns.at(-1).blocks.map((x) => x.label).sort();
  check(JSON.stringify(after) === JSON.stringify(['Existing meeting', 'Valid block']), 'Confirm adds exactly the eligible block');

  // a day-off exception for this template: the preview says so and offers nothing to confirm
  const s2 = (await api.get('settings')).value;
  await api.put('settings', { ...s2, exceptions: [...(s2.exceptions ?? []), { id: 'off-e2e', from: iso(target), to: iso(target), label: 'Off', applies: ['tpl-preview'] }] });
  await p.reload(); await p.getByText('Existing meeting').first().waitFor();
  await open();
  check(await p.locator('dialog[open] button.btn.primary').isDisabled(), 'a template switched off for the date cannot be confirmed');
  check(/switched off/.test(await p.locator('dialog[open] [data-testid=tpl-preview-summary]').innerText()), 'the preview says the template is off for this date');
} finally { await b.close(); s.stop(); }
