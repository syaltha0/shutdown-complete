// Inspect rendered controls in both languages at the supported narrow viewport.
import assert from 'node:assert/strict';
import { controls, tour } from './helpers/screen-tour.mjs';

const failures = [];
await tour({ width: 360, height: 740 }, ['en', 'tr'], async (page, route, lang) => {
  const problems = await page.evaluate(selector => {
    const issues = [];
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth) issues.push('page scrolls to ' + root.scrollWidth + 'px');
    for (const el of document.querySelectorAll(selector)) {
      if (el.matches(':disabled, [aria-disabled=true], [aria-hidden=true]') || el.closest('[inert], [aria-hidden=true]')) continue;
      const closed = el.closest('details:not([open])');
      if (closed && !closed.querySelector(':scope > summary')?.contains(el)) continue;
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height || style.visibility !== 'visible' || el.matches('.skip-link') || !el.matches('button, a[href], input, select, textarea, summary, [role=button], [role=link], [contenteditable=true]')) continue;
      const name = el.getAttribute('aria-label') || el.title || el.className || el.textContent.trim();
      // A native input may get its pointer area from an associated label.
      const targets = [rect, ...Array.from(el.labels ?? [], label => label.getBoundingClientRect())];
      // The tile link's stretched pseudo-element is the card's hit area.
      if (el.matches('.kb-tile-link') && getComputedStyle(el, '::after').position === 'absolute') {
        targets.push(el.closest('.kb-tile').getBoundingClientRect());
      }
      // Links in running prose share its line box.
      const proseLink = el.matches('a') && style.display === 'inline' && el.parentElement?.matches('p, .about');
      let clipped = rect.left < -1 || rect.right > innerWidth + 1;
      for (let parent = el.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
        const overflow = getComputedStyle(parent).overflowX;
        const bounds = parent.getBoundingClientRect();
        if (overflow === 'clip' || overflow === 'hidden') {
          if (rect.left < bounds.left - 1 || rect.right > bounds.right + 1) clipped = true;
        }
        // A horizontally scrolling calendar or board exposes its controls by scrolling.
        if (overflow === 'auto' || overflow === 'scroll') {
          if (rect.width <= parent.clientWidth && rect.left - bounds.left + parent.scrollLeft >= -1 &&
              rect.right - bounds.left + parent.scrollLeft <= parent.scrollWidth + 1) clipped = false;
          break;
        }
      }
      if (clipped) issues.push('clipped ' + name);
      if (!proseLink && !targets.some(r => r.width >= 23.99 && r.height >= 23.99)) {
        issues.push('target ' + name + ' ' + Math.round(rect.width) + 'x' + Math.round(rect.height));
      }
    }
    return [...new Set(issues)];
  }, controls);
  if (problems.length) failures.push(lang + ' ' + route + '\n  ' + problems.join('\n  '));
  else console.log('PASS', lang, route);
});
assert.equal(failures.length, 0, failures.join('\n'));
