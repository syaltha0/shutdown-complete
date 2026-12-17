// Saved task filters: save -> reload -> open -> rename -> delete, round-tripping in inbox.filters.
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const s = await startServer(), api = await demoAccount(client(s.url), { lang: 'en' }), b = await launch();
const c = await b.newContext({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce' });
await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
const p = await c.newPage();
const check = (ok, label) => { if (!ok) throw Error('FAIL ' + label); console.log('PASS ' + label); };
const settle = () => p.waitForTimeout(1200);
const rowTexts = async () => (await p.locator('.tk-row').allInnerTexts()).map((x) => x.trim());

try {
  const inbox = (await api.get('inbox')).value;
  await api.put('inbox', {
    ...inbox,
    lists: [{ id: 'l-work', name: 'Work' }, { id: 'l-home', name: 'Home' }],
    items: [
      { id: 't1', text: 'Ship filter UI', list: 'l-work', tags: ['urgent'], priority: 1, done: false, created: '2026-01-01T00:00:00Z' },
      { id: 't2', text: 'Write docs', list: 'l-work', tags: ['docs'], priority: 5, done: false, created: '2026-01-02T00:00:00Z' },
      { id: 't3', text: 'Buy groceries', list: 'l-home', tags: ['urgent'], priority: 1, done: false, created: '2026-01-03T00:00:00Z' },
    ],
  });

  await p.goto(`${s.url}/tasks`);
  await p.getByText('Ship filter UI').first().waitFor();

  // Save a new filter from the empty-state sidebar action
  await p.locator('.tk-filter-empty button').click();
  const form = p.locator('.tk-filter-form');
  await form.waitFor();
  await form.locator('input[required]').fill('Urgent Work');
  await form.getByLabel('List').selectOption('l-work');
  await form.getByLabel('Tags').selectOption('urgent');
  await form.getByLabel('Priority').selectOption('1');
  await form.getByRole('button', { name: 'Save filter' }).click();
  await settle();

  // Verify saved in inbox doc via api.get
  const afterSave = (await api.get('inbox')).value;
  const saved = afterSave.filters?.find((f) => f.name === 'Urgent Work');
  check(!!saved && saved.list === 'l-work' && saved.tag === 'urgent' && saved.priority === '1', 'saved filter persisted in inbox.filters');

  // Reload and open the saved filter from the sidebar
  await p.goto(`${s.url}/tasks`);
  const sidebarBtn = p.locator('.tk-side .tk-views button', { hasText: 'Urgent Work' });
  await sidebarBtn.waitFor();
  await sidebarBtn.click();
  await p.locator('#tk-h', { hasText: 'Urgent Work' }).waitFor();
  const texts = await rowTexts();
  check(texts.length === 1 && texts[0].includes('Ship filter UI'), 'opening saved filter after reload shows only matching task');

  // Rename the saved filter
  await p.locator('.tk-done-bar').getByRole('button', { name: 'Edit filter' }).click();
  await form.waitFor();
  await form.locator('input[required]').fill('Critical Work');
  await form.getByRole('button', { name: 'Save filter' }).click();
  await settle();
  await p.locator('#tk-h', { hasText: 'Critical Work' }).waitFor();
  const afterRename = (await api.get('inbox')).value;
  check(afterRename.filters?.some((f) => f.id === saved.id && f.name === 'Critical Work'), 'renamed filter persisted in inbox.filters');

  // Delete the saved filter
  await p.locator('.tk-done-bar').getByRole('button', { name: 'Delete' }).click();
  await settle();
  const afterDelete = (await api.get('inbox')).value;
  check(!(afterDelete.filters ?? []).some((f) => f.id === saved.id), 'deleted filter removed from inbox.filters');
  check(await p.locator('.tk-side .tk-views button', { hasText: 'Critical Work' }).count() === 0, 'deleted filter removed from sidebar');
} finally {
  await b.close();
  s.stop();
}
