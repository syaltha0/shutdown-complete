import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { launch } from '../lib/browser.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const [stage, out = 'reports/shots/focus-style-parity'] = process.argv.slice(2);
if (stage !== 'before' && stage !== 'after') throw new Error('Usage: node tools/e2e/focus-style-parity.mjs before|after [output directory]');

const time = new Date(2026, 10, 18, 12);
const cases = [
  ['week', '/week', '.week-screen'],
  ['month', '/month', '.month-screen'],
  ['quarter', '/quarter', '.quarter-screen'],
  ['home', '/', '.overview'],
  ['day', '/day', '.day-screen'],
  ['focus-idle', '/focus', '.focus-stage'],
  ['focus-running', '/focus', '.focus-stage'],
  ['focus-settings', '/focus', '.focus-stage'],
];

async function capture(browser, url, cookie, { name, path, ready, width, height, theme }) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', colorScheme: theme });
  try {
    await context.addCookies([{ name: 'sc_session', value: cookie, url }]);
    const page = await context.newPage();
    await page.clock.setFixedTime(time);
    await page.goto(url + path, { waitUntil: 'networkidle' });
    await page.locator(ready).waitFor();
    await page.evaluate(t => { document.documentElement.dataset.theme = t; }, theme);
    if (name === 'focus-settings') {
      await page.locator('.focus-config-anchor > button').click();
      await page.locator('.focus-settings-view').waitFor();
    }
    await page.evaluate(() => document.fonts.ready);
    return await page.screenshot({ fullPage: true, animations: 'disabled' });
  } finally {
    await context.close();
  }
}

function difference(before, after) {
  if (before.equals(after)) return '';
  const a = PNG.sync.read(before);
  const b = PNG.sync.read(after);
  if (a.width !== b.width || a.height !== b.height) return `size ${a.width}×${a.height} → ${b.width}×${b.height}`;
  let count = 0;
  let left = a.width, top = a.height, right = 0, bottom = 0;
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      const offset = (y * a.width + x) * 4;
      if (a.data.readUInt32LE(offset) === b.data.readUInt32LE(offset)) continue;
      count++;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  return count ? `${count} pixels in bounds (${left}, ${top})–(${right}, ${bottom})` : '';
}

mkdirSync(out, { recursive: true });
const server = await startServer();
let browser;
let captures = 0;
let retried = 0;
const differences = [];
try {
  browser = await launch({ args: [
    '--hide-scrollbars', '--mute-audio', '--force-color-profile=srgb', '--disable-gpu',
    '--disable-lcd-text', '--disable-font-subpixel-positioning', '--font-render-hinting=none',
    '--disable-gpu-compositing', '--disable-oop-rasterization',
  ] });
  const api = await demoAccount(client(server.url), { today: time });
  const cookie = api.cookie.split('=')[1];
  const key = `day:${iso(time)}`;
  const day = (await api.get(key)).value;
  const running = {
    blockId: null, label: '', phase: 'focus', plannedMin: 25,
    startedAt: time.toISOString(), endsAt: new Date(+time + 25 * 60_000).toISOString(), pausedLeft: null,
  };

  for (const [name, path, ready] of cases) {
    await api.put(key, { ...day, focus: { ...day.focus, active: name === 'focus-running' ? running : null } });
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      for (const theme of ['light', 'dark']) {
        const file = `${name}-${width}-${theme}.png`;
        const shot = { name, path, ready, width, height, theme };
        let image = await capture(browser, server.url, cookie, shot);
        if (stage === 'after') {
          const baseline = readFileSync(join(out, `before-${file}`));
          let diff = difference(baseline, image);
          if (diff) retried++;
          // Fresh Windows renderer contexts can rasterize the same text differently.
          for (let retry = 0; diff && retry < 12; retry++) {
            image = await capture(browser, server.url, cookie, shot);
            diff = difference(baseline, image);
          }
          if (diff) differences.push(`${file}: ${diff}`);
        }
        writeFileSync(join(out, `${stage}-${file}`), image);
        captures++;
      }
    }
  }
} finally {
  await browser?.close();
  server.stop();
}

if (stage === 'before') console.log(`Saved ${captures} full-page baselines`);
else {
  console.log(`${captures - differences.length}/${captures} full-page screenshots pixel-identical`);
  console.log(`${retried} screenshots needed a fresh renderer context`);
  for (const diff of differences) console.error(diff);
  if (differences.length) process.exitCode = 1;
}
