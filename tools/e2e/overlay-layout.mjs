// Verifies overlay layout fixes: popover fitting inside viewport, tour controls pinned with long Turkish text,
// task templates sheet action visibility on phone, and consistent Cancel-before-commit footer button order.
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';

const s = await startServer(), api = await demoAccount(client(s.url), { lang: 'en' }), b = await launch();
const check = (ok, label) => { if (!ok) throw Error('FAIL ' + label); console.log('PASS ' + label); };

async function makePage(viewport, lang = 'en') {
  const settings = (await api.get('settings')).value;
  await api.put('settings', { ...settings, lang, tourDone: true });
  const c = await b.newContext({ viewport, reducedMotion: 'reduce' });
  await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
  return { c, p: await c.newPage() };
}

try {
  // the list's tools come with the first task
  await api.put('inbox', { items: [{ id: 'first', text: 'First task', done: false, created: '2026-01-01T09:00:00.000Z' }] });
  // 1. Popover fitting at 1366x768 and 390x844
  for (const vp of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
    const { c, p } = await makePage(vp, 'en');
    await p.goto(`${s.url}/tasks`);
    const toolsBtn = p.locator('details.tk-tools > summary').first();
    await toolsBtn.waitFor();
    await toolsBtn.click();
    const pop = p.locator('.overlay-pop:popover-open, .overlay-pop[role="dialog"]').first();
    await pop.waitFor();
    const rect = await pop.evaluate(el => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    });
    check(
      rect.left >= 0 && rect.top >= 0 && rect.right <= vp.width + 1 && rect.bottom <= vp.height + 1 && rect.width >= 160,
      `popover fits inside ${vp.width}x${vp.height} viewport and is >=160px wide (${Math.round(rect.width)}px)`
    );
    await c.close();
  }

  // 2. Tour card keeps controls visible when Turkish content grows at a short viewport
  {
    const settings = (await api.get('settings')).value;
    await api.put('settings', { ...settings, lang: 'tr', setupDone: true, tourDone: false });
    const vp = { width: 390, height: 520 };
    const c = await b.newContext({ viewport: vp, reducedMotion: 'reduce' });
    await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
    const p = await c.newPage();
    await p.goto(`${s.url}/day/${iso(new Date())}`);
    const card = p.locator('.tour-card');
    await card.waitFor();
    await card.evaluate(el => {
      const para = el.querySelector('.overlay-body p');
      if (para) para.textContent = 'Bu uzun Türkçe açıklama metni tur kartının içeriği büyüdüğünde düğmelerin görünür kalmasını test eder. '.repeat(12);
    });
    await p.waitForTimeout(100);
    const btnRects = await card.locator('.tour-foot button').evaluateAll(els =>
      els.map(el => {
        const r = el.getBoundingClientRect();
        return { text: el.textContent?.trim(), top: r.top, bottom: r.bottom, left: r.left, right: r.right };
      })
    );
    check(
      btnRects.length >= 2 && btnRects.every(r => r.top >= 0 && r.bottom <= vp.height + 1 && r.left >= 0 && r.right <= vp.width + 1),
      `tour footer buttons stay inside ${vp.width}x${vp.height} viewport with long Turkish text`
    );
    await c.close();
  }

  // 3. Task templates sheet at 390x844 with simulated on-screen keyboard height
  {
    const inboxDoc = (await api.get('inbox')).value ?? {};
    const longItems = Array.from({ length: 24 }, (_, i) => ({ text: `Template checklist step ${i + 1}`, estimate: 15 }));
    await api.put('inbox', {
      items: [],
      ...inboxDoc,
      templates: [{ id: 'tpl-long', name: 'Long checklist', items: longItems }],
    });
    const { c, p } = await makePage({ width: 390, height: 844 }, 'en');
    await p.goto(`${s.url}/tasks`);
    const tplBtn = p.getByRole('button', { name: /Templates/i }).first();
    await tplBtn.waitFor();
    await tplBtn.click();
    const dlg = p.locator('dialog.tk-template-dialog.overlay-surface[open]').first();
    await dlg.waitFor();
    const kbHeight = 420;
    const metrics = await dlg.evaluate((el, vh) => {
      el.style.setProperty('--overlay-viewport-height', `${vh}px`);
      el.style.setProperty('--overlay-viewport-top', '0px');
      el.style.setProperty('--overlay-viewport-bottom', `${window.innerHeight - vh}px`);
      const body = el.querySelector('.overlay-body');
      const footerBtns = Array.from(el.querySelectorAll('.overlay-footer button')).map(btn => {
        const r = btn.getBoundingClientRect();
        return { text: btn.textContent?.trim() ?? '', primary: btn.classList.contains('primary'), top: r.top, bottom: r.bottom };
      });
      return {
        bodyScrolls: !!body && body.scrollHeight > body.clientHeight,
        footerBtns,
      };
    }, kbHeight);
    check(
      metrics.bodyScrolls && metrics.footerBtns.length >= 2 && metrics.footerBtns.every(r => r.top >= 0 && r.bottom <= kbHeight + 1),
      `task templates sheet body scrolls internally and footer stays inside ${kbHeight}px visual viewport at 390x844 (${JSON.stringify(metrics)})`
    );
    check(
      !metrics.footerBtns[0].primary && metrics.footerBtns[metrics.footerBtns.length - 1].primary,
      'task templates sheet footer puts Cancel before primary action'
    );
    await c.close();
  }

  // 4. Footer button order in 3 dialogs (Cancel before primary affirmative)
  {
    const { c, p } = await makePage({ width: 1366, height: 768 }, 'en');
    const todayIso = iso(new Date());
    await p.goto(`${s.url}/day/${todayIso}`);

    // Dialog 1: Day Templates
    await p.getByRole('button', { name: 'Templates', exact: true }).click();
    await p.locator('dialog[open] .overlay-footer').waitFor();
    const d1 = await p.locator('dialog[open] .overlay-footer button').evaluateAll(els =>
      els.map(el => ({ text: el.textContent?.trim() ?? '', primary: el.classList.contains('primary') }))
    );
    check(d1.length >= 2 && !d1[0].primary && d1[d1.length - 1].primary, 'Day Templates footer puts Cancel before primary');
    await p.keyboard.press('Escape');

    // Dialog 2: Add block
    await p.locator('.day-actions-list button').first().click();
    await p.locator('dialog[open] .overlay-footer').waitFor();
    const d2 = await p.locator('dialog[open] .overlay-footer button').evaluateAll(els =>
      els.map(el => ({ text: el.textContent?.trim() ?? '', primary: el.classList.contains('primary') }))
    );
    check(d2.length >= 2 && !d2[0].primary && d2[d2.length - 1].primary, 'Add Block footer puts Cancel before primary');
    await p.keyboard.press('Escape');

    // Dialog 3: Revise today's schedule
    await p.locator('.day-actions-list button').nth(1).click();
    await p.locator('dialog[open] .overlay-footer').waitFor();
    const d3 = await p.locator('dialog[open] .overlay-footer button').evaluateAll(els =>
      els.map(el => ({ text: el.textContent?.trim() ?? '', primary: el.classList.contains('primary') }))
    );
    check(d3.length >= 2 && !d3[0].primary && d3[d3.length - 1].primary, 'Revise Schedule footer puts Cancel before primary');
    await c.close();
  }
} finally {
  await b.close();
  s.stop();
}
