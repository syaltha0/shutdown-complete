// Week Review downloads the chosen week as a Markdown file built from what the screen already shows.
import { readFileSync } from 'node:fs';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso, weekOf } from '../lib/demo.mjs';

const s = await startServer(), b = await launch();
const check = (ok, label) => { if (!ok) throw Error('FAIL ' + label); console.log('PASS ' + label); };
const lastWeek = (() => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - 7); return weekOf(iso(d)); })();

try {
  for (const [lang, file, heading] of [['en', `week-review-${lastWeek}.md`, /^# Week \d+ in review$/m], ['tr', `haftalik-inceleme-${lastWeek}.md`, /^# \d+\. haftanın özeti$/m]]) {
    const api = await demoAccount(client(s.url), { lang });
    // with Time report on, the file also says where the week's time went
    const st = (await api.get('settings')).value; await api.put('settings', { ...st, features: { ...st.features, timeReport: true } });
    const c = await b.newContext({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce', acceptDownloads: true });
    await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
    const p = await c.newPage();
    // hold the review data back so the button can be seen waiting for it
    let release; const held = new Promise((r) => { release = r; });
    await p.route('**/api/review/*', async (route) => { await held; await route.continue(); });
    await p.goto(`${s.url}/review/${lastWeek}`);
    const button = p.locator('.title-actions button.btn.ghost').first();
    await button.waitFor();
    check(await button.isDisabled(), `${lang}: download waits for the review`);
    release();
    await p.locator('.wr-stats').waitFor();
    check(await button.isEnabled(), `${lang}: download is ready once the review loads`);
    const [download] = await Promise.all([p.waitForEvent('download'), button.click()]);
    check(download.suggestedFilename() === file, `${lang}: file is named ${file}`);
    const text = readFileSync(await download.path(), 'utf8');
    const span = (await p.locator('.title-row .sub').innerText()).trim();
    const focused = (await p.locator('.wr-stats > div').first().locator('b').innerText()).trim();
    const closed = (await p.locator('.wr-stats > div').nth(1).locator('b').innerText()).trim();
    check(heading.test(text), `${lang}: the heading names the week`);
    check(text.includes(span), `${lang}: the file carries the week's span (${span})`);
    check(text.includes(focused) && text.includes(closed), `${lang}: focused (${focused}) and closed days (${closed}) match the screen`);
    check((text.match(/^\| .+ \| .+ \| .+ \| .+ \|$/gm) || []).length === 8, `${lang}: a header row and seven day rows`);
    check(text.includes(lang === 'en' ? '## Where the time went' : '## Zaman nereye gitti'), `${lang}: the time summary is in the file`);
    await c.close();
  }
} finally { await b.close(); s.stop(); }
