// End-to-end checks of the planner's features in a real browser, against a throwaway server.
//   npm run build && node tools/e2e/features.mjs [--shots <dir>]
// Each check prints PASS or FAIL; the process exits with 1 when any check fails.
import { mkdirSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { saveSettings } from '../lib/settings.mjs';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';

const shotsAt = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const personaShotsAt = process.argv.includes('--persona-shots') ? process.argv[process.argv.indexOf('--persona-shots') + 1] : null;
if (shotsAt) mkdirSync(shotsAt, { recursive: true });
if (personaShotsAt) mkdirSync(personaShotsAt, { recursive: true });
const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  ${extra}` : ''}`); };
const shot = async (page, name, opts = {}) => { if (shotsAt) await page.screenshot({ path: `${shotsAt}/${name}.png`, ...opts }); };

const srv = await startServer();
const api = await demoAccount(client(srv.url), { lang: 'en' });
const D = iso(new Date());
const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-GB', reducedMotion: 'reduce' });
await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: srv.url }]);
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('page error:', e.message));
const doc = async (key) => (await api.get(key)).value;

try {
  // ---------- persona features ----------
  const personaRoutes = [['grades', '/grades', 'Grades'], ['timeReport', '/time', 'Time report'], ['routines', '/routines', 'Routines'], ['bills', '/bills', 'Bills']];
  await page.goto(srv.url);
  await page.getByRole('heading', { name: 'Overview', level: 1 }).waitFor();
  const offLinks = await Promise.all(personaRoutes.map(([, path]) => page.locator(`.rail a[href="${path}"]`).count()));
  check('a fresh demo account hides all four persona destinations', offLinks.every((count) => count === 0));
  await page.goto(`${srv.url}/grades`);
  await page.waitForURL(`${srv.url}/`);
  check('the disabled grades route redirects to the overview', new URL(page.url()).pathname === '/');

  // Turn off two legacy study features so the preset has to enable them too.
  const original = await doc('settings');
  await api.put('settings', { ...original, features: { ...original.features, exams: false, countdown: false, friends: false } });
  await page.goto(`${srv.url}/settings/general`);
  const settingSearch = page.locator('.settings-search input');
  await settingSearch.fill('Time report');
  check('Settings search finds the feature list by a new feature name', await page.getByRole('option', { name: /^Features/ }).isVisible());
  await settingSearch.press('Enter');
  await page.waitForURL('**/personalize#s-features');
  const featuresRow = page.locator('.set-row').filter({ has: page.locator('#s-features') });
  await featuresRow.locator('.set-toggle').click();
  const editor = page.locator('#s-features-editor');
  check('Settings shows Everyone, Study, Work and Life groups', isDeepStrictEqual(await editor.getByRole('heading').allTextContents(), ['Everyone', 'Study', 'Work', 'Life']));

  if (personaShotsAt) {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 2400 });
      for (const theme of ['light', 'dark']) {
        await page.getByRole('button', { name: theme === 'light' ? 'Light' : 'Dark', exact: true }).click();
        await saveSettings(page);
        await page.waitForFunction((name) => document.documentElement.dataset.theme === name, theme);
        await featuresRow.evaluate((row) => row.scrollIntoView({ block: 'start', behavior: 'instant' }));
        await page.waitForFunction(() => {
          const row = document.querySelector('#s-features').closest('.set-row');
          const bottomBar = document.querySelector('.tabbar');
          const bottomEdge = bottomBar.getBoundingClientRect().height ? bottomBar.getBoundingClientRect().top : innerHeight;
          const bounds = row.getBoundingClientRect();
          return bounds.top >= 0 && bounds.bottom <= bottomEdge;
        });
        await page.mouse.move(0, 0);
        const bounds = await featuresRow.boundingBox();
        await page.screenshot({ path: `${personaShotsAt}/settings-features-${theme}-${width}.png`,
          clip: { x: 0, y: Math.floor(bounds.y), width, height: Math.ceil(bounds.height) } });
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: 'Light', exact: true }).click();
  }

  const study = ['grades', 'exams', 'countdown'];
  const switches = () => editor.locator('[data-feature]').evaluateAll((rows) => Object.fromEntries(rows.map((row) => [row.dataset.feature, row.querySelector('input').checked])));
  const before = await switches();
  const preset = editor.getByRole('button', { name: 'Turn on for study' });
  await preset.click();
  const expected = { ...before, grades: true, exams: true, countdown: true };
  check('the study preset enables grades, exams and countdown only', study.every((f) => !before[f]) && isDeepStrictEqual(await switches(), expected) && await preset.isDisabled());
  await editor.getByRole('button', { name: 'Turn on for work' }).click();
  const work = { ...expected, boards: true, timeReport: true };
  check('the work preset enables boards and the time report only', isDeepStrictEqual(await switches(), work));
  await editor.getByRole('button', { name: 'Turn on for life' }).click();
  check('the life preset enables bills, habits, metrics and routines only', isDeepStrictEqual(await switches(), { ...work, bills: true, habits: true, metrics: true, routines: true }));
  await saveSettings(page);

  for (const [, path, title] of personaRoutes) {
    await page.goto(`${srv.url}${path}`);
    await page.getByRole('heading', { name: title, level: 1 }).waitFor();
    check(`${path} opens when enabled and appears in the rail`, new URL(page.url()).pathname === path && await page.locator(`.rail a[href="${path}"][aria-current="page"]`).isVisible());
  }
  await page.keyboard.press('Control+k');
  const paletteSearch = page.locator('.palette-search');
  for (const [, , title] of personaRoutes) {
    await paletteSearch.fill(title);
    check(`${title} appears in the command palette when enabled`, await page.getByRole('option', { name: title, exact: true }).isVisible());
  }
  await paletteSearch.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'More', exact: true }).click();
  const moreLinks = await Promise.all(personaRoutes.map(([, path]) => page.locator(`.more-card a[href="${path}"]`).count()));
  check('all four enabled destinations appear in mobile More', moreLinks.every((count) => count === 1));
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1440, height: 900 });

  for (const key of ['courses', 'routines', 'bills']) {
    const value = { [key]: [{ id: `${key}-test`, name: 'Test entry' }] };
    const { version } = await api.put(key, value);
    check(`${key} round-trips through document PUT and GET`, isDeepStrictEqual(await doc(key), value));
    const invalid = await api.call(`/api/doc/${key}`, { value: [], version }, 'PUT');
    const oversized = await api.call(`/api/doc/${key}`, { value: { text: 'x'.repeat(512 * 1024) }, version }, 'PUT');
    check(`${key} enforces the shared shape and size limits`, invalid.status === 400 && oversized.status === 413);
  }
  const exported = (await api.call('/api/export')).body.docs;
  check('the personal export includes all three new documents', ['courses', 'routines', 'bills'].every((key) => exported.some((row) => row.key === key)));

  // ---------- passkeys, with Chrome's virtual authenticator ----------
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await page.goto(`${srv.url}/settings/account`);
  await page.getByRole('button', { name: 'Add a passkey' }).click();
  await page.getByText('Passkey added.').waitFor({ timeout: 8000 });
  const pks = (await api.call('/api/account/passkeys')).body;
  check('a passkey is added from Settings', pks.length === 1, pks[0]?.name);
  await page.getByRole('button', { name: 'Sign out here' }).click();
  await page.waitForURL('**/login', {waitUntil:'commit'});
  await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
  await page.getByRole('heading', { name: 'Overview', level: 1 }).waitFor({ timeout: 8000 }).catch(() => {});
  check('signing in with the passkey opens the overview', new URL(page.url()).pathname === '/');
  // the browser has a new session now; the API client follows it
  api.cookie = `sc_session=${(await ctx.cookies()).find((c) => c.name === 'sc_session').value}`;
  const used = (await api.call('/api/account/passkeys')).body[0];
  check('the passkey shows when it was last used', !!used?.lastUsed);
  await page.goto(`${srv.url}/settings/account`);
  await page.locator('section[aria-labelledby=a-pk] .session-row button.icon').click();
  await page.locator('section[aria-labelledby=a-pk] .session-row').waitFor({state:'detached'});
  check('a passkey can be removed', (await api.call('/api/account/passkeys')).body.length === 0);

  // ---------- day templates ----------
  await api.put(`day:${D}`, { ...(await doc(`day:${D}`)), columns: [{ from: null, closedAt: null, blocks: [] }] });
  const weekday = (new Date().getDay() + 6) % 7;
  const settings = await doc('settings');
  await api.put('settings', { ...settings, templates: settings.templates.map((t) => ({ ...t, days: [weekday] })) });
  await page.clock.install({ time: new Date(`${D}T12:00:00`) });
  await page.goto(`${srv.url}/day/${D}`);
  const suggest = page.getByRole('button', { name: /^Apply “/ });
  check('an empty day suggests its weekday’s template', await suggest.waitFor({ timeout: 5000 }).then(() => true, () => false));
  await suggest.click();
  await page.waitForTimeout(1200);
  const applied = (await doc(`day:${D}`)).columns.at(-1).blocks;
  check('applying the template fills the day', applied.length === 3, applied.map((b) => b.label).join(', '));
  await page.getByRole('button', { name: 'Templates' }).click();
  await page.locator('#tp-name').fill('Teaching day');
  await page.getByRole('button', { name: 'Save template' }).click();
  await page.waitForTimeout(1200);
  check('the day can be saved as a new template', (await doc('settings')).templates.some((t) => t.name === 'Teaching day'));

  // ---------- dragging a task onto the grid ----------
  const grip = page.locator('.check-row.grabbable .grip').first();
  const task = await page.locator('.check-row.grabbable .text').first().inputValue();
  await grip.scrollIntoViewIfNeeded();
  await grip.click({ trial: true });
  // hour lines start at 10:00 in a day from 9:00; how tall an hour is follows the window
  const hour = page.locator('.col.active .col-body .line.hour').nth(14 - 10);
  const offset = await hour.evaluate((el) => parseFloat(el.style.top));
  await hour.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const target = await (await page.waitForFunction((offset) => {
    const body = document.querySelector('.col.active .col-body');
    if (!body) return false;
    const r = body.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + offset + 4;
    return document.elementFromPoint(x, y)?.closest('.col-body') === body && { x, y };
  }, offset)).jsonValue();
  const g = await grip.boundingBox();
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 12 });
  check('a dashed preview shows where the task will land', await page.locator('.block.ghost.drop').waitFor({ timeout: 5000 }).then(() => true, () => false));
  await page.mouse.up();
  await page.locator('dialog.sheet[open]').waitFor({ timeout: 5000 });
  await page.keyboard.press('Escape');
  const deadline = Date.now() + 8000;
  let dropped;
  do {
    dropped = (await doc(`day:${D}`)).columns.at(-1).blocks.find((b) => b.label === task);
    if (dropped?.start === 840 && dropped?.end === 870) break;
    await page.waitForTimeout(150);
  } while (Date.now() < deadline);
  check('dropping a task makes a block at that time', dropped?.start === 840 && dropped?.end === 870, JSON.stringify(dropped));

  await page.clock.setSystemTime(new Date());

  // ---------- printing ----------
  await page.emulateMedia({ media: 'print' });
  const printed = await page.evaluate(() => ({
    rail: getComputedStyle(document.querySelector('.rail')).display,
    head: getComputedStyle(document.querySelector('.print-head')).display,
    cols: getComputedStyle(document.querySelector('.spread')).gridTemplateColumns.split(' ').length,
  }));
  check('print hides the app chrome and keeps the two-page spread', printed.rail === 'none' && printed.head === 'flex' && printed.cols === 2, JSON.stringify(printed));
  await shot(page, 'print-day', { fullPage: true });
  const pdf = await page.pdf({ format: 'A4', landscape: true, printBackground: true });
  check('the day prints to one A4 page', pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g)?.length === 1);
  await page.emulateMedia({ media: 'screen' });

  // ---------- dark theme ----------
  await page.goto(`${srv.url}/personalize`);
  await page.getByRole('button', { name: 'Dark' }).click();
  await saveSettings(page);
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await page.waitForTimeout(300);
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  check('the dark theme turns the page dark', bg === 'rgb(22, 22, 22)', bg); // --ground #161616 since the dark theme was softened
  await page.goto(`${srv.url}/day/${D}`);
  await page.waitForTimeout(600);
  check('the theme stays after a reload', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark');
  await shot(page, 'dark-day');
  await page.goto(`${srv.url}/metrics`);
  await page.waitForTimeout(1200);
  await shot(page, 'dark-metrics');
  await page.goto(`${srv.url}/personalize`);
  await page.getByRole('button', { name: 'Light' }).click();
  await saveSettings(page);

  // ---------- the sign-in tutorial ----------
  const guest = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-GB' })).newPage();
  await guest.goto(`${srv.url}/login`);
  await guest.waitForFunction(() => document.querySelector('.vscreen video')?.currentTime > 0.5, null, { timeout: 8000 }).catch(() => {});
  check('the tutorial film plays', await guest.evaluate(() => document.querySelector('.vscreen video')?.currentTime > 0.5));
  await guest.locator('.seg').nth(2).click();
  await guest.waitForTimeout(1500);
  const third = await guest.evaluate(async () => {
    const film = await (await fetch('/tutorial/en/tutorial.json')).json(), t = document.querySelector('.vscreen video').currentTime, c = film.chapters[2];
    return { t: +t.toFixed(2), from: c.start, to: c.end, bar: [...document.querySelectorAll('.seg')].findIndex((b) => b.getAttribute('aria-selected') === 'true') };
  });
  check('a progress bar jumps to its chapter', third.t >= third.from && third.t < third.to && third.bar === 2, JSON.stringify(third));
  check('the tutorial has no player controls', (await guest.locator('.showcase button:not(.seg)').count()) === 0);
  const film = await (await fetch(`${srv.url}/tutorial/en/tutorial.json`)).json();
  check('the film has five chapters and closes on its opening card', film.chapters.length === 5 && film.loopAt < film.duration && Math.abs(film.chapters.at(-1).end - film.loopAt) < 0.01);
  // Reduced motion pauses autoplay and still allows visitors to start a chapter.
  const calm = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-GB', reducedMotion: 'reduce' })).newPage();
  await calm.goto(`${srv.url}/login`);
  await calm.waitForFunction(() => document.documentElement.dataset.motion === 'reduce');
  const calmVideo = calm.locator('.vscreen video');
  await calm.waitForFunction(() => document.querySelector('.vscreen video')?.readyState >= 2);
  check('reduced motion keeps the tutorial paused', await calmVideo.evaluate(v => v.paused && v.currentTime === 0));
  await calm.locator('.showcase .seg').nth(1).click();
  await calm.waitForFunction(start => {
    const video = document.querySelector('.vscreen video');
    return video && !video.paused && video.currentTime > start;
  }, film.chapters[1].start);
  check('the tutorial plays a requested chapter with reduced motion', await calmVideo.evaluate(v => !v.paused));
  await calm.evaluate(() => localStorage.setItem('sc-motion', 'full'));
  await calm.reload();
  await calm.waitForFunction(() => document.documentElement.dataset.motion === 'full');
  await calm.waitForFunction(() => document.querySelector('.vscreen video')?.currentTime > 0);
  check('motion can be turned on for the device', await calmVideo.evaluate(v => !v.paused));

  // ---------- installable ----------
  const manifest = await (await fetch(`${srv.url}/manifest.webmanifest`)).json();
  check('the app has a manifest with icons', manifest.icons?.length >= 3 && manifest.display === 'standalone');
  const activeWorker = await page.waitForFunction(async () => {
    const worker = (await navigator.serviceWorker.getRegistration())?.active;
    return worker?.state === 'activated' && worker.scriptURL === new URL('/sw.js', location.href).href;
  }, null, { timeout: 8000 }).then(() => true, () => false);
  check('the service worker is served and activated', activeWorker);
} finally {
  await browser.close();
  srv.stop();
}
const failed = results.filter((r) => !r).length;
console.log(failed ? `${failed} of ${results.length} checks failed` : `all ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
