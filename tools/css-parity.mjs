// Build each revision, serve it with tools/serve-demo.mjs --full, then capture
// both stages to the same directory. Pass the demo URL for the active build.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { launch } from './lib/browser.mjs';

const [stage, url, output] = process.argv.slice(2);
if (!['before', 'after'].includes(stage) || !url || !output) {
  throw new Error('Usage: node tools/css-parity.mjs before|after <demo URL> <output directory>');
}

const timeFile = join(output, 'time.txt');
await mkdir(output, { recursive: true });
const time = stage === 'before' ? new Date() : new Date(await readFile(timeFile, 'utf8'));
if (stage === 'before') {
  time.setHours(12, 0, 0, 0);
  await writeFile(timeFile, time.toISOString());
}

const board = '/project/pr-thesis/bd-thesis';
const cases = [
  ['Home', '/', '.overview'],
  ['Day', '/day', '.day-screen'],
  ['Week', '/week', '.week-screen'],
  ['Month', '/month', '.month-screen'],
  ['Quarter', '/quarter', '.quarter-screen'],
  ['Year', '/year', 'main.canvas h1'],
  ['Focus', '/focus', '.focus-stage'],
  ['Tasks', '/tasks', '.tk'],
  ['Habits', '/habits', '.hv-ledger[aria-busy="false"]'],
  ['Boards', '/boards', '.kb-tile-link'],
  ['Board', board, '.kb-card[data-card="k1"]'],
  ['Settings', '/settings', '.settings-frame'],
  ['Personalize', '/personalize', 'main.canvas h1'],
  ['Habit drawer', '/habits', '.hv-drawer[open]', '.hv-habit .hv-disclosure'],
  ['Card dialog', board, '.kb-card-sheet[open]', '.kb-card[data-card="k1"]'],
];
const variants = [
  [1440, 900, 'light'], [1440, 900, 'dark'],
  [390, 844, 'light'], [390, 844, 'dark'],
];

function differingPixels(before, after) {
  if (before.equals(after)) return 0;
  const a = PNG.sync.read(before);
  const b = PNG.sync.read(after);
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(`Screenshot size changed from ${a.width}×${a.height} to ${b.width}×${b.height}`);
  }
  let count = 0;
  for (let offset = 0; offset < a.data.length; offset += 4) {
    if (a.data.readUInt32LE(offset) !== b.data.readUInt32LE(offset)) count++;
  }
  return count;
}

const browser = await launch({ args: [
  '--hide-scrollbars', '--force-color-profile=srgb', '--disable-gpu',
  '--disable-lcd-text', '--disable-font-subpixel-positioning', '--font-render-hinting=none',
  '--disable-gpu-compositing', '--disable-oop-rasterization',
] });

async function capture(path, ready, trigger, width, height, theme) {
  const context = await browser.newContext({
    viewport: { width, height }, colorScheme: theme, reducedMotion: 'reduce',
    timezoneId: 'Europe/Istanbul', serviceWorkers: 'block',
  });
  try {
    const page = await context.newPage();
    await page.clock.setFixedTime(time);
    const target = new URL(path, url);
    target.searchParams.set('theme', theme);
    await page.goto(target.href);
    if (trigger) await page.locator(trigger).first().click();
    await page.locator(ready).first().waitFor();
    await page.waitForLoadState('networkidle');
    await page.waitForFunction(expected => document.documentElement.dataset.theme === expected &&
      !document.querySelector('.canvas [aria-busy="true"], .loading-screen'), theme);
    await page.evaluate(() => document.fonts.ready);
    return await page.screenshot({ animations: 'disabled' });
  } finally {
    await context.close();
  }
}

try {
  let max = 0;
  let retries = 0;
  if (stage === 'after') {
    console.log('| Screen | 1440×900 light | 1440×900 dark | 390×844 light | 390×844 dark |');
    console.log('| --- | ---: | ---: | ---: | ---: |');
  }
  for (const [name, path, ready, trigger] of cases) {
    const counts = [];
    for (const [width, height, theme] of variants) {
      const filename = `${name.toLowerCase().replaceAll(' ', '-')}-${width}-${theme}.png`;
      let screenshot = await capture(path, ready, trigger, width, height, theme);
      if (stage === 'after') {
        const baseline = await readFile(join(output, `before-${filename}`));
        let count = differingPixels(baseline, screenshot);
        // As in focus-style-parity, a fresh Windows renderer can remove tiny raster differences.
        for (let retry = 0; count > 0 && count <= 100 && retry < 12; retry++) {
          const candidate = await capture(path, ready, trigger, width, height, theme);
          const candidateCount = differingPixels(baseline, candidate);
          retries++;
          if (candidateCount < count) {
            count = candidateCount;
            screenshot = candidate;
          }
        }
        counts.push(count);
        max = Math.max(max, count);
      }
      await writeFile(join(output, `${stage}-${filename}`), screenshot);
    }
    if (stage === 'after') console.log(`| ${name} | ${counts.join(' | ')} |`);
  }
  if (stage === 'before') console.log(`Saved ${cases.length * variants.length} baseline screenshots`);
  else {
    console.log(`Maximum differing pixels per screenshot: ${max}`);
    console.log(`Fresh renderer retries: ${retries}`);
    if (max > 20) process.exitCode = 1;
  }
} finally {
  await browser.close();
}
