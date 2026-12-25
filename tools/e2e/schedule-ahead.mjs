// Repeating blocks show on days not opened yet: agenda, week and the overview's tomorrow. Looking saves nothing, and
// one moved from the week stays moved when the day is opened.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const server = await startServer(), browser = await launch();
const shots = process.argv.find(arg => arg.startsWith('--shots='))?.slice(8);
try {
  if (shots) await mkdir(shots, { recursive: true });
  for (const lang of ['tr', 'en']) {
    const tr = lang === 'tr';
    const api = await demoAccount(client(server.url), { lang, history: 0 });
    const rule = (id, label, days, start) => ({ id, label, note: '', kind: 'deep', start, end: start + 60, days, since: '2027-01-04' });
    await api.put('settings', {
      ...(await api.get('settings')).value, templates: [], startHour: 8, endHour: 20,
      schedule: [rule('algebra', 'Algebra', [0, 2], 600), rule('studio', 'Studio', [1], 840)],
      exceptions: [{ id: 'off', from: '2027-01-13', to: '2027-01-13', label: 'Holiday', applies: 'all' }],
    });
    const ctx = await browser.newContext({ viewport: tr ? { width: 390, height: 844 } : { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    const p = await ctx.newPage();
    p.setDefaultTimeout(8000);
    // a Monday evening: today's class is over, tomorrow has the studio
    await p.clock.setFixedTime(new Date('2027-01-04T21:00:00'));
    const shot = async name => { if (shots) await p.screenshot({ path: `${shots}/${lang}-${name}.png`, fullPage: true }); };
    const day = async d => (await api.get('day:' + d)).value;

    await p.goto(server.url + '/agenda/2027-01-05');
    await p.locator('.agenda-run').first().waitFor();
    const listed = await p.locator('.agenda-day:not(.is-empty)').evaluateAll(els => els.map(el => [
      el.querySelector('h2 a').getAttribute('href').slice(-10), ...[...el.querySelectorAll('.agenda-entry > span:nth-child(2)')].map(x => x.textContent),
    ].join(' ')));
    assert.deepEqual(listed.filter(x => /Algebra|Studio/.test(x)), [
      '2027-01-05 Studio', '2027-01-06 Algebra', '2027-01-11 Algebra', '2027-01-12 Studio', '2027-01-18 Algebra',
    ], 'the classes of two weeks, without the one on the day off');
    const runs = await p.locator('.agenda-run').evaluateAll(els => els.map(el => [...el.querySelectorAll('a')].map(a => a.getAttribute('href').slice(-2))));
    assert.deepEqual(runs[0], ['07', '08', '09', '10'], 'free days in a row stand together');
    for (const a of await p.locator('.agenda-run a').all()) assert((await a.boundingBox()).height >= 44, 'free days keep a full touch target');
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await shot('agenda');

    await p.goto(server.url + '/week/2027-W02');
    const block = (date, label) => p.locator(`[data-week-day="${date}"] [data-testid=week-block]`).filter({ hasText: label });
    await block('2027-01-11', 'Algebra').waitFor();
    assert.equal(await block('2027-01-13', 'Algebra').count(), 0, 'nothing on the day off');
    await shot('week');
    await p.waitForTimeout(900);
    assert.deepEqual([await day('2027-01-11'), await day('2027-01-12')], [null, null], 'looking at a week saves nothing');

    await block('2027-01-11', 'Algebra').click();
    await p.locator('[data-move-to="2027-01-14"]').click();
    await p.locator('[data-testid=week-cal-undo]').waitFor();
    await block('2027-01-14', 'Algebra').waitFor();
    assert.equal(await block('2027-01-11', 'Algebra').count(), 0);
    await p.goto(server.url + '/day/2027-01-11');
    await p.locator('.grid-wrap .col.active').waitFor();
    await p.waitForTimeout(900);
    assert.equal(await p.locator('.col.active .block').filter({ hasText: 'Algebra' }).count(), 0, 'a moved class does not come back when its old day opens');
    assert.equal((await day('2027-01-14')).columns.at(-1).blocks[0].label, 'Algebra');

    await p.goto(server.url + '/');
    await p.locator('.b-hello').getByText('Studio').waitFor();
    assert.equal(await day('2027-01-05'), null, 'the overview only reads tomorrow');
    await shot('home');
    console.log('PASS', lang, 'agenda, week, moving an unopened class and tomorrow on the overview');
    await ctx.close();
  }
} finally {
  await browser.close();
  server.stop();
}
