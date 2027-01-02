// Keep the full suite here; quick mode selects whole files without skipping assertions.
import { spawn } from 'node:child_process';
// Suites seed times in their own zone and read them in a Europe/Istanbul browser; TZ keeps both in one zone on a UTC CI runner.
import { availableParallelism } from 'node:os';
import { mkdirSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
const root = resolve(import.meta.dirname, '../..');
const suite = ["chrome-qa-b","home-card-views","metric-suggestions","inbox-triage","search","manual-qa-habits","qa-dates","qa-restore-month","uiux-pass","habits-frequency","habits-visual","quick-capture","daily-profile","home-fit","overview-tasks","overview-open","overview-habits","overview-streak","overview-recent","overview-ahead","overview-weeks","features","signup","planner","tasks","caldav","extras","welcome","publication","calendar-views","calendar-blocks","focus","mobile","metrics","together","focus-widgets","mini-timer","focus-integration","focus-responsive","focus-fit","focus-align","focus-card-v2","tasks-v2","focus-render","week-focus","backup-restore","security","palette","notifications","server-status","plan-actual","load-errors","server-down","schedule-exceptions","conflict-draft","conflict-draft-fields","task-block-link","year","tasks-v3","calendar-drift","week-capacity","day-start","shutdown-handoff","week-experiment","multi-device","manual-qa-day","import","chrome-qa-a","block-overlap","palette-natural"];
suite.push('select-picker');
suite.push('day-hours');
suite.push('block-drag');
suite.push('overview-timeline');
suite.push('tooltips');
suite.push('email-change');
suite.push('settings-timetable');
suite.push('allpages-visual', 'overlays');
suite.push('interaction-states');
suite.push('motion');
suite.push('load-flash', 'skeleton');
suite.push('day-tick');
suite.push('time-report');
// Added later: real assertion suites that were missing from the full run.
suite.push('habits-motion','habits-ux','habits-ux2','habits-chain','habits-phase-b','admin-accounts','announcement','habits-phase-a','month-days-off','review2-a','security-log','settings-account','settings-backup-confirmation','settings-extra','settings-final','settings-frame','settings-moved','settings-new-planner','settings-onboarding','settings-planner-effects','settings-planner','settings-research','settings-savebar','settings-scroll','settings-search','settings-syntax','unified-tasks','week-start','template-preview','week-review-export','tomorrow-narrow','ritual-record','block-split','task-pin','task-cancel','task-fields','overlay-layout','overlay-keys');
suite.push('open-loops');
suite.push('routines','values');
suite.push('calibration','day-buffers','finish-forecast','work-ledger','goal-progress','task-deps','focus-hours','resume-note','week-move','flowtime','schedule-draft','schedule-draft-tasks','task-filters','tasks-matrix','focus-cls','static-compression','block-estimate','local-fonts','day-copy','year-design','calendar-preview','day-fit','fit-audit','focus-settings-fit','long-session','multi-tab-offline','merge-devices','session-expiry','screen-failed','first-day','undo-steps','month-carry','board-keys','block-room','print','page-transitions','home-roomy','pages-fit','pages-fit-2','shared-profile','short-fit','sync-details','task-templates','tasks-large','team-history','year-planning','month-fit','plan-chain','a11y-axe','client-review-fixes','task-list-export');
suite.push('task-address', 'grades', 'task-time', 'block-repeat-preview', 'block-repeat-end', 'schedule-ahead');
suite.push('bills', 'personalize', 'week-hours', 'week-carry', 'plan-flow', 'day-carry', 'task-repeat-tick', 'task-to-day', 'exam-replan', 'focus-earlier');
suite.push('first-use');
suite.push('typed-numbers', 'long-names', 'first-offline');
suite.push('home-layout', 'home-edit', 'home-card-options');
suite.push('day-breaks', 'draft-split', 'day-open-tasks', 'quarter-weekdays', 'quarter-map', 'task-capture-details', 'task-capture-lists');
suite.push('uiux-2026-12-19');
suite.push('lang-split', 'pwa-update', 'narrow-tour', 'keyboard-tour');
// Deliberately NOT in the suite (screenshot capture only, or live external service): focus-card-shots focus-css-snapshot focus-sessions-shots focus-shots pomatez-shots room-shots widget-today-shots (write images, nothing meaningful to assert); nextcloud-live (needs a real Nextcloud account and credentials).

const quick = ['signup','calendar-views','tasks-v2','focus','mobile','calendar-blocks','backup-restore','security','palette','day-start'];
let jobs = Math.max(1, Math.min(6, Math.floor(availableParallelism() / 2)));
let only; let smoke = false;
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--quick') smoke = true;
  else if (args[i] === '--jobs') {
    jobs = Number(args[++i]);
    if (!Number.isInteger(jobs) || jobs < 1) throw Error('--jobs requires a positive integer');
  } else if (args[i] === '--only') {
    only = args[++i]?.split(',').map(x => x.replace(/\.mjs$/, ''));
    if (!only?.length || only.some(x => !suite.includes(x))) throw Error('--only requires known suite names');
  } else throw Error('Unknown argument: ' + args[i]);
}
const selected = (smoke ? quick : suite).filter(x => !only || only.includes(x));
if (!selected.length) throw Error('No tests selected');
const base = join(root, 'reports/tmp-e2e');
mkdirSync(base, {recursive:true});
const runDir = mkdtempSync(join(base, 'run-'));
const timingPath = join(base, 'timings.json');
let timings = {};
try { timings = JSON.parse(readFileSync(timingPath, 'utf8')); } catch { /* first run */ }
// Start expensive suites first; recorded durations replace these initial estimates.
const estimates = {"features":18739,"focus-card-v2":38667,"focus":49099,"signup":70743,"tasks":72156,"home-fit":76433,"overview-tasks":14019,"notifications":43796,"overview-open":19121,"overview-streak":17864,"overview-habits":22756,"overview-recent":20741,"caldav":8734,"overview-ahead":24516,"publication":6932,"overview-weeks":24095,"mobile":2482,"calendar-views":11819,"planner":123272,"calendar-blocks":16681,"focus-widgets":6134,"extras":34554,"focus-integration":4463,"together":16003,"metrics":19036,"focus-align":13615,"tasks-v2":21943,"week-focus":4872,"backup-restore":9046,"focus-render":23328,"palette":25271,"welcome":107732,"server-status":14604,"load-errors":5567,"server-down":13978,"security":60748,"focus-responsive":103947,"plan-actual":25647,"task-block-link":8266,"conflict-draft":23710,"year":14774,"conflict-draft-fields":33670,"week-capacity":5097,"day-start":6184,"mini-timer":153205,"calendar-drift":22470,"schedule-exceptions":57461,"tasks-v3":37920,"focus-fit":262781};
selected.sort((a,b) => (timings[b] ?? estimates[b] ?? 20000) - (timings[a] ?? estimates[a] ?? 20000));
const started = Date.now(); const results = []; const active = new Set();
let interrupted = false;
for (const signal of ['SIGINT','SIGTERM']) process.on(signal, () => {
  interrupted = true;
  for (const child of active) child.kill();
});
console.log('Running ' + selected.length + ' files with ' + jobs + ' workers; logs: ' + runDir);
async function worker() {
  while (selected.length && !interrupted) {
    const name = selected.shift(); const start = Date.now();
    const result = await new Promise(done => {
      const child = spawn(process.execPath, [join(root, 'tools/e2e', name + '.mjs')], {
        cwd: root, env: {TZ:'Europe/Istanbul', ...process.env, TOGETHER_SHOTS:join(runDir,name,'shots')}, stdio:['ignore','pipe','pipe']
      });
      active.add(child); let output = '';
      child.stdout.on('data', d => { output += d; });
      child.stderr.on('data', d => { output += d; });
      child.on('error', e => { output += e.stack; });
      child.on('close', (code, signal) => { active.delete(child); done({name,code,signal,output,ms:Date.now()-start}); });
    });
    writeFileSync(join(runDir,name+'.log'),result.output);
    result.passes = (result.output.match(/^PASS\b/gm) || []).length;
    timings[name] = result.ms; results.push(result);
    console.log((result.code === 0 ? 'PASS ' : 'FAIL ') + name + ' ' + (result.ms/1000).toFixed(1) + 's (' + result.passes + ' PASS lines)');
  }
}
// Heavy whole-app suites saturate the machine and starve parallel page loads: run them last, one at a time.
const solo = ['allpages-visual', 'overlays', 'interaction-states'];
const later = selected.filter(n => solo.includes(n));
for (const n of later) selected.splice(selected.indexOf(n), 1);
await Promise.all(Array.from({length:Math.min(jobs,selected.length)},worker));
selected.push(...later);
await worker();
writeFileSync(timingPath,JSON.stringify(timings,null,2));
const failed = results.filter(r => r.code !== 0);
for (const r of failed) console.error('\n--- ' + r.name + ' ---\n' + r.output);
const summary = {seconds:(Date.now()-started)/1000,files:results.length,failed:failed.length,passes:results.reduce((n,r)=>n+r.passes,0),results:results.map(({output,...r})=>r)};
writeFileSync(join(runDir,'summary.json'),JSON.stringify(summary,null,2));
console.log(summary.files + ' files, ' + summary.failed + ' failed, ' + summary.passes + ' PASS lines, ' + summary.seconds.toFixed(1) + 's');
process.exitCode = failed.length || interrupted ? 1 : 0;
