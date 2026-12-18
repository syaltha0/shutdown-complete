// A signed-in demo planner for tools that cannot sign in themselves (design inspectors, screenshot tools, a quick look).
//   npm run build && node tools/serve-demo.mjs [--port 3200] [--lang en|tr]
// Starts a throwaway server with a demo account (tools/lib) and a small proxy on --port that adds the demo session
// cookie to every request, so http://localhost:3200/day/<date> opens already signed in. Add ?theme=dark (or light)
// to any page to switch the theme on that browser; without it the demo always opens in the light theme. Ctrl+C stops it and deletes the temporary data.
// --full: every feature on, and the opt-in ones filled too (courses and grades, bills, routines, a project board).
// --fresh: a new account that has not been through the first-run setup, so / shows it; add ?step=2 (or 3) to open the
// setup at that step with sample answers (it writes the setup's own draft into the tab).
import { createServer, request } from 'node:http';
import { client, startServer } from './lib/server.mjs';
import { demoAccount, iso } from './lib/demo.mjs';
import { contentSecurityPolicy } from '../server/src/hardening.mjs';

const arg = (name, def) => (process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : def);
const port = Number(arg('port', 3200)), lang = arg('lang', 'en'), fresh = process.argv.includes('--fresh'), full = process.argv.includes('--full');

const srv = await startServer();
let api;
if (fresh) {
  api = client(srv.url);
  await api.call('/api/auth/setup', { email: lang === 'tr' ? 'deniz.kuzey@example.test' : 'robin.hale@example.test', password: 'Demo-password-1', signupMode: 'closed', lang });
} else api = await demoAccount(client(srv.url), { lang });
if (full && !fresh) await fillEverything(api, lang);
const target = new URL(srv.url);
const THEME = '<script>(function(){var m=/[?&]theme=(dark|light|system)/.exec(location.search);try{localStorage.setItem("sc-theme",m?m[1]:"light")}catch(e){}'
  + 'var s=/[?&]step=(\\d)/.exec(location.search);if(s)try{var n=+s[1]-1;sessionStorage.setItem("sc-welcome-2",JSON.stringify({step:n,reached:n,person:"' + (lang === 'tr' ? 'Deniz' : 'Robin') + '",uses:["school","personal"],picked:["deep","exercise","sleep"],start:9,end:17,whole:false}))}catch(e){}})()</script>';

createServer((req, res) => {
  const headers = { ...req.headers, host: target.host, cookie: api.cookie };
  if (headers.origin) headers.origin = srv.url;
  delete headers['accept-encoding'];
  const up = request({ hostname: target.hostname, port: target.port, path: req.url, method: req.method, headers }, (r) => {
    const html = (r.headers['content-type'] || '').includes('text/html');
    if (!html) { res.writeHead(r.statusCode, r.headers); r.pipe(res); return; }
    // the theme switch has to run before the page's own theme script
    let body = '';
    r.setEncoding('utf8');
    r.on('data', (d) => { body += d; });
    r.on('end', () => {
      const out = body.replace('<head>', `<head>${THEME}`);
      const h = { ...r.headers }; delete h['content-length'];
      // the added script needs its own hash in the policy, or the browser blocks it
      if (h['content-security-policy']) h['content-security-policy'] = contentSecurityPolicy(out);
      res.writeHead(r.statusCode, h); res.end(out);
    });
  });
  up.on('error', () => { res.writeHead(502); res.end(); });
  req.pipe(up);
}).listen(port, '127.0.0.1', () => {
  console.log(fresh ? `first-run setup (${lang}) at http://localhost:${port}/  · ?step=2 · Ctrl+C to stop` : `demo planner (${lang}) at http://localhost:${port}/day/${iso(new Date())}  · Ctrl+C to stop`);
});
process.on('SIGINT', () => { srv.stop(); process.exit(0); });

/** Turns every feature on and gives the opt-in ones something to show, in the demo's language. */
async function fillEverything(api, lang) {
  const tr = lang === 'tr', t = (en, trText) => (tr ? trText : en);
  const day = (offset) => iso(new Date(Date.now() + offset * 86400000));
  const created = new Date().toISOString();
  const { value: settings } = await api.get('settings');
  const features = Object.fromEntries(['inbox', 'longTerm', 'habits', 'metrics', 'routines', 'friends', 'exams', 'grades', 'countdown', 'boards', 'timeReport', 'bills'].map((f) => [f, true]));
  const countdowns = [
    { id: 'cd-final', name: t('Statistics final', 'İstatistik finali'), date: day(9), time: 600, kind: 'exam' },
    { id: 'cd-thesis', name: t('Thesis chapter 5 due', 'Tez 5. bölüm teslimi'), date: day(23), time: null, kind: 'due' },
    { id: 'cd-ece', name: t('Ece’s birthday', 'Ece’nin doğum günü'), date: day(41), time: null, kind: 'birthday', yearly: true },
    { id: 'cd-trip', name: t('Trip to İzmir', 'İzmir tatili'), date: day(67), time: null, kind: 'trip' },
  ].map(x => ({ ...x, created: day(-20) }));
  await api.put('settings', { ...settings, features: { ...settings.features, ...features }, countdowns });
  await api.put('courses', {
    scale: { kind: 'percent', max: 100, pass: 50 },
    courses: [
      { id: 'c-stats', name: t('Statistics', 'İstatistik'), credits: 6, target: 80, parts: [
        { id: 'p1', name: t('Midterm', 'Vize'), weight: 40, score: 74, date: day(-20) },
        { id: 'p2', name: t('Project', 'Proje'), weight: 20, score: 88, date: day(-6) },
        { id: 'p3', name: t('Final', 'Final'), weight: 40, date: day(9) },
      ] },
      { id: 'c-hist', name: t('Modern History', 'Yakın Tarih'), credits: 4, target: 70, parts: [
        { id: 'p1', name: t('Essay', 'Kompozisyon'), weight: 30, score: 65, date: day(-14) },
        { id: 'p2', name: t('Presentation', 'Sunum'), weight: 20, date: day(3) },
        { id: 'p3', name: t('Final', 'Final'), weight: 50, date: day(16) },
      ] },
      { id: 'c-prog', name: t('Programming', 'Programlama'), credits: 5, target: 85, parts: [
        { id: 'p1', name: t('Assignments', 'Ödevler'), weight: 30, score: 92, date: day(-3) },
        { id: 'p2', name: t('Lab exam', 'Laboratuvar sınavı'), weight: 30, date: day(6) },
        { id: 'p3', name: t('Final', 'Final'), weight: 40, date: day(20) },
      ] },
    ],
  });
  await api.put('bills', {
    currency: tr ? 'TRY' : 'EUR',
    items: [
      { id: 'b-rent', name: t('Rent', 'Kira'), amount: tr ? 18000 : 950, cycle: 'monthly', anchor: day(4), kind: 'bill', paid: [] },
      { id: 'b-power', name: t('Electricity', 'Elektrik'), amount: tr ? 640 : 62, cycle: 'monthly', anchor: day(-2), kind: 'bill', autopay: true, paid: [day(-2)] },
      { id: 'b-net', name: t('Fibre internet', 'Fiber internet'), amount: tr ? 450 : 35, cycle: 'monthly', anchor: day(11), kind: 'bill', paid: [] },
      { id: 'b-music', name: t('Music streaming', 'Müzik aboneliği'), amount: tr ? 60 : 11, cycle: 'monthly', anchor: day(1), kind: 'subscription', paid: [] },
      { id: 'b-cloud', name: t('Cloud storage', 'Bulut depolama'), amount: tr ? 400 : 30, cycle: 'yearly', anchor: day(45), kind: 'subscription', paid: [] },
    ],
  });
  const steps = (items) => items.map(([text, minutes], i) => ({ id: 's' + i, text, minutes }));
  await api.put('routines', {
    routines: [
      { id: 'r-morning', name: t('Morning start', 'Sabah başlangıcı'), time: '07:30', days: [0, 1, 2, 3, 4], steps: steps([[t('Glass of water', 'Bir bardak su'), 1], [t('Stretch', 'Esneme'), 5], [t('Read the day plan', 'Gün planını oku'), 3]]) },
      { id: 'r-study', name: t('Study start', 'Çalışmaya başlarken'), time: '09:00', days: [0, 1, 2, 3, 4], steps: steps([[t('Phone in the other room', 'Telefonu başka odaya bırak'), 1], [t('Open the notes', 'Notları aç'), 2], [t('Pick one goal', 'Tek bir hedef seç'), 2]]) },
      { id: 'r-reset', name: t('Weekly reset', 'Haftalık toparlanma'), time: '18:00', days: [6], steps: steps([[t('Empty the inbox', 'Gelen kutusunu boşalt'), 10], [t('Tidy the desk', 'Masayı topla'), 10], [t('Plan next week', 'Gelecek haftayı planla'), 20]]) },
    ],
    log: { [day(0)]: ['r-morning'], [day(-1)]: ['r-morning', 'r-study'] },
  });
  const card = (id, title, extra = {}) => ({ id, title, description: '', labels: [], checklist: [], created, ...extra });
  await api.put('boards', {
    projects: [{
      id: 'pr-thesis', name: t('Thesis', 'Tez'), description: t('Chapters, sources and the defence.', 'Bölümler, kaynaklar ve savunma.'), background: 'ocean', created,
      boards: [{ id: 'bd-thesis', name: t('Writing', 'Yazım'), created, labels: [{ id: 'l1', name: t('Draft', 'Taslak'), color: 'blue' }, { id: 'l2', name: t('Sources', 'Kaynak'), color: 'green' }], lists: [
        { id: 'li1', name: t('To do', 'Yapılacak'), cards: [card('k1', t('Outline chapter 5', '5. bölümün taslağı'), { due: day(5), labels: ['l1'] }), card('k2', t('Find three recent studies', 'Üç güncel çalışma bul'), { labels: ['l2'] })] },
        { id: 'li2', name: t('Doing', 'Sürüyor'), cards: [card('k3', t('Chapter 4 draft', '4. bölüm taslağı'), { due: day(2), labels: ['l1'], checklist: [{ id: 'c1', text: t('Method', 'Yöntem'), done: true }, { id: 'c2', text: t('Results', 'Bulgular'), done: false }] })] },
        { id: 'li3', name: t('Done', 'Bitti'), cards: [card('k4', t('Ethics approval', 'Etik kurul onayı'))] },
      ] }],
    }],
  });
}
