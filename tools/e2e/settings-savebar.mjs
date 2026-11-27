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
const dir = join(process.env.LOCALAPPDATA, 'Temp/settings-review/savebar');
mkdirSync(dir, { recursive: true });
let passed = 0;
const check = (name, ok) => { if (!ok) throw new Error(name); passed++; console.log('PASS ' + name); };
try {
  await page.goto(srv.url + '/settings/general');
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
    await page.locator('.settings-index a[href="/settings/day"]').click();
    check(`first navigation blocked ${width}`, new URL(page.url()).pathname === '/settings/general');
    await page.screenshot({ path: join(dir, `${width}-blocked.png`) });
    page.once('dialog', d => d.dismiss());
    await page.locator('.settings-index a[href="/settings/day"]').click();
    check(`confirm cancellation keeps draft ${width}`, await bar.isVisible());
    await bar.getByRole('button', { name: 'Sıfırla', exact: true }).click();
  }
  const theme = page.locator('section[aria-labelledby="s-colour"]');
  await theme.getByRole('button', { name: 'Açık', exact: true }).click();
  if (await bar.isVisible()) { await bar.getByRole('button', { name: 'Kaydet', exact: true }).click(); await bar.waitFor({ state: 'hidden' }); }
  await theme.getByRole('button', { name: 'Koyu', exact: true }).click();
  check('theme previews immediately', await page.evaluate(() => document.documentElement.dataset.theme === 'dark'));
  await bar.getByRole('button', { name: 'Sıfırla', exact: true }).click();
  check('theme reset restores preview', await page.evaluate(() => document.documentElement.dataset.theme === 'light'));
  console.log(`settings-savebar: ${passed}/${passed} passed`);
} finally { await browser.close(); await srv.stop(); }
