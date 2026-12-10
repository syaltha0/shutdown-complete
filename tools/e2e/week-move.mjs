// A future block moves to another day of the week from its pop-over, keeps its identity, and undo puts it back.
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso, weekOf } from '../lib/demo.mjs';

const s = await startServer(), api = await demoAccount(client(s.url), { lang: 'en' }), b = await launch();
const c = await b.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
const p = await c.newPage();
const check = (ok, label) => { if (!ok) throw Error('FAIL ' + label); console.log('PASS ' + label); };
const at = (n) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return iso(d); };
// next week, so every day of it is in the future
const week = weekOf(at(7));
const monday = (() => { const d = new Date(`${at(7)}T12:00:00`); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d); })();
const wednesday = (() => { const d = new Date(`${monday}T12:00:00`); d.setDate(d.getDate() + 2); return iso(d); })();
const blocksOf = async (date) => ((await api.get('day:' + date)).value?.columns?.at(-1)?.blocks ?? []);
const putDay = async (date, blocks) => {
  const cur = (await api.get('day:' + date)).value ?? {};
  await api.put('day:' + date, { ...cur, columns: [{ from: null, closedAt: null, blocks }] });
};

try {
  await putDay(monday, [{ id: 'mv-1', start: 600, end: 690, label: 'Move me', note: 'keep', kind: 'deep', subject: 'Thesis' }]);
  await putDay(wednesday, []);
  await p.goto(`${s.url}/week/${week}`);
  const block = p.getByRole('button', { name: /^Move me,/ });
  await block.waitFor();
  await block.click();
  const pop = p.locator('[data-testid=week-block-pop]');
  await pop.waitFor();
  await pop.locator(`[data-move-to="${wednesday}"]`).click();
  await p.locator('[data-testid=week-cal-notice]').waitFor();
  await p.waitForTimeout(1200);
  const moved = (await blocksOf(wednesday)).find((x) => x.id === 'mv-1');
  check(!!moved && (await blocksOf(monday)).length === 0, 'the block left Monday and arrived on Wednesday');
  check(moved.start === 600 && moved.label === 'Move me' && moved.note === 'keep' && moved.subject === 'Thesis' && moved.kind === 'deep', 'it keeps its time, label, note, subject and kind');

  // Simulate a second client adding an unrelated block on each day before undo
  await putDay(monday, [{ id: 'conc-mon', start: 780, end: 840, label: 'Concurrent Mon', note: '', kind: 'shallow' }]);
  await putDay(wednesday, [moved, { id: 'conc-wed', start: 780, end: 840, label: 'Concurrent Wed', note: '', kind: 'shallow' }]);

  await p.locator('[data-testid=week-cal-undo]').click();
  await p.waitForTimeout(1200);
  const monAfter = await blocksOf(monday);
  const wedAfter = await blocksOf(wednesday);
  check(monAfter.some((x) => x.id === 'mv-1') && !wedAfter.some((x) => x.id === 'mv-1'), 'undo puts it back on Monday');
  check(monAfter.some((x) => x.id === 'conc-mon') && wedAfter.some((x) => x.id === 'conc-wed'), 'concurrent blocks on both days survive undo');

  // a block of the current week's past or today offers no move
  const today = at(0);
  await putDay(today, [{ id: 'mv-today', start: 1300, end: 1350, label: 'Today block', note: '', kind: 'shallow' }]);
  await p.goto(`${s.url}/week/${weekOf(today)}`);
  const todays = p.getByRole('button', { name: /^Today block,/ });
  await todays.waitFor();
  await todays.click();
  await p.locator('[data-testid=week-block-pop]').waitFor();
  check(await p.locator('[data-testid=week-block-pop] [data-move-to]').count() === 0, "today's block offers no move to another day");
} finally { await b.close(); s.stop(); }
