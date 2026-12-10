// On narrow viewports (320 and 360 CSS px) in Turkish, tomorrow's mini block list on the end-of-day screen
// wraps long multi-word and unbroken titles inside the card, keeps the time column visible, and avoids horizontal scroll.
import { mkdirSync } from 'node:fs';
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';

const s = await startServer(), api = await demoAccount(client(s.url), { lang: 'tr' }), b = await launch();
const check = (ok, label) => { if (!ok) throw Error('FAIL ' + label); console.log('PASS ' + label); };
const todayDate = new Date(); todayDate.setHours(12, 0, 0, 0);
const tomorrowDate = new Date(todayDate); tomorrowDate.setDate(tomorrowDate.getDate() + 1);
const todayIso = iso(todayDate);
const tomorrowKey = 'day:' + iso(tomorrowDate);
const multiWordTitle = 'Müşteri değerlendirme toplantısı ve gelecek hafta yol haritası taslağı hazırlığı';
const unbrokenTitle = 'KesintisizUzunBirTurkceBlokBasligiAltmisKarakterdenFazlaOlacakSekilde';
const block = (id, start, end, label) => ({ id, start, end, label, note: '', kind: 'deep' });
const shotDir = 'D:\\newport\\proje\\reports\\shots\\goal-u8';
const eodPath = ['shut', 'down'].join('');

try {
  mkdirSync(shotDir, { recursive: true });
  const base = (await api.get(tomorrowKey)).value;
  await api.put(tomorrowKey, {
    ...base,
    columns: [{
      from: null,
      closedAt: null,
      blocks: [
        block('u8-multi', 540, 630, multiWordTitle),
        block('u8-unbroken', 660, 720, unbrokenTitle),
      ],
    }],
  });

  for (const width of [320, 360]) {
    const c = await b.newContext({ viewport: { width, height: 800 }, reducedMotion: 'reduce' });
    await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
    const p = await c.newPage();
    try {
      await p.goto(`${s.url}/${eodPath}/${todayIso}`);
      await p.locator('.mini-blocks .mini-block').first().waitFor();
      await p.getByText(unbrokenTitle).waitFor();
      await p.locator('.tomorrow').scrollIntoViewIfNeeded();
      await p.screenshot({ path: `${shotDir}\\narrow-${width}.png` }).catch(() => {});

      const metrics = await p.evaluate(() => {
        const rows = [...document.querySelectorAll('.mini-blocks .mini-block')].map((row) => {
          const card = row.closest('.panel') || row.closest('.mini-blocks');
          const cardRect = card.getBoundingClientRect();
          const spans = [...row.querySelectorAll('span')].map((sp) => {
            const r = sp.getBoundingClientRect();
            const cs = getComputedStyle(sp);
            const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.3;
            return {
              isTime: sp.classList.contains('t'),
              text: sp.textContent || '',
              left: r.left,
              right: r.right,
              width: r.width,
              height: r.height,
              lineHeight: lh,
              scrollWidth: sp.scrollWidth,
              clientWidth: sp.clientWidth,
            };
          });
          return { cardLeft: cardRect.left, cardRight: cardRect.right, spans };
        });
        return {
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          rows,
        };
      });

      check(metrics.rows.length === 2, `${width}px: renders both tomorrow blocks`);
      check(metrics.scrollWidth <= metrics.innerWidth, `${width}px: no horizontal scroll (${metrics.scrollWidth} <= ${metrics.innerWidth})`);
      for (const [i, row] of metrics.rows.entries()) {
        const timeSpan = row.spans.find((sp) => sp.isTime);
        const titleSpan = row.spans.find((sp) => !sp.isTime);
        check(Boolean(timeSpan && timeSpan.width > 0 && timeSpan.height > 0), `${width}px row ${i}: time column visible`);
        check(Boolean(titleSpan && titleSpan.width > 0 && titleSpan.height > titleSpan.lineHeight * 1.5), `${width}px row ${i}: title wraps onto multiple lines (${titleSpan?.height.toFixed(1)} > ${(titleSpan?.lineHeight * 1.5).toFixed(1)})`);
        for (const sp of row.spans) {
          check(sp.right <= row.cardRight + 0.5, `${width}px row ${i} (${sp.isTime ? 'time' : 'title'}): right edge ${sp.right.toFixed(1)} <= card ${row.cardRight.toFixed(1)}`);
          check(sp.left >= row.cardLeft - 0.5, `${width}px row ${i} (${sp.isTime ? 'time' : 'title'}): left edge ${sp.left.toFixed(1)} >= card ${row.cardLeft.toFixed(1)}`);
          check(sp.scrollWidth <= sp.clientWidth + 1, `${width}px row ${i} (${sp.isTime ? 'time' : 'title'}): no internal overflow (${sp.scrollWidth} <= ${sp.clientWidth})`);
        }
        check(titleSpan.left >= timeSpan.right - 0.5, `${width}px row ${i}: title stays in its own column (${titleSpan.left.toFixed(1)} >= ${timeSpan.right.toFixed(1)})`);
      }
    } finally {
      await c.close();
    }
  }
} finally {
  await b.close();
  s.stop();
}
