// End-to-end checks of the "When you focus" chart on the Metrics screen.
//   npm run build && node tools/e2e/focus-hours.mjs
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';

const results = [];
const check = (name, ok, extra = '') => {
  results.push(!!ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  ${extra}` : ''}`);
};

const srv = await startServer();
const now = process.env.E2E_DATE ? new Date(`${process.env.E2E_DATE}T12:00:00`) : new Date();
now.setHours(12, 0, 0, 0);
const api = await demoAccount(client(srv.url), { lang: 'en', today: now });

const localIso = (dateObj, hour, minute = 0) => {
  const d = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate(), hour, minute, 0, 0);
  return d.toISOString();
};

const browser = await launch();
const cookie = [{ name: 'sc_session', value: api.cookie.split('=')[1], url: srv.url }];
const open = async (opts) => {
  const ctx = await browser.newContext({ locale: 'en-GB', reducedMotion: 'reduce', ...opts });
  await ctx.addCookies(cookie);
  const page = await ctx.newPage();
  await page.clock.install({ time: now });
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.goto(`${srv.url}/metrics`);
  await page.locator('.kpis').waitFor();
  await page.waitForTimeout(800);
  return { ctx, page };
};

try {
  // 1. Clear demo focus sessions in the 28-day window so we can verify the <10 sessions hidden rule
  for (let offset = 0; offset < 28; offset++) {
    const d = new Date(now);
    d.setDate(d.getDate() - offset);
    const key = `day:${iso(d)}`;
    const existing = (await api.get(key)).value;
    if (existing?.focus?.sessions?.length) {
      await api.put(key, { ...existing, focus: { ...existing.focus, sessions: [] } });
    }
  }
  const before = await open({ viewport: { width: 1440, height: 900 } });
  check('hidden with fewer than 10 timer sessions', (await before.page.locator('#fh-h').count()) === 0);
  await before.ctx.close();

  // 2. Seed 12 timer sessions across the last 6 days (9:00, 10:00, and 14:00) + 1 manual session at 18:00
  const template = (await api.get(`day:${iso(now)}`)).value;
  for (let offset = 0; offset < 6; offset++) {
    const d = new Date(now);
    d.setDate(d.getDate() - offset);
    const key = `day:${iso(d)}`;
    const existing = (await api.get(key)).value ?? template;
    const prevSessions = existing.focus?.sessions ?? [];
    const added = [
      {
        id: `fh-a-${offset}`,
        blockId: null,
        label: 'Deep work',
        kind: 'deep',
        start: localIso(d, 9, 0),
        end: localIso(d, 9, 45),
        minutes: 45,
      },
      {
        id: `fh-b-${offset}`,
        blockId: null,
        label: 'Deep work',
        kind: 'deep',
        start: localIso(d, 10, 0),
        end: localIso(d, 10, 45),
        minutes: 45,
      },
    ];
    if (offset === 0) {
      added.push(
        {
          id: 'fh-c-0',
          blockId: null,
          label: 'Shallow',
          kind: 'shallow',
          start: localIso(d, 14, 0),
          end: localIso(d, 14, 25),
          minutes: 25,
        },
        {
          id: 'fh-manual-0',
          source: 'manual',
          blockId: null,
          label: 'Manual log',
          kind: 'deep',
          start: localIso(d, 18, 0),
          end: localIso(d, 19, 0),
          minutes: 60,
        },
      );
    }
    await api.put(key, {
      ...existing,
      focus: { active: existing.focus?.active ?? null, ...(existing.focus ?? {}), sessions: [...prevSessions, ...added] },
    });
  }

  // 3. Verify chart renders on desktop
  const desk = await open({ viewport: { width: 1440, height: 900 } });
  const heading = await desk.page.locator('#fh-h').textContent();
  check('shows "When you focus" heading', heading === 'When you focus', String(heading));
  const peak = await desk.page.locator('.fh-peak').textContent();
  check('names the 9:00 to 11:00 peak window', /9:00/.test(peak) && /11:00/.test(peak), String(peak));
  const hours = await desk.page.locator('.fh-hour').allTextContents();
  check('renders bars for active timer hours only (excludes manual 18:00)', hours.includes('09:00') && hours.includes('10:00') && hours.includes('14:00') && !hours.includes('18:00'), hours.join(', '));
  const deskOverflow = await desk.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('no sideways scroll on desktop', deskOverflow <= 0, String(deskOverflow));
  await desk.ctx.close();

  // 4. Verify phone layout
  const ph = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  check('visible on phone viewport', (await ph.page.locator('#fh-h').isVisible()));
  const phOverflow = await ph.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('no sideways scroll on phone', phOverflow <= 0, String(phOverflow));
  await ph.ctx.close();
} finally {
  await browser.close();
  await srv.stop();
}

if (results.some((r) => !r)) process.exit(1);
