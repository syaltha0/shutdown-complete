import { tmpdir } from 'node:os';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';
const srv = await startServer();
const api = await demoAccount(client(srv.url), { lang: 'tr' });
const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, reducedMotion: 'reduce' });
await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: srv.url }]);
const page = await ctx.newPage();
const dir = join(tmpdir(), 'settings-review/savebar');
mkdirSync(dir, { recursive: true });
let passed = 0;
const check = (name, ok) => { if (!ok) throw new Error(name); passed++; console.log('PASS ' + name); };
try {
  await page.goto(srv.url + '/personalize');
  const row = page.locator('section[aria-labelledby="s-capture"] input');
  await row.waitFor();
  const original = await row.isChecked();
  const bar = page.locator('.settings-draft-bar');
  await row.setChecked(!original);
  await bar.waitFor();
  check('draft shows bar', await bar.isVisible());
  await page.waitForTimeout(900);
  check('draft does not persist', (await api.get('settings')).value.phoneQuickCapture !== !original);
  await bar.getByRole('button', { name: 'Sıfırla', exact: true }).click();
  check('reset restores value', await row.isChecked() === original);
  await row.setChecked(!original);
  await bar.getByRole('button', { name: 'Kaydet', exact: true }).click();
  await bar.waitFor({ state: 'hidden' });
  await page.reload();
  check('save survives reload', await row.isChecked() === !original);
  for (const [width, height] of [[1920, 1080], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await row.setChecked(original);
    await bar.waitFor();
    await page.screenshot({ path: join(dir, `${width}-bar.png`) });
    await page.locator('.settings-index a[href="#personalize-day-week"]').click();
    await page.waitForURL('**/personalize#personalize-day-week');
    check(`group scroll retains draft ${width}`, await bar.isVisible() && await page.getByRole('dialog').count() === 0);
    await bar.getByRole('button', { name: 'Sıfırla', exact: true }).click();
  }
  const theme = page.locator('section[aria-labelledby="s-colour"]');
  await theme.getByRole('button', { name: 'Açık', exact: true }).click();
  if (await bar.isVisible()) { await bar.getByRole('button', { name: 'Kaydet', exact: true }).click(); await bar.waitFor({ state: 'hidden' }); }
  await theme.getByRole('button', { name: 'Koyu', exact: true }).click();
  check('theme previews immediately', await page.evaluate(() => document.documentElement.dataset.theme === 'dark'));
  await bar.getByRole('button', { name: 'Sıfırla', exact: true }).click();
  check('theme reset restores preview', await page.evaluate(() => document.documentElement.dataset.theme === 'light'));
  await page.setViewportSize({width:1920,height:1080});
  await page.goto(srv.url + '/settings/general');
  const plannerRow = page.locator('#s-zone-warning-switch');
  await plannerRow.waitFor(); await plannerRow.setChecked(!await plannerRow.isChecked()); await bar.waitFor();
  const entries = await page.evaluate(() => history.length);
  for (const group of ['day', 'calendars', 'general']) {
    await page.locator(`.settings-index a[href="/settings/${group}"]`).click();
    await page.waitForURL('**/settings/' + group);
  }
  check('group scrolling keeps history length', await page.evaluate(() => history.length) === entries);
  await page.locator('.settings-tabs a[href="/settings/account"]').click();
  check('first exit attempt keeps draft', await bar.isVisible());
  await page.locator('.settings-tabs a[href="/settings/account"]').click();
  await page.getByRole('dialog').waitFor();
  check('leaving planner still guards draft', await bar.isVisible());
  await page.getByRole('dialog').locator('button:not(.overlay-close)').first().click(); // the icon close button comes first and is hidden here
  await bar.locator('button').first().click();
  await page.goto(srv.url + '/settings/server');
  const announcement = page.locator('section[aria-labelledby="s-announcement"]');
  await announcement.locator('.set-toggle').click();
  await page.locator('#announcement-text').fill('Draft announcement');
  await page.locator('#announcement-text').blur(); await bar.waitFor();
  check('announcement blur retains draft', await bar.isVisible());
  await bar.locator('button').first().click();
  check('announcement reset restores text', await page.locator('#announcement-text').inputValue() !== 'Draft announcement');
  const before = (await api.get('settings')).value;
  const seeded = {...before, schedule:[{id:'keep-schedule',label:'Keep',start:540,end:600,kind:'deep',days:[1]}], calendars:[{id:'keep-calendar',name:'Keep',url:'https://example.com/calendar.ics'}], templates:[{id:'keep-template',name:'Keep'}], phoneQuickCapture:false};
  await api.put('settings', seeded);
  await page.goto(srv.url + '/settings/data');
  await page.locator('#s-reset-settings').click();
  await page.getByRole('dialog').locator('button').last().click();
  await bar.waitFor(); check('defaults reset is drafted', (await api.get('settings')).value.phoneQuickCapture === false);
  await bar.locator('button').last().click(); await bar.waitFor({state:'hidden'});
  const after = (await api.get('settings')).value;
  for (const key of ['schedule','calendars','templates','metrics','ritual']) check('reset preserves '+key, JSON.stringify(after[key]) === JSON.stringify(seeded[key]));
  console.log(`settings-savebar: ${passed}/${passed} passed`);
} finally { await browser.close(); await srv.stop(); }
