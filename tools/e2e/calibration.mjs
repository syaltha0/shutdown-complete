import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';

const server = await startServer();
let browser;
try {
  const api = await demoAccount(client(server.url), { lang: 'en', history: 0 });
  browser = await launch();
  const done = new Date();
  done.setDate(done.getDate() - 1);
  const day = new Date(done);
  day.setDate(day.getDate() - 74);
  const completed = (tag, i) => ({ id: `${tag}-${i}`, text: `Completed ${tag} ${i}`, tags: [tag], done: true, doneAt: iso(done), estimate: 10, spent: 14 });
  const otherTags = ['Code', 'Design', 'Maths', 'Reading', 'Review'];
  const inbox = (await api.get('inbox')).value;
  await api.put('inbox', { ...inbox, items: [
    { id: 'draft', text: 'Draft essay', tags: ['Essay'], done: false },
    ...Array.from({ length: 5 }, (_, i) => completed('Essay', i)),
    ...otherTags.flatMap((tag) => Array.from({ length: 5 }, (_, i) => completed(tag, i))),
  ] });
  await api.put(`day:${iso(day)}`, { tasks: [{ ...completed('Essay', 5), doneAt: undefined }] });

  for (const [lang, hint, tableName, ratio] of [
    ['en', 'Tasks tagged Essay took 1.4× their estimate (6 tasks)', 'Task estimates over the last 90 days', '1.4×'],
    ['tr', 'Essay etiketli görevler tahminin 1,4 katı sürdü (6 görev)', 'Son 90 gündeki görev tahminleri', '1,4×'],
  ]) {
    const settings = (await api.get('settings')).value;
    await api.put('settings', { ...settings, lang });
    const context = await browser.newContext({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce' });
    try {
      await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
      const page = await context.newPage();
      await page.goto(`${server.url}/tasks`);
      await page.locator('.tk-row').filter({ hasText: 'Draft essay' }).locator('.tk-open').click();
      await page.locator('.tk-advanced summary').click();
      await page.getByText(hint, { exact: true }).waitFor({ state: 'visible' });
      console.log(`PASS ${lang} estimate hint`);

      await page.goto(`${server.url}/metrics`);
      const table = page.getByRole('table', { name: tableName });
      await table.getByRole('rowheader', { name: 'Essay' }).waitFor({ state: 'visible' });
      const rows = table.locator('tbody tr');
      assert.equal(await rows.count(), 5);
      assert.deepEqual(await rows.first().locator('th, td').allTextContents(), ['Essay', ratio, '6']);
      console.log(`PASS ${lang} metrics table shows the five most sampled tags`);
    } finally {
      await context.close();
    }
  }
} finally {
  try { await browser?.close(); } finally { server.stop(); }
}
