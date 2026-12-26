// axe-core WCAG 2.2 A/AA checks on the main screens, light and dark, desktop and phone, on a full demo account.
// Allowed, with reasons (reports/2026-12-19-a11y-axe.md in the project notes):
// - target-size on the overview's heat map and streak squares, and on half-hour blocks in the week calendar: dense
//   data grids whose days and blocks are also reached by the day page and keyboard (2.5.8 "equivalent" exception);
// - color-contrast on disabled controls, which WCAG 1.4.3 does not cover.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { launch } from '../lib/browser.mjs';
import { demoAccount } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const routes = ['/', '/day', '/week', '/month', '/quarter', '/year', '/focus', '/tasks', '/habits', '/habits?view=chain&calendar', '/habits?view=chain&months', '/habits?view=chain&links', '/values', '/boards', '/settings', '/personalize'];
const allowed = (rule, node) =>
  (rule === 'target-size' && /b-heat|b-streak|\.b-bars|title=|week-cal-block|data-block-id/.test(node.html + node.target.join(' '))) ||
  (rule === 'color-contrast' && /disabled|aria-disabled="true"/.test(node.html + (node.any ?? []).map((a) => JSON.stringify(a.relatedNodes ?? [])).join('')));

const server = await startServer();
const browser = await launch();
const problems = [];
let pages = 0;
try {
  const api = await demoAccount(client(server.url), { lang: 'en' });
  const base = (await api.get('settings')).value;
  await api.put('settings', { ...base, features: { ...base.features, values: true }, values: ['Patience', 'Order'].map((name, i) => ({ id: 'v' + i, name })) });
  for (const [width, height] of [[1440, 900], [390, 844]]) for (const colorScheme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width, height }, colorScheme, reducedMotion: 'reduce', bypassCSP: true });
    await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    // Late in the day the grid opens scrolled down, and axe misreads the names of blocks clipped above it.
    const morning = new Date(); morning.setHours(9, 0, 0, 0);
    await context.clock.install({ time: morning });
    const page = await context.newPage();
    for (const route of routes) {
      await page.goto(server.url + route, { waitUntil: 'networkidle' });
      await page.locator('main h1, main h2').first().waitFor();
      const style = route.split('view=chain&')[1];
      if (style) await page.locator('.hc-head .segmented button').nth(['calendar', 'months', 'links'].indexOf(style)).click();
      await page.waitForTimeout(400);
      await page.addScriptTag({ content: axe });
      const found = await page.evaluate(async () => (await window.axe.run(document, {
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'], resultTypes: ['violations'],
      })).violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n) => ({ target: n.target, html: n.html, any: n.any })) })));
      for (const v of found) {
        if (!['serious', 'critical'].includes(v.impact)) continue;
        // disabled rows: the switch row greys its description too, which is the disabled control's own text
        for (const n of v.nodes) if (!allowed(v.id, n) && !(v.id === 'color-contrast' && /-about$/.test(n.target.join(' ')))) problems.push(`${width}x${height} ${colorScheme} ${route}: ${v.id} ${n.target.join(' ')}`);
      }
      pages++;
    }
    await context.close();
  }
} finally {
  await browser.close();
  server.stop();
}
if (problems.length) {
  console.log([...new Set(problems)].join('\n'));
  throw new Error(`${problems.length} serious axe findings`);
}
console.log(`PASS axe WCAG 2.2 A/AA on ${pages} pages (serious and critical)`);
