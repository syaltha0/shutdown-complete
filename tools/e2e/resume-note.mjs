// Resume note: early stop in Focus, Revise from now mid-block, Day grid sub-line, timer display, no field on break.
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';

const s = await startServer();
const api = await demoAccount(client(s.url), { lang: 'en' });
const b = await launch();
const c = await b.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
const p = await c.newPage();
const D = iso(new Date());
let passed = 0;
const check = (name, ok) => { if (!ok) throw Error(name); passed++; console.log('PASS ' + name); };
const doc = async () => (await api.get('day:' + D)).value;
const until = async (fn, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await p.waitForTimeout(150); } return false; };

try {
  // Seed today with a deep block and a later block with the same label
  const d0 = await doc();
  await api.put('day:' + D, {
    ...d0,
    columns: [{
      from: null,
      closedAt: null,
      blocks: [
        { id: 'b1', start: 540, end: 660, label: 'Draft chapter', note: '', kind: 'deep' },
        { id: 'b2', start: 720, end: 780, label: 'Draft chapter', note: '', kind: 'deep' },
      ],
    }],
    focus: { active: null, sessions: [] },
  });

  // 1. Focus: select block b1, start focus, stop early -> resume note field appears
  await p.goto(s.url + '/focus');
  await p.locator('.focus-setup').waitFor();
  // Select b1 via BlockChip
  await p.locator('.bp-chip').click();
  await p.locator('.bp-option', { hasText: 'Draft chapter' }).first().click();
  await p.locator('.focus-setup button[type="submit"]').click();
  await p.locator('.focus-stop').waitFor();
  await p.locator('.focus-stop').click();

  const noteInput = p.locator('input[data-resume-note]');
  await noteInput.waitFor();
  check('resume note field appears on early stop with expected placeholder', (await noteInput.getAttribute('placeholder')) === 'Where to pick up next time?');
  check('resume note input receives focus on early stop', await noteInput.evaluate((el) => document.activeElement === el));
  check('visible Save and Skip buttons are present', (await p.locator('[data-resume-note-save]').isVisible()) && (await p.locator('[data-resume-note-skip]').isVisible()));

  await noteInput.fill('Finish section 3 proof');
  await p.locator('[data-resume-note-save]').click();

  const saved = await until(async () => (await doc()).columns[0].blocks.some((x) => x.resumeNote === 'Finish section 3 proof'));
  check('resume note is saved on the block', !!saved);
  check('saved confirmation is shown after saving', await p.locator('[data-resume-note-status]').isVisible());

  // Shown at top of focus timer when block is selected
  await p.locator('[data-resume-note-display]').waitFor();
  check('resume note shown at top of focus timer', (await p.locator('[data-resume-note-display]').textContent())?.trim() === 'Finish section 3 proof');

  // Skip discards edits without overwriting the saved note
  await p.locator('.focus-setup button[type="submit"]').click();
  await p.locator('.focus-stop').waitFor();
  await p.locator('.focus-stop').click();
  await noteInput.waitFor();
  await noteInput.fill('Should be skipped');
  await p.locator('[data-resume-note-skip]').click();
  check('skip closes the prompt without overwriting the saved note', (await doc()).columns[0].blocks.some((x) => x.resumeNote === 'Finish section 3 proof'));

  // 2. Day grid: shown as muted sub-line under the block (and inherited by same-label block b2)
  await p.goto(s.url + '/day');
  await p.locator('.block .br').first().waitFor();
  const subTexts = await p.locator('.block .br').allTextContents();
  check('resume note shown as muted sub-line in Day grid', subTexts.some((t) => t.includes('Finish section 3 proof')));

  // 3. No note field during a break (KARARLAR.md:334)
  const d1 = await doc();
  await api.put('day:' + D, {
    ...d1,
    focus: {
      ...d1.focus,
      active: { phase: 'short', startedAt: new Date().toISOString(), plannedMin: 5, pausedLeft: null, blockId: 'b1', label: 'Draft chapter' },
    },
  });
  await p.goto(s.url + '/focus');
  await p.locator('.focus-stop').waitFor();
  check('no resume note input during a break', (await p.locator('input[data-resume-note]').count()) === 0);
  check('no resume note display during a break', (await p.locator('[data-resume-note-display]').count()) === 0);
  await p.locator('.focus-stop').click();
  await p.locator('.focus-setup').waitFor();
  check('stopping a break does not show resume note input', (await p.locator('input[data-resume-note]').count()) === 0);

  // 4. Clearing the field removes the resume note
  await p.locator('.bp-chip').click();
  await p.locator('.bp-option', { hasText: 'Draft chapter' }).first().click();
  await p.locator('.focus-setup button[type="submit"]').click();
  await p.locator('.focus-stop').waitFor();
  await p.locator('.focus-stop').click();
  await noteInput.waitFor();
  await noteInput.fill('');
  await noteInput.press('Enter');
  const cleared = await until(async () => !(await doc()).columns[0].blocks.some((x) => x.resumeNote));
  check('clearing the field removes resumeNote from the block', !!cleared);

  // 5. Revise from now while a block is under way
  await p.goto(s.url + '/day');
  await p.locator('[data-tour="revise"]').click();
  await p.locator('#rv-at').waitFor();
  await p.locator('#rv-at').selectOption('600');
  const rvNote = p.locator('#rv-resume');
  await rvNote.waitFor();
  await rvNote.fill('Pick up at lemma 2');
  await p.locator('dialog[open] button[type="submit"]').click();
  const revised = await until(async () => {
    const d = await doc();
    return d.columns.length >= 2 && d.columns[1].blocks.some((x) => x.resumeNote === 'Pick up at lemma 2');
  });
  check('Revise from now saves resume note on the block under way', !!revised);

  console.log(`ALL ${passed} PASSED`);
} finally {
  await b.close();
  await s.stop();
}
