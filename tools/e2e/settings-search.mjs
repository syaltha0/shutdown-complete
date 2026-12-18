import { join } from 'node:path';
import { tmpdir } from 'node:os';
﻿import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';
const srv = await startServer(), browser = await launch();
const dir = join(tmpdir(), 'settings-review', '') + 'savebar';
mkdirSync(dir, {recursive:true});
let passed = 0;
try {
 const api = await demoAccount(client(srv.url), {lang:'tr'});
 const ctx = await browser.newContext({viewport:{width:1920,height:1080},reducedMotion:'reduce',colorScheme:'light'});
 await ctx.addCookies([{name:'sc_session',value:api.cookie.split('=')[1],url:srv.url}]);
 const p = await ctx.newPage();
 for (const [width,height] of [[1920,1080],[390,844]]) {
  await p.setViewportSize({width,height}); await p.goto(srv.url+'/settings/general');
  await p.locator('#s-task-settings').waitFor(); await p.keyboard.press('/');
  const field = p.locator('.settings-search input'); await field.fill('saat');
  await p.locator('.settings-search-results [role=option]').first().waitFor(); assert(await p.locator('.settings-search-results [role=option]').count() <= 8); passed++;
  await p.screenshot({path:`${dir}/${width}-search.png`});
  await field.press('ArrowDown'); await field.press('Enter');
  await p.locator('.settings-search-highlight').waitFor();
  await p.screenshot({path:`${dir}/${width}-highlight.png`}); passed++;
  await p.waitForTimeout(1700); assert.equal(await p.locator('.settings-search-highlight').count(),0); passed++;
  await p.goto(srv.url+'/settings/focus'); await p.locator('#s-remind').waitFor(); await p.screenshot({path:`${dir}/${width}-notifications.png`});
  await p.goto(srv.url+'/settings/data'); await p.locator('#s-reset-settings').waitFor();
  await p.locator('#s-reset-settings').click();
  await p.getByRole('dialog').waitFor();
  await p.screenshot({path:`${dir}/${width}-reset.png`});
  await p.getByRole('dialog').locator('.overlay-footer button').first().click();
 }
 console.log(`settings-search: ${passed}/${passed} passed`);
} finally {await browser.close();await srv.stop();}
