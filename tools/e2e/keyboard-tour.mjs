import assert from 'node:assert/strict';
import { controls, tour } from './helpers/screen-tour.mjs';

const failures = [];
const roving = '[data-roving], [aria-describedby=year-heat-keys], [role=radiogroup] [role=radio]';
async function visit(page, route) {
  const problems = [];
  const total = await page.evaluate(selector => {
    window.tourStops = [...document.querySelectorAll(selector)].filter(el => {
      const closed = el.closest('details:not([open])');
      if (closed && !closed.querySelector(':scope > summary')?.contains(el)) return false;
      const style = getComputedStyle(el);
      return el.getClientRects().length && style.visibility === 'visible' && !el.matches(':disabled, input[type=radio]:not(:checked)') &&
        !el.closest('[inert], [aria-hidden=true]');
    });
    return window.tourStops.length;
  }, controls);
  const visited = new Set();
  const invisible = new Set();
  let wrapped = false;
  let repeated;
  let previous;
  let dateStops = 0;
  for (let i = 0; i <= total + 2; i++) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(() => {
      const el = document.activeElement;
      if (el === document.body) return { boundary: true };
      const id = window.tourStops.indexOf(el);
      const name = el.getAttribute('aria-label') || el.title || el.className || el.id || el.textContent.trim() || el.tagName;
      const rect = el.getBoundingClientRect();
      const nativeParts = el.matches('input[type=date], input[type=time], input[type=datetime-local]');
      const visible = rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth &&
        getComputedStyle(el).visibility === 'visible' && !el.closest('[inert]');
      let painted = visible && !el.closest('[aria-hidden=true]');
      const left = Math.max(0, rect.left);
      const right = Math.min(innerWidth, rect.right);
      const top = Math.max(0, rect.top);
      const bottom = Math.min(innerHeight, rect.bottom);
      const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
      if (hit && !(el.contains(hit) || hit.contains(el))) painted = false;
      for (let p = el; p && painted; p = p.parentElement) painted = Number(getComputedStyle(p).opacity) > 0;
      return { id, name, nativeParts, visible: painted && el.matches(':focus-visible') };
    });
    if (stop.boundary) {
      if (wrapped) break;
      wrapped = true;
      continue;
    }
    if (stop.id === previous && stop.nativeParts && dateStops++ < 5) continue;
    dateStops = 0;
    previous = stop.id;
    if (visited.has(stop.id) && stop.id !== -1) {
      if (stop.name === 'skip-link' || stop.id === 0) wrapped = true;
      if (!wrapped) repeated = stop.name;
      break;
    }
    visited.add(stop.id);
    if (!stop.visible) invisible.add(stop.name);
  }
  for (const name of invisible) problems.push('focus is hidden on ' + name);

  const missed = await page.evaluate(({ seen, roving }) => window.tourStops.flatMap((el, index) => {
    if (seen.includes(index) || !el.isConnected || !el.getClientRects().length || el.matches(roving) && el.tabIndex === -1) return [];
    const closed = el.closest('details:not([open])');
    if (closed && !closed.querySelector(':scope > summary')?.contains(el)) return [];
    if (el.tabIndex < 0 && !el.matches('button, a[href], input, select, textarea, summary, [role=button], [role=link]')) return [];
    return [el.getAttribute('aria-label') || el.title || el.className || el.id || el.textContent.trim() || el.tagName];
  }), { seen: [...visited], roving });
  if (missed.length) {
    if (!wrapped) problems.push(repeated ? 'Tab loops at ' + repeated : 'Tab never reached the end of the page');
    problems.push('unreachable ' + [...new Set(missed)].join(', '));
  }

  for (const trigger of await page.locator(':is(button[aria-haspopup=dialog], .day-actions-toggle, .kb-card):visible:enabled').all()) {
    const name = await trigger.getAttribute('aria-label') || await trigger.textContent();
    await trigger.focus();
    await page.keyboard.press('Enter');
    const overlay = page.locator('dialog[open], [popover]:popover-open, [role=dialog]:not([popover])').filter({ visible: true }).last();
    const inOverlay = await overlay.evaluate(el => el.contains(document.activeElement), undefined, { timeout: 4000 }).catch(() => false);
    if (!inOverlay) {
      problems.push('opening ' + name + ' leaves focus outside its dialog');
      await page.keyboard.press('Escape');
      break;
    }
    await page.keyboard.press('Tab');
    if (!await overlay.evaluate(el => el.contains(document.activeElement))) problems.push('Tab escapes the open ' + name + ' dialog');
    await page.keyboard.press('Escape');
    const restored = await trigger.evaluate(el => document.activeElement === el);
    if (!restored || await overlay.count()) {
      problems.push('Escape from ' + name + ' did not restore focus');
      break;
    }
  }
  const groupStop = page.locator(':is(' + roving + ')[tabindex="0"]:visible:enabled').first();
  if (await groupStop.count()) {
    await groupStop.focus();
    const original = await page.evaluateHandle(() => document.activeElement);
    let moved = false;
    const arrows = [];
    for (const [arrow, back] of [['ArrowRight', 'ArrowLeft'], ['ArrowLeft', 'ArrowRight'], ['ArrowDown', 'ArrowUp'], ['ArrowUp', 'ArrowDown']]) {
      await page.keyboard.press(arrow);
      const next = await original.evaluate((el, selector) => {
        const focus = document.activeElement;
        return { moved: el !== focus && focus.matches(selector), name: focus.getAttribute('aria-label') || focus.className };
      }, roving);
      arrows.push(arrow + ' ' + next.name);
      moved = next.moved;
      if (moved) {
        await page.keyboard.press(back);
        break;
      }
    }
    if (!moved) problems.push('arrow keys cannot move inside the group (' + arrows.join(', ') + ')');
    await original.dispose();
  }

  const label = page.viewportSize().width + 'px ' + route;
  if (problems.length) failures.push(label + '\n  ' + problems.join('\n  '));
  else console.log('PASS', label);
}
for (const [width, height] of [[1440, 900], [360, 740]]) {
  await tour({ width, height }, ['en'], visit);
}
assert.equal(failures.length, 0, failures.join('\n'));
