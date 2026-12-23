// From the first-run setup to a planned first day: the example day, its undo, no "behind" on day one, and what a turned-off feature's address says.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';

const now = new Date(2026, 11, 23, 9, 20), key = 'day:2026-12-23';
const shots = process.env.FIRST_DAY_SHOTS ?? `${process.env.TEMP ?? '/tmp'}/first-day`; mkdirSync(shots, { recursive: true });
const check = (ok, label) => { assert.ok(ok, label); console.log('PASS ' + label); };
const browser = await launch();
for (const width of [1280, 390]) {
  const server = await startServer();
  try {
    const context = await browser.newContext({ viewport: { width, height: 844 }, reducedMotion: 'reduce', locale: 'tr-TR' });
    const page = await context.newPage(); await page.clock.install({ time: now });
    const setup = client(server.url); await setup.call('/api/auth/setup', { name: 'ada', email: 'ada@ornek.test', password: 'Uzun-bir-parola-2026', lang: 'tr' });
    await context.addCookies([{ name: 'sc_session', value: setup.cookie.split('=')[1], url: server.url }]);
    const doc = async (k) => (await setup.get(k)).value;
    const wait = async (test, label) => { for (const end = Date.now() + 15_000; Date.now() < end;) { if (await test()) return; await new Promise((r) => setTimeout(r, 80)); } throw new Error('Timed out: ' + label); };

    await page.goto(server.url); await page.locator('#w-name').fill('Ada'); await page.getByText('Okul ya da sınavlar', { exact: true }).click();
    for (let i = 0; i < 3; i++) { await page.locator('.welcome .btn.primary, .welcome-step ~ * .btn.primary, button.btn.primary').last().click(); await page.clock.runFor(1000); }
    await page.waitForURL('**/day/2026-12-23');
    await page.getByRole('button', { name: 'Turu geç' }).click();
    await wait(async () => (await doc('settings'))?.setupAt === '2026-12-23', 'setup date');
    const offer = page.getByRole('button', { name: 'Örnek bir günle başla' }); await offer.waitFor();
    await page.screenshot({ path: `${shots}/offer-${width}.png` });
    await offer.click(); await page.clock.runFor(800);
    await wait(async () => (await doc(key))?.columns?.[0].blocks.length > 0, 'example day saved');
    const blocks = (await doc(key)).columns[0].blocks;
    check(blocks.map((b) => b.label).join() === 'Ders çalışma,Küçük işler,Yemek ve yürüyüş,Ders çalışma' && blocks[0].start === 570, `${width}: one tap plans the rest of the day from the setup's answer`);
    check(await offer.count() === 0, `${width}: the offer goes once the day has a plan`);
    await page.screenshot({ path: `${shots}/planned-${width}.png` });
    await page.getByRole('button', { name: 'Geri al' }).click(); await page.clock.runFor(800);
    await wait(async () => (await doc(key)).columns[0].blocks.length === 0, 'undone');
    check(await offer.isVisible(), `${width}: undo empties the day again`);

    await page.goto(server.url + '/metrics'); await page.locator('.title-row').waitFor();
    check(!(await page.locator('main').innerText()).includes('geridesin'), `${width}: nobody is behind on the first day`);

    await page.goto(server.url + '/boards'); await page.waitForURL(server.url + '/');
    const note = page.locator('.undo-note'); await note.waitFor();
    check((await note.innerText()).includes('Panolar özelliği kapalı.'), `${width}: a turned-off feature says so`);
    await note.getByRole('button', { name: 'Aç', exact: true }).click(); await page.waitForURL('**/boards');
    await page.clock.runFor(800); await wait(async () => (await doc('settings')).features.boards === true, 'feature on');
    check(await page.getByRole('heading', { level: 1 }).innerText() === 'Panolar', `${width}: and opens after turning it on`);
    await context.close();
  } finally { server.stop(); }
}
await browser.close();
