// Jost ships with the app: pages load it from /assets, ask nothing of another origin, and the policy allows no font
// service. Turkish letters (latin-ext) come from the same face.
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

let passed = 0;
const check = (name, ok) => { if (!ok) throw Error(name); passed++; console.log('PASS ' + name); };
const server = await startServer();
let browser;
try {
  const api = await demoAccount(client(server.url), { lang: 'tr' });
  browser = await launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const page = await context.newPage();
  const foreign = [], fonts = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.protocol.startsWith('http') && u.origin !== server.url) foreign.push(r.url());
    if (u.pathname.endsWith('.woff2')) fonts.push(u.pathname);
  });
  const res = await page.goto(server.url + '/day');
  await page.locator('.col.active').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  const csp = res.headers()['content-security-policy'] ?? '';
  check('the policy names no font service', !/googleapis|gstatic/.test(csp) && /font-src 'self'/.test(csp));
  check('no request leaves the installation', foreign.length === 0);
  check('Jost comes from /assets', fonts.length > 0 && fonts.every((f) => /^\/assets\/jost-latin(-ext)?-\d00-normal-[\w-]+\.woff2$/.test(f)));
  check('Jost is the face in use', await page.evaluate(() => document.fonts.check('16px Jost') && getComputedStyle(document.body).fontFamily.includes('Jost')));
  const turkish = await page.evaluate(async () => {
    const el = Object.assign(document.createElement('p'), { textContent: 'Gün İçinde Şöyle Ğ ı' });
    document.body.append(el);
    await document.fonts.load('16px Jost', 'İŞĞ');
    return [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'Jost' && f.status === 'loaded' && f.unicodeRange.includes('U+100'));
  });
  check('the Turkish letters load the latin-ext Jost', turkish);
  console.log(`${passed} passed`);
} finally {
  await browser?.close();
  server.stop();
}
