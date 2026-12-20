// npm run build && node tools/e2e/grades.mjs [--shots]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { launch } from '../lib/browser.mjs';
import { demoAccount, iso } from '../lib/demo.mjs';
import { client, startServer } from '../lib/server.mjs';

const screenshotDir = process.argv.includes('--shots') ? resolve('reports/shots/grades') : null;
const server = await startServer();
let browser;

try {
  const api = await demoAccount(client(server.url), { history: 0 });
  const settings = (await api.get('settings')).value;
  const enabled = { ...settings, features: { ...settings.features, grades: true } };
  await api.put('settings', enabled);
  browser = await launch();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 }, locale: 'en-GB', colorScheme: 'light',
    reducedMotion: 'reduce', hasTouch: true,
  });
  await context.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const url = `${server.url}/grades`;
  const screen = page.locator('.grades-page');
  const button = name => screen.getByRole('button', { name, exact: true });
  const field = name => screen.getByRole('textbox', { name, exact: true });
  const courseCard = name => screen.getByRole('button', { name: new RegExp(`^${name} Current average`) });
  const text = value => screen.getByText(value, { exact: true }).waitFor();
  const fill = async (name, value) => {
    const input = field(name);
    await input.fill(value);
    await input.press('Tab');
  };
  const saved = async predicate => {
    for (let attempt = 0; attempt < 40; attempt++) {
      const { value } = await api.get('courses');
      if (value && predicate(value)) return value;
      await delay(100);
    }
    assert.fail('Timed out waiting for the grades document to save');
  };
  const checkFit = async (root = screen) => {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(await root.evaluate(element => [...element.querySelectorAll('input, button, progress')]
      .filter(element => {
        const bounds = element.getBoundingClientRect();
        return bounds.width && (bounds.left < 0 || bounds.right > innerWidth);
      }).map(element => element.outerHTML)), []);
  };
  const capture = async (state, root = screen) => {
    if (!screenshotDir) return;
    mkdirSync(screenshotDir, { recursive: true });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 && state === 'one-course' ? 1740 : 900 });
      for (const colorScheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme });
        await page.waitForFunction(theme => document.documentElement.dataset.theme === theme, colorScheme);
        await page.evaluate(async () => { await document.fonts.ready; window.scrollTo(0, 0); });
        await checkFit(root);
        await page.screenshot({ path: resolve(screenshotDir, `${state}-${colorScheme}-${width}.png`), fullPage: true });
      }
    }
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 1440, height: 900 });
  };

  await page.goto(url);
  await screen.getByRole('heading', { name: 'Grades', level: 1 }).waitFor();
  await button('Add your first course').waitFor();
  await capture('empty');
  await button('Add your first course').click();
  await fill('Course name', 'Calculus');
  await fill('Credits', '4');
  await fill('Target', '85');
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const assessmentDate = iso(tomorrow);
  for (const [index, name, weight, score] of [[1, 'Quiz', '20', '85,5'], [2, 'Midterm', '30', '80'], [3, 'Final exam', '50']]) {
    await button('Add assessment').click();
    await fill(`Assessment · ${index}`, name);
    await fill(`Weight (%) · ${index}`, weight);
    if (score) await fill(`Score · ${index}`, score);
  }
  await screen.getByLabel('Date · 3', { exact: true }).fill(assessmentDate);
  await text('Need 87.8 on the rest');
  assert.equal(await screen.locator('.grades-course-result strong').textContent(), '82.2');
  assert.equal(await screen.locator('.grades-overall dd').textContent(), '82.2');
  assert.equal(await screen.locator('.grades-course-meta progress').getAttribute('value'), '50');
  assert.equal(await screen.locator('.grades-summary time').getAttribute('datetime'), assessmentDate);
  await fill('If I average this on the rest', '87,8');
  await text('Projected final grade: 85');
  console.log('PASS  add course and three assessments, comma decimal, weighted averages, target, projection and next date');

  const recorded = await saved(value => value.courses[0]?.parts[2]?.date === assessmentDate);
  assert.equal(recorded.courses[0].parts[0].score, 85.5);
  assert.equal(recorded.courses[0].target, 85);
  await page.reload();
  await text('Need 87.8 on the rest');
  await courseCard('Calculus').click();
  assert.equal(await field('Score · 1').inputValue(), '85.5');
  assert.equal(await field('Target').inputValue(), '85');
  assert.equal(await field('Score · 3').inputValue(), '');
  await page.setViewportSize({ width: 360, height: 800 });
  await checkFit();
  assert.ok((await field('Score · 1').boundingBox()).height >= 44);
  console.log('PASS  reload preserves grades and target, expanded editor fits at 360px with touch controls');
  await fill('If I average this on the rest', '87,8');
  await capture('one-course');

  const extra = [
    { id: 'design', name: 'Design history', credits: 3, target: 82, parts: [
      { id: 'essay', name: 'Essay', weight: 60, score: 92 }, { id: 'exam', name: 'Exam', weight: 40 },
    ] },
    { id: 'stats', name: 'Statistics', credits: 5, target: 95, parts: [
      { id: 'lab', name: 'Lab', weight: 75, score: 83 }, { id: 'exam', name: 'Exam', weight: 25 },
    ] },
  ];
  await api.put('courses', { ...recorded, courses: [...recorded.courses, ...extra] });
  await page.reload();
  await text('Design history');
  await text('Target is out of reach');
  await capture('several-courses');

  await button('4.0').click();
  await text('Target 3.4');
  await saved(value => value.scale.max === 4);
  await button('Custom').click();
  await fill('Maximum', '20');
  await text('Target 17');
  await button('0–100').click();
  await text('Target 85');
  await courseCard('Statistics').click();
  await fill('Weight (%) · 2', '15');
  await text('Weights add up to 90%. Aim for 100%.');
  await button('Archive').click();
  const archives = screen.getByRole('region', { name: 'Archived courses' });
  await archives.waitFor();
  assert.equal(await screen.locator('.grades-overall dd').textContent(), '86.4');
  await archives.getByRole('button', { name: /^Statistics Current average/ }).click();
  await button('Restore').click();
  await archives.waitFor({ state: 'hidden' });
  await saved(value => value.scale.kind === 'percent' && !value.courses[2]?.archived && value.courses[2]?.parts[1].weight === 15);
  await checkFit();
  console.log('PASS  scale conversion, weight warning, archive and restore');

  await courseCard('Calculus').click();
  await button('Delete course').click();
  const dialog = page.getByRole('dialog', { name: 'Delete this course?' });
  await dialog.waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await button('Delete course').evaluate(element => element === document.activeElement), true);
  assert.equal((await api.get('courses')).value.courses.length, 3);
  await button('Delete course').click();
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await saved(value => value.courses.length === 2);
  assert.equal(await courseCard('Calculus').count(), 0);
  console.log('PASS  delete requires confirmation, Escape restores focus, confirmation saves deletion');

  await api.put('settings', { ...enabled, lang: 'tr' });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.reload();
  await screen.getByRole('heading', { name: 'Ders notları', level: 1 }).waitFor();
  await button('Ders ekle').waitFor();
  await text('Genel ortalama');
  await text('Kalan değerlendirmelerden ortalama en az 67 alman gerek');
  await screen.getByRole('button', { name: /^Design history Güncel ortalama/ }).click();
  await field('Not · 1').waitFor();
  await checkFit();
  console.log('PASS  Turkish labels, target guidance and expanded editor at 360px');

  const date = '2026-12-19';
  const exam = {
    id: 'physics-final', name: 'Physics final', subject: 'Physics', date,
    topics: ['Forces'], daily: 30, session: 30, days: [0, 1, 2, 3, 4, 5, 6], from: 600, to: 950, review: 0,
  };
  const plannerSettings = {
    ...enabled, lang: 'en', features: { ...enabled.features, countdown: true, exams: true, longTerm: true },
  };
  const plannerGrades = {
    scale: { kind: 'percent', max: 100 },
    courses: [{ id: 'chemistry', name: 'Chemistry', parts: [
      { id: 'final', name: 'Final', date, weight: 60 },
      { id: 'lab', name: 'Lab', date: '2026-12-13', weight: 20 },
      { id: 'quiz', name: 'Quiz', date: '2026-12-12', weight: 10 },
      { id: 'report', name: 'Report', date: '2026-12-11', weight: 10 },
      { id: 'old', name: 'Old report', date: '2026-11-29', weight: 0 },
    ] }],
  };
  await api.put('settings', plannerSettings);
  await api.put('courses', plannerGrades);
  await page.clock.setFixedTime(new Date('2026-12-14T12:00:00'));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(server.url);
  const ahead = page.locator('.b-ahead');
  const todayCard = page.locator('.b-today');
  const chemistry = ahead.getByRole('link', { name: /Chemistry · Final/ });
  await chemistry.waitFor();
  assert.equal(await chemistry.count(), 1);
  assert.equal(await chemistry.getAttribute('href'), '/grades?course=chemistry');
  await chemistry.click();
  await field('Score · 1').waitFor();
  await page.goto(`${url}?course=chemistry&part=lab`);
  await field('Score · 2').waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Score · 2');
  console.log('PASS  a dated assessment appears in Ahead and opens its course, with optional score focus');

  await page.goto(server.url);
  const labScore = todayCard.getByRole('textbox', { name: 'Enter score for Chemistry · Lab' });
  await labScore.waitFor();
  assert.equal(await todayCard.getByRole('textbox').count(), 2);
  assert.equal(await todayCard.getByRole('link', { name: '+1 more' }).getAttribute('href'), '/grades');
  await capture('overview-assessments', page.locator('.home'));
  await labScore.fill('78,5');
  await labScore.press('Enter');
  await labScore.waitFor({ state: 'hidden' });
  await todayCard.getByRole('textbox', { name: 'Enter score for Chemistry · Report' }).waitFor();
  const updatedGrades = await saved(doc => doc.courses[0]?.parts.find(part => part.id === 'lab')?.score === 78.5);
  console.log('PASS  Today limits reminders to two recent assessments, saves a comma decimal and removes the reminder');

  await api.put('settings', {
    ...plannerSettings, exams: [exam],
    countdowns: [{ id: 'physics-countdown', name: exam.name, date, time: null, kind: 'exam' }],
  });
  updatedGrades.courses[0].parts[0].date = '2026-12-20';
  await api.put('courses', updatedGrades);
  await api.put('month:2026-12', { goals: [], notes: '', dates: [{ id: 'month-exam', date, text: exam.name }] });
  await page.goto(url);
  await screen.getByText('Add from exams', { exact: true }).click();
  await button('Add course from Physics final').click();
  const linked = screen.getByRole('link', { name: 'Open the course linked to Physics final' });
  await linked.waitFor();
  const imported = (await saved(doc => doc.courses.some(course => course.parts.some(part => part.examId === exam.id)))).courses
    .find(course => course.parts.some(part => part.examId === exam.id));
  assert.equal(imported.name, 'Physics');
  assert.equal(imported.parts[0].date, exam.date);
  assert.equal(await button('Add course from Physics final').count(), 0);
  assert.equal(await linked.getAttribute('href'), `/grades?course=${imported.id}`);
  await capture('add-from-exams');
  await fill('Score · 1', '91,5');
  await saved(doc => doc.courses.find(course => course.id === imported.id)?.parts[0].score === 91.5);

  const monthUrl = `${server.url}/month/${date.slice(0, 7)}`;
  const openExam = async () => {
    await page.goto(monthUrl);
    await page.locator('.exam-row').filter({ hasText: exam.name }).getByRole('button', { name: 'Spread again', exact: true }).click();
    await page.locator('dialog.exam-sheet[open]').waitFor();
  };
  await openExam();
  const examGrade = page.getByRole('link', { name: 'Score 91.5 · Course average 91.5' });
  await examGrade.waitFor();
  assert.equal(await examGrade.getAttribute('href'), `/grades?course=${imported.id}`);
  await capture('exam-score', page.locator('dialog.exam-sheet'));
  await examGrade.click();
  await field('Score · 1').waitFor();
  assert.equal(await field('Score · 1').inputValue(), '91.5');
  await page.goto(server.url);
  await chemistry.waitFor();
  const linkedDay = ahead.getByRole('link', { name: /Physics · Physics final/ });
  await linkedDay.waitFor();
  const hint = await linkedDay.getAttribute('title');
  assert.equal(hint.match(/Physics final/g)?.length, 1);
  assert.equal(await ahead.getByText(exam.name, { exact: true }).count(), 0);
  console.log('PASS  importing an exam links its course and date, Ahead deduplicates the exam, month date and countdown, Exam Planner links its score');

  await api.put('settings', { ...plannerSettings, exams: [exam], features: { ...plannerSettings.features, exams: false } });
  await page.goto(url);
  await courseCard('Physics').waitFor();
  assert.equal(await screen.getByText('Add from exams', { exact: true }).count(), 0);
  await api.put('settings', { ...plannerSettings, exams: [exam], features: { ...plannerSettings.features, grades: false } });
  await openExam();
  assert.equal(await examGrade.count(), 0);
  await page.goto(server.url);
  await ahead.getByText(exam.name, { exact: true }).waitFor();
  assert.equal(await ahead.getByRole('link', { name: /Chemistry · Final|Physics · Physics final/ }).count(), 0);
  assert.equal(await todayCard.getByRole('textbox').count(), 0);
  await page.goto(url);
  await page.waitForURL(current => current.pathname !== '/grades');
  assert.equal(await screen.count(), 0);
  console.log('PASS  disabling Exams hides imports; disabling Grades hides its screen, calendar assessments, reminders and linked scores');
} finally {
  try {
    await browser?.close();
  } finally {
    server.stop();
  }
}
