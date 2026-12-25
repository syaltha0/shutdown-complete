import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { saveSettings } from '../lib/settings.mjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const dir = join(tmpdir(), 'settings-review', '') + 'frame';
await mkdir(dir, { recursive: true });
const srv = await startServer(), browser = await launch();
try {
  const api = await demoAccount(client(srv.url), { lang: 'tr', history: 0 });
  const ctx = await browser.newContext({ reducedMotion: 'reduce' });
  await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: srv.url }]);
  const p = await ctx.newPage();
  const measurements = [];
  for (const [width, height] of [[1440,900],[1920,1080],[390,844]]) for (const theme of ['light','dark']) {
    await p.setViewportSize({ width, height });
    await p.addInitScript(t => { localStorage.setItem('sc-theme', t); localStorage.setItem('sc-motion', 'reduce'); }, theme);
    for (const group of ['general','day','focus','calendars','data','account','server','personalize']) {
      await p.goto(srv.url + (group === 'personalize' ? '/personalize' : '/settings/' + group));
      await p.locator('.settings-list').first().waitFor();
      await p.waitForTimeout(250);
      if (group === 'general' && width > 1000) {
        const gaps = await p.locator('.settings-frame').evaluate(el => {
          const r = el.getBoundingClientRect();
          return { left: r.left - 56, right: document.documentElement.clientWidth - r.right };
        });
        assert(gaps.left <= 32, `settings frame is left-aligned beside the rail: ${JSON.stringify(gaps)}`);
        measurements.push({ width, theme, ...gaps });
      }
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await p.screenshot({ path: `${dir}/${group}-${theme}-${width}.png` });
      if (group === 'personalize') {
        const sw = p.locator('#s-capture-switch');
        if (width > 860) assert.equal(await sw.count(), 0);
        else {
          await sw.scrollIntoViewIfNeeded();
          const box = await sw.boundingBox();
          assert(box.width >= 44 && box.height >= 44);
          const checked = await sw.isChecked();
          await p.locator('label[for=s-capture-switch]').click();
          assert.equal(await sw.isChecked(), !checked);
        }
        await p.locator('[aria-labelledby=s-features] .set-toggle').click();
        await p.screenshot({ path: `${dir}/features-${theme}-${width}.png` });
        await saveSettings(p);
      }
      if (group === 'day') {
        const workload = p.locator('select[aria-labelledby=s-workload]');
        assert.equal(await workload.evaluate(e => e.tagName), 'SELECT');
        assert.equal(await p.locator('#s-workload-error').count(), 0);
        await p.screenshot({ path: `${dir}/workload-${theme}-${width}.png` });
      }
      const unlabelled = await p.locator('.set-control input,.set-control select').evaluateAll(es => es.filter(e => !e.hasAttribute('aria-label') && !e.hasAttribute('aria-labelledby') && !e.labels?.length).map(e => e.outerHTML));
      assert.deepEqual(unlabelled, []);
    }
  }
  await p.goto(srv.url + '/settings#s-quiet');
  await p.waitForURL('**/settings/focus#s-quiet');
  await p.locator('#s-quiet').waitFor();
  await p.locator('a[href="/settings/day"]').click();
  await p.locator('#s-workload').waitFor();
  await p.locator('a[href="/settings/focus"]').click();
  await p.locator('#s-quiet').waitFor();
  assert.equal(await p.locator('#s-workload').count(), 1);
  await p.goto(srv.url + '/settings/day');
  const workload = p.locator('select[aria-labelledby=s-workload]');
  await workload.selectOption('8'); await saveSettings(p);
  await p.waitForTimeout(1000);
  assert.equal((await api.get('settings')).value.dailyWorkloadHours, 8);
  assert.equal(await p.locator('#s-workload-error').count(), 0);
  await writeFile(dir + '/measurements.json', JSON.stringify(measurements, null, 2));
  console.log('PASS Settings frame: 60 captures, left-aligned frame, group history, legacy deep link, 44px switches, label toggle, workload select and control labels.');
} finally { await browser.close(); srv.stop(); }
