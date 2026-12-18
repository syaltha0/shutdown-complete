import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount, iso, weekOf } from '../lib/demo.mjs';

const now = new Date();
const date = iso(now);
const week = weekOf(date);
const quarter = date.slice(0, 4) + '-Q' + (Math.floor(now.getMonth() / 3) + 1);
const board = '/project/interaction-project/interaction-board';
const screens = [
  '/', '/day/' + date, '/week/' + week, '/plan/' + week, '/review/' + week,
  '/month/' + date.slice(0, 7), '/quarter/' + quarter, '/year/' + date.slice(0, 4),
  '/agenda/' + date, '/focus', '/focus#s-focus', '/tasks', '/habits', '/metrics', '/countdown',
  '/search', '/templates', '/shutdown/' + date, '/boards', '/project/interaction-project',
  board, board + '/interaction-card', '/settings', '/settings/day', '/settings/focus',
  '/settings/account', '/settings/server',
];
const controls = [
  'button', 'a[href]', 'summary', 'input:not([type=hidden])', 'select', 'textarea', '[contenteditable=true]',
  '[role=button]', '[role=link]', '[role=menuitem]', '[role=menuitemcheckbox]', '[role=menuitemradio]',
  '[role=switch]', '[role=slider]', '[role=radio]', '[role=tab]', '.command-palette [role=option]',
].join(', ');
const shots = process.env.INTERACTION_SHOTS;
const problems = new Set();
const instantTransitions = ':root[data-motion] *, :root[data-motion] *::after { transition: none !important; }';

async function inspect(page, cdp, label, disabledButtonStyles) {
  await page.evaluate(() => {
    document.activeElement?.blur();
    for (const el of document.querySelectorAll('[data-interaction-index]')) delete el.dataset.interactionIndex;
  });
  const inventory = await page.evaluate(selector => {
    const root = document.querySelector('dialog:modal') ?? document.querySelector('.focus-panel[role=dialog]') ?? document;
    return [...root.querySelectorAll(selector)].filter(el =>
      !el.closest('[inert], [aria-hidden=true]') && !(el.closest('details:not([open])') && !el.closest('details:not([open]) > summary')) && el.checkVisibility({ contentVisibilityAuto: true }) && el.getClientRects().length && getComputedStyle(el).visibility === 'visible'
    ).map((el, index) => {
      el.dataset.interactionIndex = String(index);
      const css = getComputedStyle(el);
      const row = el.closest('.check-row, .history-field');
      return {
        description: el.localName + '.' + [...el.classList].join('.') + ' ' +
          (el.getAttribute('aria-label') ?? el.getAttribute('placeholder') ?? el.textContent.trim().slice(0, 70)),
        managedFocus: el.matches('.year-cell[tabindex="-1"], .command-palette [role=option]'),
        disabled: el.matches(':disabled, [aria-disabled=true]'),
        nativeDisabled: el.matches('button:disabled'),
        sharedButton: el.matches('button.btn'),
        style: [css.color, css.cursor, css.backgroundColor, css.opacity],
        border: css.borderColor,
        rowBorder: row && getComputedStyle(row).borderBottomColor,
        radio: el.matches('input[type=radio][name]') ? el.name : null,
      };
    });
  }, controls);
  assert.ok(inventory.length, label + ' has interactive controls');

  const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
  const ids = new Map();
  function collect(node) {
    const index = node.attributes?.indexOf('data-interaction-index') ?? -1;
    if (index >= 0) ids.set(node.backendNodeId, Number(node.attributes[index + 1]));
    node.children?.forEach(collect);
  }
  collect(root);
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  const names = new Map(nodes.filter(node => !node.ignored).map(node => [ids.get(node.backendDOMNodeId), node.name?.value]));
  const fail = (index, defect) => problems.add(label + ' ' + inventory[index].description + ' — ' + defect);
  const disabledStyles = new Set();
  inventory.forEach((item, index) => {
    if (!names.get(index)?.trim()) fail(index, 'missing accessible name');
    if (item.nativeDisabled) {
      const style = JSON.stringify(item.style);
      disabledStyles.add(style);
      if (item.sharedButton) disabledButtonStyles.set(style, label + ' ' + item.description);
    }
  });
  if (disabledStyles.size > 1) problems.add(label + ' inconsistent disabled button styles: ' + [...disabledStyles].join(' / '));

  const visited = new Set();
  let first;
  let previous;
  let wrapped = false;
  for (let step = 0; step <= inventory.length * 2 + 12; step++) {
    await page.keyboard.press('Tab');
    const active = await page.evaluate(() => {
      const el = document.activeElement;
      const index = el?.dataset.interactionIndex;
      if (index === undefined) return null;
      const css = getComputedStyle(el);
      const row = el.closest('.check-row, .history-field');
      return {
        index: Number(index), border: css.borderColor,
        hasBorder: [css.borderTopWidth, css.borderRightWidth, css.borderBottomWidth, css.borderLeftWidth].some(width => parseFloat(width) > 0),
        rowBorder: row && getComputedStyle(row).borderBottomColor,
        outline: [css, getComputedStyle(el, '::after'), getComputedStyle(el, '::-webkit-slider-thumb'),
          ...[el.closest('.set-action-row'), el.querySelector('.b-round')].filter(Boolean).map(node => getComputedStyle(node)),
        ].some(style => style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2 &&
          !['transparent', 'rgba(0, 0, 0, 0)'].includes(style.outlineColor)),
        shadow: css.boxShadow !== 'none',
        visible: el.matches(':focus-visible') && css.opacity !== '0',
      };
    });
    if (!active) { previous = undefined; continue; }
    const { index } = active;
    // Chromium tabs through the internal segments of a date/time field.
    if (index === previous) continue;
    previous = index;
    if (visited.has(index)) {
      wrapped = index === first;
      break;
    }
    first ??= index;
    visited.add(index);
    const item = inventory[index];
    if (!active.visible || !(active.outline || active.shadow || active.rowBorder !== item.rowBorder ||
      active.hasBorder && active.border !== item.border)) fail(index, 'missing visible keyboard focus');
  }
  if (!wrapped) problems.add(label + ' Tab did not complete a cycle');
  const reachedRadios = new Set([...visited].map(index => inventory[index].radio).filter(Boolean));
  inventory.forEach((item, index) => {
    if (!item.disabled && !item.managedFocus && !visited.has(index) && !reachedRadios.has(item.radio)) fail(index, 'unreachable by Tab');
  });
}

async function checkButtonStates(page, theme) {
  const submit = page.locator('.auth-form button[type=submit]');
  const state = () => submit.evaluate(el => {
    const css = getComputedStyle(el);
    return { background: css.backgroundColor, cursor: css.cursor, transform: css.transform };
  });
  assert.ok(await submit.isDisabled());
  const disabled = await state();
  const { x, y, width, height } = await submit.boundingBox();
  await page.mouse.move(x + width / 2, y + height / 2);
  assert.deepEqual(await state(), disabled, 'disabled sign-in button stays visually idle on hover');
  if (shots) await page.screenshot({ path: join(shots, theme + '-disabled.png') });
  await page.mouse.move(0, 0);
  const email = page.locator('.auth-form input[type=email]');
  await email.fill('audit@interaction.test');
  await page.locator('.auth-form input[type=password]').fill('Fixture value');
  assert.ok(await submit.isEnabled());
  const enabled = await state();
  await submit.hover();
  assert.notEqual((await state()).background, enabled.background, 'enabled button responds to hover');
  if (shots) await page.screenshot({ path: join(shots, theme + '-hover.png') });
  await page.mouse.down();
  assert.notEqual((await state()).transform, enabled.transform, 'enabled button responds to press');
  await page.mouse.move(0, 0);
  await page.mouse.up();
  await email.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  assert.ok(await email.evaluate(el => el.matches(':focus-visible')), 'keyboard reaches the sign-in field');
  if (shots) await page.screenshot({ path: join(shots, theme + '-focus.png') });
}

if (shots) await mkdir(shots, { recursive: true });
const server = await startServer();
let browser;
try {
  const api = await demoAccount(client(server.url), { today: now, history: 5 });
  const settings = (await api.get('settings')).value;
  await api.put('settings', {
    ...settings, setupDone: true, metrics: settings.metrics.map(metric => ({ ...metric, trackAsHabit: true })),
    countdowns: [{ id: 'exam', name: 'Research methods', date, time: null, kind: 'exam' }],
  });
  const inbox = (await api.get('inbox')).value;
  await api.put('inbox', { ...inbox, items: [
    { id: 'interaction-task', text: 'Review the manuscript', done: false, due: date },
    { id: 'interaction-task-2', text: 'Send the abstract', done: false },
  ] });
  await api.put('boards', { projects: [{
    id: 'interaction-project', name: 'Research', created: date, boards: [{
      id: 'interaction-board', name: 'Fieldwork', created: date, labels: [], lists: [{
        id: 'interaction-list', name: 'To do', cards: [{
          id: 'interaction-card', title: 'Prepare interview', description: 'Draft the opening question', labels: [], checklist: [], created: date,
        }],
      }],
    }],
  }] });
  const welcome = await demoAccount(client(server.url), { email: 'welcome@interaction.test', history: 0, tourDone: false });
  browser = await launch();
  for (const theme of ['light', 'dark']) {
    const disabledButtonStyles = new Map();
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', colorScheme: theme, timezoneId: 'Europe/Istanbul',
    });
    await context.addInitScript(theme => {
      localStorage.setItem('sc-theme', theme);
      localStorage.setItem('sc-motion', 'reduce');
    }, theme);
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    const audit = name => inspect(page, cdp, theme + ' ' + name, disabledButtonStyles);
    const visit = async (path, name = path) => {
      await page.goto('about:blank');
      await page.goto(server.url + path);
      await page.waitForLoadState('networkidle');
      assert.equal(await page.locator('html').getAttribute('data-theme'), theme, name);
      await page.addStyleTag({ content: instantTransitions });
      await audit(name);
      if (name === 'welcome') {
        await page.locator('#w-name').fill('Robin');
        await page.locator('.wtile').first().press('Space');
        const next = page.locator('.welcome-foot .btn.primary');
        await next.press('Enter');
        await page.locator('.hday').first().waitFor();
        await audit('welcome hours');
        await next.press('Enter');
        await page.locator('.wtile').first().waitFor();
        await audit('welcome metrics');
      } else if (path === '/') {
        await page.keyboard.press('Control+k');
        const palette = page.locator('.command-palette');
        await palette.waitFor();
        await audit('command palette');
        const query = palette.getByRole('combobox');
        const before = await query.getAttribute('aria-activedescendant');
        await query.press('ArrowDown');
        assert.notEqual(await query.getAttribute('aria-activedescendant'), before);
        await page.keyboard.press('Escape');
        await palette.waitFor({ state: 'hidden' });
      } else if (path === '/focus#s-focus') {
        await page.keyboard.press('Escape');
        await page.locator('.focus-panel[role=dialog]').waitFor({ state: 'hidden' });
        assert.ok(await page.locator('.focus-config-anchor > button').evaluate(el => el === document.activeElement));
      }
      if (path.startsWith('/review/')) {
        const ratios = await page.evaluate(() => {
          const rgb = value => value.match(/[\d.]+/g).slice(0, 3).map(Number);
          const lum = value => {
            const [r, g, b] = rgb(value).map(c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
          };
          const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
          const panel = getComputedStyle(document.querySelector('.wr-chart')).backgroundColor;
          const bar = [...document.querySelectorAll('.wr-cols i.pl, .wr-legend i.pl')].map(el => getComputedStyle(el).backgroundColor);
          const focused = getComputedStyle(document.querySelector('.wr-legend i.fo')).backgroundColor;
          return { bars: bar.map(c => ({ c, r: ratio(c, panel), chroma: Math.max(...rgb(c)) - Math.min(...rgb(c)), vsFocused: ratio(c, focused) })), n: bar.length };
        });
        assert.ok(ratios.n >= 2, 'planned bars and legend render');
        for (const b of ratios.bars) {
          assert.ok(b.r >= 3, theme + ' planned series contrast ' + b.r.toFixed(2) + ' >= 3:1 (' + b.c + ')');
          assert.equal(b.chroma, 0, theme + ' planned series stays neutral grey');
          assert.ok(b.vsFocused >= 1.2 || b.chroma === 0, 'planned series stays distinct from focused');
        }
        const day = page.locator('.wr-day').first();
        await day.focus();
        assert.notEqual(await day.evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)', theme + ' focused day link is visibly marked');
        if (shots) await page.screenshot({ path: join(shots, theme + '-review.png') });
      }
      if (path.startsWith('/year/')) {
        const day = page.locator('.year-cell[tabindex="0"]');
        const before = await day.getAttribute('href');
        await day.press(before.endsWith('-12-31') ? 'ArrowUp' : 'ArrowDown');
        assert.notEqual(await day.getAttribute('href'), before, 'year grid moves keyboard focus with the arrow keys');
        assert.ok(await day.evaluate(el => el === document.activeElement));
      }
      if (path.endsWith('/interaction-card')) {
        const description = page.getByRole('button', { name: 'Draft the opening question' });
        await description.press('Enter');
        await page.locator('#kc-desc').waitFor();
        await page.keyboard.press('Escape');
        assert.ok(await description.evaluate(el => el === document.activeElement), 'description editor restores the edit button');
      }
      if (path === '/tasks') {
        const grip = page.getByRole('button', { name: /^Move “Review the manuscript”/ });
        await grip.press('ArrowDown');
        assert.deepEqual(await page.locator('.tk-main .tk-title').allTextContents(), ['Send the abstract', 'Review the manuscript']);
      }
    };
    await visit('/login');
    await checkButtonStates(page, theme);
    await visit('/register');
    for (const [account, routes] of [[welcome, ['/']], [api, screens]]) {
      await context.addCookies([{ name: 'sc_session', value: account.cookie.split('=')[1], url: server.url }]);
      for (const path of routes) await visit(path, account === welcome ? 'welcome' : path);
    }
    await page.goto(server.url + '/day/' + date);
    const grip = page.getByRole('button', { name: /^Schedule “/ }).first();
    await grip.press('Enter');
    await page.locator('dialog.block-editor-sheet[open]').waitFor();
    await page.addStyleTag({ content: instantTransitions });
    await audit('block editor');
    await page.keyboard.press('Escape');
    assert.ok(await grip.evaluate(el => el === document.activeElement), 'block editor restores the grip');
    if (disabledButtonStyles.size > 1) {
      problems.add(theme + ' disabled shared buttons differ: ' + JSON.stringify([...disabledButtonStyles]));
    }
    await context.close();
  }
  if (problems.size) {
    console.error([...problems].join('\n'));
    assert.fail(problems.size + ' interaction checks failed');
  }
  console.log('PASS interaction states in light and dark at 1440×900');
} finally {
  await browser?.close();
  await server.stop();
}
