// A throwaway planner to try the Android app against: a demo account with lists, a weekly schedule and habits.
//   npm run build && node tools/android-demo.mjs [--lang en|tr]
// Prints the address an emulator reaches it at and how to sign in. Type "<key>" to print a document, or
// "<key> <json>" to merge fields into it as another device would; Ctrl+C stops it and deletes its data.
import { createInterface } from 'node:readline';
import { client, startServer } from './lib/server.mjs';
import { demoAccount, iso } from './lib/demo.mjs';

const lang = process.argv.includes('--lang') ? process.argv[process.argv.indexOf('--lang') + 1] : 'en';
const srv = await startServer(), api = await demoAccount(client(srv.url), { lang });
const t = (en, tr) => (lang === 'tr' ? tr : en), day = (n) => iso(new Date(Date.now() + n * 864e5));
const { value: settings } = await api.get('settings');
await api.put('settings', {
  ...settings, reminders: { before: 5, autoFocus: false }, notify: { focus: true, evening: true, eveningAt: '17:30' },
  schedule: [{ id: 'yoga', label: 'Yoga', note: '', kind: 'personal', start: 1080, end: 1140, days: [0, 1, 2, 3, 4, 5, 6], since: day(-7) }],
});
const task = (id, text, more = {}) => ({ id, text, done: false, created: new Date().toISOString(), ...more });
await api.put('inbox', {
  lists: [{ id: 'work', name: t('Work', 'İş') }, { id: 'home', name: t('Home chores', 'Ev işleri') }],
  items: [
    task('rent', t('Pay the rent', 'Kirayı öde'), { due: day(-1), priority: 1, list: 'home', repeat: { every: 1, unit: 'month' } }),
    task('slides', t('Finish the slides', 'Sunumu bitir'), { due: day(0), dueTime: '16:00', estimate: 45, list: 'work', tags: ['desk'] }),
    task('plants', t('Water the plants', 'Çiçekleri sula'), { due: day(0), repeat: { every: 3, unit: 'day' }, list: 'home' }),
    task('book', t('Order the statistics book', 'İstatistik kitabını sipariş et'), { due: day(4) }),
    task('boat', t('Learn to sail', 'Yelken öğren'), { someday: true }),
  ],
});
console.log(`address http://10.0.2.2:${new URL(srv.url).port}\nemail ${lang === 'tr' ? 'deniz@kuzey.test' : 'robin@hale.test'}\npassword Demo-password-1`);

createInterface({ input: process.stdin }).on('line', async (line) => {
  const [key, ...rest] = line.trim().split(' ');
  if (!key) return;
  try {
    const { value } = await api.get(key);
    if (rest.length) await api.put(key, { ...value, ...JSON.parse(rest.join(' ')) });
    console.log(JSON.stringify((await api.get(key)).value));
  } catch (error) { console.log(String(error)); }
});
process.on('SIGINT', () => { srv.stop(); process.exit(0); });
