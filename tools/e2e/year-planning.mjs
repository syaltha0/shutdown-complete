// Long-horizon planning on Year and Quarter: year intention + quarter links, quarter-end check-in, carry-forward,
// season marker, the third review prompt, dialog focus and the desktop fit. Run `npm run build` first.
// YEAR_SHOTS=<dir> also writes screenshots of both screens and each dialog.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { launch } from '../lib/browser.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const shots = process.env.YEAR_SHOTS;
const desktop = [[1920, 1080], [1920, 945], [1536, 730], [1440, 900], [1366, 768], [1366, 657], [1280, 650]];
const shotCases = new Set(['1920x945-dark', '1536x730-light']);
if (shots) await mkdir(shots, { recursive: true });
const now = new Date(new Date().getFullYear(), 11, 3, 12);
const Y = iso(now).slice(0, 4), N = String(Number(Y) + 1);
const WORDS = {
  en: { locale: 'en-GB', intention: 'Year intention', add: 'Add a year intention', less: 'What will I do less of?',
    prompts: ['What would make this year meaningful?', 'What would show progress?'], linked: n => n === 1 ? '1 quarter goal linked' : `${n} quarter goals linked`,
    review: d => `Next review ${d}`, carry: 'Carry forward unfinished goals', from: q => `from ${q}`, checkin: 'Check in', nothing: 'Nothing will be added',
    done: d => `Checked in ${d}`, heavy: 'Heavy', rest: 'Rest', skip: 'Skip for now', confirm: 'Confirm check-in', save: 'Save' },
  tr: { locale: 'tr-TR', intention: 'Yıl niyeti', add: 'Yıl niyeti ekle', less: 'Neyi daha az yapacağım?',
    prompts: ['Bu yılı senin için ne anlamlı kılar?', 'İlerlemeyi ne gösterirdi?'], linked: n => `${n} çeyrek hedefi bağlı`,
    review: d => `Sonraki gözden geçirme: ${d}`, carry: 'Bitmemiş hedefleri devret', from: q => `Kaynak: ${q}`, checkin: 'Değerlendir',
    nothing: 'Hiçbir şey eklenmeyecek', done: d => `${d} tarihinde değerlendirildi`, heavy: 'Yoğun', rest: 'Dinlenme', skip: 'Şimdilik geç',
    confirm: 'Değerlendirmeyi onayla', save: 'Kaydet' },
};
const server = await startServer();
let browser;
const until = async (read, message, ms = 8000) => {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > end) assert.fail(`timed out: ${message}`);
    await new Promise(ok => setTimeout(ok, 150));
  }
};
const doc = async (api, key) => (await api.get(key)).value;
const goal = (id, text, done = false) => ({ id, text, done });

async function page(api, lang, theme, width = 1536, height = 730) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  await context.addInitScript(({ lang, theme }) => { localStorage.setItem('sc-lang', lang); localStorage.setItem('sc-theme', theme); }, { lang, theme });
  const tab = await context.newPage();
  await tab.clock.setFixedTime(now);
  return { context, tab };
}
async function go(tab, path, ready) {
  await tab.goto(`${server.url}${path}`);
  await tab.locator(ready).first().waitFor();
  await tab.waitForLoadState('networkidle');
  await tab.evaluate(() => document.fonts.ready);
}
const flush = tab => tab.waitForTimeout(900);
const inDialog = tab => tab.evaluate(() => !!document.activeElement?.closest('dialog[open]'));
/** Focus lands inside the dialog, Tab/Shift+Tab stay inside, Escape closes it and focus returns to the trigger. */
async function dialogBehaviour(tab, trigger, label) {
  await until(() => inDialog(tab), `${label}: focus inside dialog`);
  const box = await tab.locator('dialog[open]').evaluate(el => { const r = el.getBoundingClientRect(); return [r.top, r.left, r.right, r.bottom, innerWidth, innerHeight]; });
  assert.ok(box[0] >= 0 && box[1] >= 0 && box[2] <= box[4] && box[3] <= box[5], `${label}: dialog inside viewport ${box}`);
  for (let i = 0; i < 14; i++) { await tab.keyboard.press('Tab'); assert.ok(await inDialog(tab), `${label}: Tab stays inside`); }
  for (let i = 0; i < 3; i++) { await tab.keyboard.press('Shift+Tab'); assert.ok(await inDialog(tab), `${label}: Shift+Tab stays inside`); }
  await tab.keyboard.press('Escape');
  await tab.locator('dialog[open]').waitFor({ state: 'detached' });
  assert.equal(await trigger.evaluate(el => el === document.activeElement), true, `${label}: focus returns to the trigger`);
}
const shortDate = (lang, key) => new Intl.DateTimeFormat(WORDS[lang].locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(key + 'T12:00:00Z'));
const snap = async (tab, name, viewport, lang) => { if (shots && lang === 'en' && shotCases.has(viewport)) await tab.screenshot({ path: join(shots, `${name}-${viewport}.png`) }); };

try {
  browser = await launch();
  for (const lang of ['en', 'tr']) {
    const W = WORDS[lang];
    const api = await demoAccount(client(server.url), { today: now, lang });
    const reset = async () => {
      await api.put(`year:${Y}`, { good: '', change: '', less: '' });
      for (const q of [1, 2, 3]) await api.put(`quarter:${Y}-Q${q}`, { goals: [], notes: '' });
      await api.put(`quarter:${Y}-Q4`, { goals: [goal('d1', 'Draft the plan'), goal('d2', 'Read the papers')], notes: '' });
      for (const q of [1, 2, 3, 4]) await api.put(`quarter:${N}-Q${q}`, { goals: [], notes: '' });
      for (const q of [1, 2, 3, 4]) await api.put(`quarter:${Number(Y) - 1}-Q${q}`, { goals: [], notes: '' });
    };
    await reset();

    // ---- year intention: save, reload, discard on Escape, helper prompts ----
    {
      const { context, tab } = await page(api, lang, 'light');
      await go(tab, `/year/${Y}`, '.year-intention');
      assert.equal((await tab.locator('.year-intention').textContent()).trim(), W.add);
      const trigger = tab.locator('.year-intention');
      await trigger.click();
      const dialog = tab.locator('dialog[open]');
      for (const prompt of W.prompts) assert.ok((await dialog.textContent()).includes(prompt), `${lang}: prompt ${prompt}`);
      assert.equal(await dialog.locator('textarea').evaluate(el => el === document.activeElement), true, 'textarea focused');
      await dialog.locator('textarea').fill('Draft and defend the thesis');
      await dialogBehaviour(tab, trigger, `${lang} intention`);
      await flush(tab);
      assert.equal((await doc(api, `year:${Y}`)).intention, undefined, 'Escape discards');
      await trigger.click();
      await tab.locator('dialog[open] textarea').fill('Draft and defend the thesis');
      await tab.locator('dialog[open] button[type=submit]').click();
      await tab.locator('dialog[open]').waitFor({ state: 'detached' });
      await until(async () => (await doc(api, `year:${Y}`)).intention === 'Draft and defend the thesis', 'intention saved');
      await go(tab, `/year/${Y}`, '.year-intention');
      assert.ok((await tab.locator('.year-intention').textContent()).includes('Draft and defend the thesis'), 'intention after reload');
      assert.equal(await tab.locator('.year-linked').textContent(), W.linked(0));
      await context.close();
    }

    // ---- link a quarter goal to the intention; the Year counts it; never auto-linked ----
    {
      const { context, tab } = await page(api, lang, 'light');
      await go(tab, `/quarter/${Y}-Q4`, '.checklist .check-row');
      assert.equal(await doc(api, `quarter:${Y}-Q4`).then(d => d.goals.some(g => g.up)), false, 'not auto-linked');
      const row = tab.locator('.checklist .check-row').first();
      await row.hover();
      await row.locator('.row-tool').first().click();
      await tab.locator('.link-opt').first().click();
      await row.locator('.link-chip.up').waitFor();
      await until(async () => (await doc(api, `quarter:${Y}-Q4`)).goals[0].up?.key === `year:${Y}`, 'link saved');
      const saved = await doc(api, `quarter:${Y}-Q4`);
      assert.deepEqual(saved.goals[0].up, { key: `year:${Y}`, id: 'intention' });
      assert.equal(saved.goals[1].up, undefined, 'second goal stays unlinked');
      await go(tab, `/year/${Y}`, '.year-linked');
      assert.equal(await tab.locator('.year-linked').textContent(), W.linked(1));
      await context.close();
    }

    // ---- steering check-in ----
    {
      await api.put(`quarter:${Y}-Q3`, { goals: [goal('a', 'Ship the draft'), goal('b', 'Read three papers'), goal('c', 'Old idea')], notes: '' });
      const before = await doc(api, `quarter:${Y}-Q4`);
      const { context, tab } = await page(api, lang, 'light');
      await go(tab, `/year/${Y}`, '.year-quarter');
      assert.equal(await tab.locator('.year-checkin-open').count(), 1, 'offered for the ended quarter with goals only');
      assert.equal(await tab.locator('.year-quarter').nth(2).locator('.year-checkin-open').count(), 1);
      assert.equal((await tab.locator('.year-review-date').textContent()).trim(), W.review(shortDate(lang, `${Y}-12-31`)), 'quarter end by default');
      const trigger = tab.locator('.year-checkin-open');
      // skip leaves everything as it was
      await trigger.click();
      const dialog = tab.locator('dialog[open]');
      assert.ok((await dialog.textContent()).includes(W.nothing));
      await dialog.locator('input[type=radio][value=keep]').first().check();
      await dialog.getByRole('button', { name: W.skip }).click();
      await dialog.waitFor({ state: 'detached' });
      await flush(tab);
      assert.equal((await doc(api, `quarter:${Y}-Q3`)).checkin, undefined, 'skip stores nothing');
      assert.deepEqual((await doc(api, `quarter:${Y}-Q4`)).goals, before.goals, 'skip adds nothing');
      await trigger.click();
      await dialogBehaviour(tab, trigger, `${lang} check-in`);
      // confirm: keep + step, change + step, drop
      await trigger.click();
      const fields = tab.locator('dialog[open] fieldset');
      assert.equal(await fields.count(), 3);
      await snap(tab, 'year-checkin-open', '1536x730-light', lang);
      await fields.nth(0).locator('input[value=keep]').check();
      await fields.nth(0).locator('input.input').fill('Outline chapter two');
      await fields.nth(1).locator('input[value=change]').check();
      await fields.nth(1).locator('input.input').fill('Read one paper a week');
      await fields.nth(2).locator('input[value=drop]').check();
      assert.equal(await fields.nth(2).locator('input.input').count(), 0, 'no step for a dropped goal');
      assert.deepEqual((await doc(api, `quarter:${Y}-Q4`)).goals, before.goals, 'nothing is added before confirming');
      await tab.locator('dialog[open]').getByRole('button', { name: W.confirm }).click();
      await tab.locator('dialog[open]').waitFor({ state: 'detached' });
      await until(async () => (await doc(api, `quarter:${Y}-Q3`)).checkin, 'check-in stored');
      const q3 = await doc(api, `quarter:${Y}-Q3`);
      assert.deepEqual(q3.checkin.choices, { a: 'keep', b: 'change', c: 'drop' });
      assert.equal(q3.checkin.added, 2);
      assert.equal(q3.goals.length, 3, 'source goals untouched');
      const q4 = await until(async () => { const d = await doc(api, `quarter:${Y}-Q4`); return d.goals.length === before.goals.length + 2 && d; }, 'next quarter goals');
      const added = q4.goals.slice(-2);
      assert.equal(added[0].text, 'Ship the draft');
      assert.equal(added[0].steps[0].text, 'Outline chapter two');
      assert.equal(added[1].text, 'Read one paper a week');
      assert.equal(added.every(g => !g.done), true);
      await tab.locator('.year-checkin-open').waitFor({ state: 'detached' });
      // next review date: editable on the quarter, shown on the year
      await go(tab, `/quarter/${Y}-Q4`, '.quarter-settings-open');
      await tab.locator('.quarter-settings-open').click();
      assert.equal(await tab.locator('.quarter-review input').inputValue(), `${Y}-12-31`);
      await tab.locator('.quarter-review input').fill(`${Y}-12-20`);
      await until(async () => (await doc(api, `quarter:${Y}-Q4`)).nextReview === `${Y}-12-20`, 'review date saved');
      await go(tab, `/year/${Y}`, '.year-review-date');
      assert.equal((await tab.locator('.year-review-date').textContent()).trim(), W.review(shortDate(lang, `${Y}-12-20`)));
      // the quarter screen offers the check-in too, and shows it once done
      await api.put(`quarter:${Y}-Q3`, { ...q3, checkin: undefined });
      await go(tab, `/quarter/${Y}-Q3`, '.quarter-plan');
      await tab.locator('.quarter-plan .year-link').click();
      await tab.locator('dialog[open] input[value=keep]').first().check();
      await tab.locator('dialog[open]').getByRole('button', { name: W.confirm }).click();
      await tab.locator('dialog[open]').waitFor({ state: 'detached' });
      await until(async () => (await doc(api, `quarter:${Y}-Q3`)).checkin, 'quarter-screen check-in stored');
      assert.equal(await tab.locator('.quarter-plan span.meta').count(), 1, 'shows that it was checked in');
      assert.equal(await tab.locator('.quarter-plan .year-link').count(), 0, 'no second check-in');
      await context.close();
    }

    // ---- carry forward ----
    {
      await reset();
      await api.put(`quarter:${Y}-Q1`, { goals: [goal('f1', 'Finished item', true), { ...goal('o1', 'Open item B'), ifThen: 'If it is Monday', steps: [goal('s1', 'First step')], checkpoints: [{ id: 'cp', text: 'Half', date: `${Y}-02-15`, done: false }] }], notes: '' });
      // of the third quarter, two were settled when it was checked in
      await api.put(`quarter:${Y}-Q3`, { goals: [goal('o2', 'Open item C'), goal('k1', 'Kept item'), goal('k2', 'Dropped item')], notes: '', checkin: { at: `${Y}-09-30`, choices: { k1: 'keep', k2: 'drop' }, added: 1 } });
      const unfinished = ['Open item B', 'Open item C', 'Draft the plan', 'Read the papers'];
      const { context, tab } = await page(api, lang, 'light');
      await go(tab, `/year/${N}`, '.year-quarter');
      const entry = tab.locator('.year-link', { hasText: W.carry });
      assert.equal(await entry.count(), 1);
      await entry.click();
      const dialog = tab.locator('dialog[open]');
      assert.deepEqual((await dialog.locator('.year-carry-list input:not(.check)').evaluateAll(list => list.map(el => el.value))).sort(), [...unfinished].sort(),
        'only unfinished goals of the previous year');
      assert.ok((await dialog.locator('.year-carry-list li small').allTextContents()).some(text => text.includes(`${Y} Q1`) || text.includes(`${Y} Ç1`)), 'origin quarter shown');
      await snap(tab, 'year-carry-open', '1536x730-light', lang);
      await dialogBehaviour(tab, entry, `${lang} carry`);
      for (const q of [1, 2, 3, 4]) assert.equal((await doc(api, `quarter:${N}-Q${q}`)).goals.length, 0, 'nothing copied before confirming');
      await entry.click();
      const item = tab.locator('dialog[open] .year-carry-list li').filter({ has: tab.locator('input[value="Open item B"]') });
      await item.locator('input.check').check();
      await item.locator('input.input').fill('Open item B again');
      await tab.locator('dialog[open] select').selectOption(`${N}-Q2`);
      await tab.locator('dialog[open] .btn.primary').click();
      await tab.locator('dialog[open]').waitFor({ state: 'detached' });
      const copied = await until(async () => { const d = await doc(api, `quarter:${N}-Q2`); return d.goals.length === 1 && d; }, 'goal copied');
      assert.equal(copied.goals[0].text, 'Open item B again');
      assert.equal(copied.goals[0].done, false);
      assert.deepEqual([copied.goals[0].ifThen, copied.goals[0].steps.map(x => x.text), copied.goals[0].checkpoints], ['If it is Monday', ['First step'], undefined], 'with its plan and steps');
      for (const q of [1, 3, 4]) assert.equal((await doc(api, `quarter:${N}-Q${q}`)).goals.length, 0, 'only the chosen quarter changed');
      assert.equal((await doc(api, `quarter:${Y}-Q1`)).carried.o1, `${N}-Q2`);
      assert.equal((await doc(api, `quarter:${Y}-Q1`)).goals.length, 2, 'origin goals stay');
      // Q1 of the new year offers it too; later quarters do not
      await go(tab, `/quarter/${N}-Q1`, '.quarter-plan');
      assert.equal(await tab.locator('.quarter-plan .year-link', { hasText: W.carry }).count(), 1);
      await go(tab, `/quarter/${N}-Q2`, '.quarter-plan');
      assert.equal(await tab.locator('.quarter-plan .year-link', { hasText: W.carry }).count(), 0);
      // carry the rest, then the entry is gone
      await go(tab, `/year/${N}`, '.year-quarter');
      await tab.locator('.year-link', { hasText: W.carry }).click();
      const rest = tab.locator('dialog[open] .year-carry-list li');
      assert.equal(await rest.count(), 3, 'carried goals are not offered again');
      for (const box of await rest.locator('input.check').all()) await box.check();
      await tab.locator('dialog[open] .btn.primary').click();
      await tab.locator('dialog[open]').waitFor({ state: 'detached' });
      await until(async () => (await doc(api, `quarter:${N}-Q1`)).goals.length === 3, 'rest carried into the default quarter');
      await tab.locator('.year-link', { hasText: W.carry }).waitFor({ state: 'detached' });
      await go(tab, `/year/${Y}`, '.year-quarter');
      assert.equal(await tab.locator('.year-link', { hasText: W.carry }).count(), 0, 'nothing to carry into a year with no unfinished predecessor');
      await context.close();
    }

    // ---- season marker, third review prompt, checkable goals ----
    {
      await reset();
      await api.put(`quarter:${Y}-Q1`, { goals: [goal('s1', 'First goal'), goal('s2', 'Second goal', true)], notes: '' });
      const { context, tab } = await page(api, lang, 'light');
      await go(tab, `/year/${Y}`, '.season-select');
      const select = tab.locator('.year-quarter').nth(1).locator('.season-select');
      assert.equal(await select.inputValue(), '', 'unset by default');
      await select.selectOption('heavy');
      await until(async () => (await doc(api, `quarter:${Y}-Q2`)).season === 'heavy', 'season saved');
      await go(tab, `/year/${Y}`, '.season-select');
      assert.equal(await tab.locator('.year-quarter').nth(1).locator('.season-select').inputValue(), 'heavy');
      assert.equal((await tab.locator('.year-quarter').nth(1).locator('.season-select option:checked').textContent()), W.heavy);
      const neutral = await tab.locator('.season-select').evaluateAll(list => list.every(el => {
        const style = getComputedStyle(el);
        const channels = style.color.match(/\d+/g).slice(0, 3).map(Number);
        return Math.max(...channels) - Math.min(...channels) <= 2 && style.backgroundImage === 'none' && style.boxShadow === 'none';
      }));
      assert.equal(neutral, true, 'season labels are achromatic');
      await tab.locator('.year-quarter').nth(1).locator('.season-select').selectOption('');
      await until(async () => !(await doc(api, `quarter:${Y}-Q2`)).season, 'season cleared');
      // from the quarter screen
      await go(tab, `/quarter/${Y}-Q2`, '.quarter-settings-open');
      await tab.locator('.quarter-settings-open').click();
      await tab.locator('.quarter-plan .season-select').selectOption('rest');
      await until(async () => (await doc(api, `quarter:${Y}-Q2`)).season === 'rest', 'season set on quarter');
      await go(tab, `/year/${Y}`, '.season-select');
      assert.equal(await tab.locator('.year-quarter').nth(1).locator('.season-select').inputValue(), 'rest');
      // checkable goals on Year
      const first = tab.locator('.year-quarter').first().locator('input.year-goal-mark').first();
      assert.equal(await first.isChecked(), false);
      await first.check();
      await until(async () => (await doc(api, `quarter:${Y}-Q1`)).goals[0].done === true, 'goal ticked on year');
      await go(tab, `/year/${Y}`, '.season-select');
      assert.equal(await tab.locator('.year-quarter').first().locator('input.year-goal-mark').first().isChecked(), true);
      await tab.locator('.year-quarter').first().locator('input.year-goal-mark').first().uncheck();
      await until(async () => (await doc(api, `quarter:${Y}-Q1`)).goals[0].done === false, 'goal unticked on year');
      // third review prompt
      assert.equal(await tab.locator('label[for=year-less]').textContent(), W.less);
      await tab.locator('#year-less').fill('Meetings and side projects');
      await until(async () => (await doc(api, `year:${Y}`)).less === 'Meetings and side projects', 'third prompt saved');
      await go(tab, `/year/${Y}`, '#year-less');
      assert.equal(await tab.locator('#year-less').inputValue(), 'Meetings and side projects');
      await context.close();
    }

    // ---- fit: every desktop size, with everything visible; phone without horizontal overflow ----
    {
      await reset();
      await api.put(`year:${Y}`, { good: '', change: '', less: '', intention: 'Draft and defend the thesis' });
      await api.put(`quarter:${Y}-Q1`, { goals: [goal('x1', 'Finish the survey', true), goal('x2', 'Open goal')], notes: '', season: 'light' });
      await api.put(`quarter:${Y}-Q4`, { goals: [{ ...goal('d1', 'Draft the plan'), up: { key: `year:${Y}`, id: 'intention' } }, goal('d2', 'Read the papers')], notes: '', season: 'heavy' });
      await api.put(`quarter:${Number(Y) - 1}-Q4`, { goals: [goal('p1', 'Last year unfinished')], notes: '' });
      for (const theme of ['light', 'dark']) {
        for (const [width, height] of [...desktop, [390, 844]]) {
          const viewport = `${width}x${height}-${theme}`;
          const { context, tab } = await page(api, lang, theme, width, height);
          const label = `${viewport} ${lang}`;
          for (const [path, ready] of [[`/year/${Y}`, '.year-quarter'], [`/year/${N}`, '.year-quarter'], [`/quarter/${Y}-Q4`, '.quarter-plan'], [`/quarter/${N}-Q1`, '.quarter-plan']]) {
            await go(tab, path, ready);
            const fit = await tab.evaluate(() => {
              const root = document.documentElement, screen = document.querySelector('.year-view, .quarter-layout');
              return { width: root.scrollWidth, innerWidth, scroll: root.scrollHeight, innerHeight, bottom: screen.getBoundingClientRect().bottom };
            });
            assert.equal(fit.width, fit.innerWidth, `${label} ${path}: horizontal overflow`);
            // a quarter scrolls as a page: its lists are as long as what they hold (plan-chain.mjs)
            if (width > 860 && path.startsWith('/year')) {
              assert.ok(fit.scroll <= fit.innerHeight, `${label} ${path}: document scroll ${fit.scroll}/${fit.innerHeight}`);
              if (path.startsWith('/year')) assert.ok(Math.abs(fit.bottom - fit.innerHeight + 32) <= 1, `${label} ${path}: bottom ${fit.bottom}`);
            }
          }
          if (width > 860 || width === 390) {
            // each dialog fits, too
            await go(tab, `/year/${Y}`, '.year-intention');
            await tab.locator('.year-intention').click();
            const open = await tab.locator('dialog[open]').evaluate(el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && document.documentElement.scrollWidth === innerWidth; });
            assert.equal(open, true, `${label}: intention dialog fits`);
            await snap(tab, 'year-intention-open', viewport, lang);
            await tab.keyboard.press('Escape');
            await go(tab, `/year/${N}`, '.year-quarter');
            await tab.locator('.year-link', { hasText: W.carry }).click();
            assert.equal(await tab.locator('dialog[open]').evaluate(el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && document.documentElement.scrollWidth === innerWidth; }), true, `${label}: carry dialog fits`);
            await tab.keyboard.press('Escape');
            await go(tab, `/quarter/${Y}-Q4`, '.quarter-plan');
            await tab.locator('.quarter-plan .year-link', { hasText: W.checkin }).click();
            assert.equal(await tab.locator('dialog[open]').evaluate(el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && document.documentElement.scrollWidth === innerWidth; }), true, `${label}: check-in dialog fits`);
            await tab.keyboard.press('Escape');
          }
          if (shots && lang === 'en' && shotCases.has(viewport)) {
            await go(tab, `/year/${Y}`, '.year-quarter');
            await snap(tab, 'year', viewport, lang);
            await go(tab, `/quarter/${Y}-Q4`, '.quarter-plan');
            await snap(tab, 'quarter', viewport, lang);
          }
          await context.close();
          console.log(`ok fit ${label}`);
        }
      }
    }
    console.log(`ok ${lang}`);
  }
} finally {
  await browser?.close();
  server.stop();
}
