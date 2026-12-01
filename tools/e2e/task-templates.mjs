import assert from 'node:assert/strict';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const scenarios = [
  { lang: 'en', width: 1440, select: 'Select', save: 'Save as template', name: 'Template name', browse: 'Task templates', add: 'Add to Work', remove: 'Delete template' },
  { lang: 'tr', width: 390, select: 'Seç', save: 'Şablon olarak kaydet', name: 'Şablon adı', browse: 'Görev şablonları', add: 'Work listesine ekle', remove: 'Şablonu sil' },
];
const source = {
  id: 'source', text: 'Prepare release', done: false, due: '2026-10-30', start: '2026-10-29',
  dueTime: '09:00', remind: 15, percent: 50, repeat: { every: 1, unit: 'week' }, doneCount: 2,
  estimate: 30, tags: ['release'], notes: 'Check the changelog', priority: 1, spent: 10, href: 'old.ics',
  card: { board: 'board', card: 'card' },
  steps: [{ id: 'old-step', text: 'Review notes', done: true, doneAt: '2026-10-29' }],
};
const second = { id: 'second', text: 'Publish release', done: false };

async function until(read, predicate, label) {
  for (let i = 0; i < 60; i++) {
    const value = await read();
    if (predicate(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail(`Timed out waiting for ${label}`);
}

const srv = await startServer();
let browser;
try {
  browser = await launch();
  for (const w of scenarios) {
    const api = await demoAccount(client(srv.url), { lang: w.lang });
    await api.put('inbox', { items: [source, second], lists: [{ id: 'work', name: 'Work' }] });
    const inbox = async () => (await api.get('inbox')).value;
    const ctx = await browser.newContext({ viewport: { width: w.width, height: 850 } });
    await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: srv.url }]);
    try {
      const page = await ctx.newPage();
      const dialog = page.locator('dialog.tk-template-dialog');
      const button = (name) => page.getByRole('button', { name, exact: true });
      await page.goto(srv.url + '/tasks/inbox');
      await button(w.select).click();
      await page.locator('[data-id="source"] .tk-open').click();
      await page.locator('[data-id="second"] .tk-open').click();
      await button(w.save).click();
      await dialog.getByLabel(w.name).fill(' Release checklist ');
      await dialog.getByRole('button', { name: w.save }).click();
      const saved = await until(inbox, (doc) => doc.templates?.length === 1, 'saved template');
      assert.equal(saved.templates[0].name, 'Release checklist');
      assert.deepEqual(saved.templates[0].items, [
        { text: source.text, estimate: source.estimate, tags: source.tags, notes: source.notes, priority: source.priority, steps: [{ text: 'Review notes' }] },
        { text: second.text },
      ]);
      assert.deepEqual(saved.items, [source, second]);

      await page.goto(srv.url + '/tasks/work');
      for (let copies = 1; copies <= 2; copies++) {
        await button(w.browse).click();
        assert.equal(await dialog.getByRole('option', { name: 'Release checklist' }).count(), 1);
        await dialog.getByText('Review notes', { exact: true }).waitFor();
        await dialog.getByText('#release', { exact: true }).waitFor();
        await dialog.getByRole('button', { name: w.add }).click();
        const applied = await until(inbox, (doc) => doc.items.length === 2 + 2 * copies, 'applied template');
        const tasks = applied.items.filter((item) => item.list === 'work');
        assert.equal(tasks.length, copies * 2);
        assert.equal(new Set(applied.items.map((item) => item.id)).size, applied.items.length);
        const releases = tasks.filter((item) => item.text === source.text);
        assert.equal(new Set(releases.map((item) => item.steps[0].id)).size, copies);
        for (const task of releases) {
          const { id, created, steps: [{ id: stepId, ...step }], ...rest } = task;
          assert.notEqual(id, source.id);
          assert.notEqual(stepId, source.steps[0].id);
          assert.ok(Number.isFinite(Date.parse(created)));
          assert.deepEqual(step, { text: 'Review notes', done: false });
          assert.deepEqual(rest, { text: source.text, estimate: source.estimate, tags: source.tags, notes: source.notes, priority: source.priority, done: false, list: 'work' });
        }
      }
      await button(w.browse).click();
      await dialog.getByRole('button', { name: w.remove }).click();
      await until(inbox, (doc) => doc.templates?.length === 0, 'deleted template');
      await page.reload();
      await button(w.browse).click();
      assert.equal(await dialog.locator('select').count(), 0);
      assert.equal((await inbox()).items.length, 6);
      console.log(`Task templates passed in ${w.lang} at ${w.width}px`);
    } finally { await ctx.close(); }
  }
} finally {
  await browser?.close();
  await srv.stop();
}
