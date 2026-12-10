// Keyboard accessibility checks for D03 (CardDialog Escape), D04 (desktop task detail aside Tab/Escape),
// D06 (CalendarView & Focus Settings launcher roles), and D13 (SettingsSearch combobox ownership).
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';

const s = await startServer();
const api = await demoAccount(client(s.url), { lang: 'en' });
const b = await launch();
const c = await b.newContext({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' });
await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
const p = await c.newPage();
const check = (ok, label) => { if (!ok) throw Error('FAIL ' + label); console.log('PASS ' + label); };
const date = iso(new Date());

try {
  // Seed board with a card that has a description (for D03) and a task in inbox (for D04).
  const inbox = (await api.get('inbox')).value ?? {};
  await api.put('inbox', {
    ...inbox,
    lists: [{ id: 'ok-list', name: 'Work' }],
    items: [{ id: 'ok-task', text: 'Review keyboard flow', list: 'ok-list', done: false }],
  });
  await api.put('boards', {
    templates: [],
    projects: [{
      id: 'ok-project', name: 'Work', created: date,
      boards: [{
        id: 'ok-board', name: 'Sprint', created: date, labels: [],
        lists: [{
          id: 'ok-col', name: 'To do',
          cards: [{ id: 'ok-card', title: 'Draft notes', description: 'Initial card description', labels: [], checklist: [], created: date }],
        }],
      }],
    }],
  });

  // D03: CardDialog Escape with open description draft
  await p.goto(`${s.url}/project/ok-project/ok-board`);
  await p.locator('.kb-card[data-card="ok-card"]').click();
  await p.locator('.kb-card-sheet[open]').waitFor();

  const editBtn = p.locator('.kc-sec-h button', { hasText: 'Edit' });
  await editBtn.click();
  await p.locator('#kc-desc').waitFor();
  // Move focus from textarea to the Save button so Escape hits the dialog's onCancel handler
  await p.locator('.kc-desc-edit .btn.primary').focus();
  await p.keyboard.press('Escape');
  check(await p.locator('#kc-desc').count() === 0, 'D03 first Escape closes description draft');
  check(await p.locator('.kb-card-sheet[open]').count() === 1, 'D03 first Escape keeps card dialog open');
  const focusedAfterDescEsc = await p.evaluate(() => document.activeElement?.textContent?.trim());
  check(focusedAfterDescEsc === 'Edit', 'D03 Escape from description restores focus to Edit button');

  await p.keyboard.press('Escape');
  check(await p.locator('.kb-card-sheet[open]').count() === 0, 'D03 second Escape closes card dialog');

  // D04: Desktop task detail aside does not trap Tab; Escape closes and returns focus to opener
  await p.goto(`${s.url}/tasks`);
  const rowBtn = p.locator('.tk-row button', { hasText: 'Review keyboard flow' }).first();
  await rowBtn.waitFor();
  await rowBtn.click();
  await p.locator('aside.tk-detail').waitFor();

  await p.locator('aside.tk-detail .tk-d-foot button.danger').focus();
  await p.keyboard.press('Tab');
  const stillInsideAside = await p.evaluate(() => !!document.activeElement?.closest('aside.tk-detail'));
  check(!stillInsideAside, 'D04 Tab leaves desktop task detail aside');

  await p.locator('aside.tk-detail .overlay-close').focus();
  await p.keyboard.press('Escape');
  check(await p.locator('aside.tk-detail').count() === 0, 'D04 Escape closes desktop task detail aside');
  const focusedAfterAsideEsc = await p.evaluate(() => document.activeElement?.textContent ?? '');
  check(focusedAfterAsideEsc.includes('Review keyboard flow'), 'D04 Escape returns focus to task row opener');

  // D06: Launcher roles match their surfaces (CalendarView -> dialog, Focus Settings -> disclosure/region)
  await p.goto(`${s.url}/day/${date}`);
  const calBtn = p.locator('.calendar-view > button').first();
  await calBtn.waitFor();
  check(await calBtn.getAttribute('aria-haspopup') === 'dialog', 'D06 CalendarView launcher has aria-haspopup="dialog"');

  await p.goto(`${s.url}/focus`);
  const focusCfgBtn = p.locator('.focus-config-anchor > button').first();
  await focusCfgBtn.waitFor();
  check(await focusCfgBtn.getAttribute('aria-haspopup') === null, 'D06 Focus Settings launcher omits aria-haspopup');
  check(await focusCfgBtn.getAttribute('aria-controls') === 'focus-settings-view', 'D06 Focus Settings launcher has aria-controls');
  check(await focusCfgBtn.getAttribute('aria-expanded') === 'false', 'D06 Focus Settings launcher starts collapsed');
  await focusCfgBtn.click();
  check(await focusCfgBtn.getAttribute('aria-expanded') === 'true', 'D06 Focus Settings launcher expands');
  check(await p.locator('#focus-settings-view').getAttribute('role') === 'region', 'D06 Focus Settings surface is a region');

  // D13: SettingsSearch keeps combobox keyboard ownership
  await p.goto(`${s.url}/settings`);
  const searchInput = p.locator('.settings-search input[role="combobox"]');
  await searchInput.waitFor();
  await searchInput.focus();
  await searchInput.fill('a');
  await p.locator('#settings-search-results [role="option"]').first().waitFor();

  const optionTabIndex = await p.locator('#settings-search-results [role="option"]').first().getAttribute('tabindex');
  check(optionTabIndex === '-1', 'D13 options have tabindex="-1"');

  const firstActive = await searchInput.getAttribute('aria-activedescendant');
  await p.keyboard.press('ArrowDown');
  const secondActive = await searchInput.getAttribute('aria-activedescendant');
  check(!!firstActive && !!secondActive && firstActive !== secondActive, 'D13 ArrowDown moves aria-activedescendant');

  await p.keyboard.press('Tab');
  const focusedInSearch = await p.evaluate(() => !!document.activeElement?.closest('.settings-search'));
  check(!focusedInSearch, 'D13 Tab leaves settings search without focusing an option');
  check(await p.locator('#settings-search-results').count() === 0, 'D13 Tab collapses settings search dropdown');

  await searchInput.focus();
  await p.locator('#settings-search-results [role="option"]').first().waitFor();
  await p.keyboard.press('Escape');
  check(await p.locator('#settings-search-results').count() === 0, 'D13 Escape closes settings search dropdown');
  const stillOnInput = await p.evaluate(() => document.activeElement?.getAttribute('role') === 'combobox');
  check(stillOnInput, 'D13 Escape keeps focus on desktop settings search input');
} finally {
  await b.close();
  s.stop();
}
