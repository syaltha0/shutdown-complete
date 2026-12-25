// Writes the Android app's words that it shares with the web client. The app names them after their place in the web's
// dictionaries (R.string.w_weekPlan_title is weekPlan.title in client/src/lib/words); this finds the names the Kotlin
// code uses and writes values/web.xml and values-tr/web.xml. Run it after using a new one or changing the web's words:
//   node tools/android-words.mjs [--check]        (--check only says whether the files are up to date)
//   node tools/android-words.mjs --list [filter]  (every name there is, with its English words)
// A word that takes arguments gets %1$s, %2$s… in their place; R.plurals.w_x holds the forms for one and for many,
// counted by the argument the English words turn on: pass it first, as the quantity.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';

const root = resolve(import.meta.dirname, '..'), app = join(root, 'android/app/src/main');
const out = await build({
  stdin: { resolveDir: join(root, 'client/src/lib/words'), loader: 'ts', contents: `import { en as e } from './en'; import { tr as t } from './tr'; import { authWords } from '../i18n-auth'; export const en = { ...e, auth: authWords.en }, tr = { ...t, auth: authWords.tr };` },
  bundle: true, platform: 'node', format: 'esm', write: false, jsx: 'automatic', loader: { '.css': 'empty' },
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(process.cwd() + "/");' },
});
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null, setItem() {} } });
globalThis.document ??= { documentElement: { dataset: {} }, addEventListener() {} };
const words = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));

/** Words can hold elements (a link, a bold part); the app takes their text. */
const plain = (v) => (v == null || typeof v === 'boolean' ? '' : Array.isArray(v) ? v.map(plain).join('') : typeof v === 'object' && v.props ? plain(v.props.children) : String(v));
// A key that is no name in Kotlin ("no-caldav", "login.failed") is found under one with _ in place of its signs.
const signs = /[^a-zA-Z0-9]/g;
const leaves = (v, name, out = new Map()) => { for (const k of Object.keys(v)) { const n = `${name}_${k}`; if (v[k] && typeof v[k] === 'object' && !v[k].props) leaves(v[k], n, out); else out.set(n.replace(signs, '_'), v[k]); } return out; };
const found = new Map();
function at(dict, name) {
  const v = name.slice(2).split('_').reduce((o, k) => o?.[k], dict);
  if (v !== undefined) return v;
  if (!found.has(dict)) found.set(dict, leaves(dict, 'w'));
  return found.get(dict).get(name);
}
const holders = (n) => Array.from({ length: n }, (_, i) => `%${i + 1}$s`);
function text(v, one = -1) {
  if (typeof v !== 'function') return plain(v).replace(/\n\s*/g, ' ');
  const args = holders(Math.max(v.length, 1));
  if (one >= 0) args[one] = 1;
  const s = plain(v(...args));
  if (/NaN|undefined|\[object/.test(s)) throw new Error(`computes with its arguments: ${s}`);
  // a sign of its own must not read as a placeholder
  return s.replace(/%(?!\d\$s)/g, '%%');
}
/** Which argument is counted: the first one whose 1 changes more than the number. */
const counted = (v) => {
  const say = (i, n) => plain(v(...Array.from({ length: v.length }, (_, j) => (j === i ? n : 7))));
  for (let i = 0; i < v.length; i++) if (say(i, 1).replace(/1/g, '5') !== say(i, 5)) return i;
  return 0;
};
const one = (v, i) => text(v, i).replace(/(?<![\d$%])1(?!\$)/, `%${i + 1}$s`);
const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/[\\'"]/g, '\\$&').replace(/^([@?])/, '\\$1');

if (process.argv.includes('--list')) {
  const filter = process.argv[process.argv.indexOf('--list') + 1];
  const walk = (v, name) => {
    if (typeof v === 'object' && v && !v.props && !(Array.isArray(v) && v.some((x) => x?.props))) return Object.keys(v).forEach((k) => walk(v[k], `${name}_${k}`));
    let s; try { s = text(v); } catch (e) { s = `!! ${e.message}`; }
    if (!filter || name.startsWith(filter)) console.log(`${name}\t${s}`);
  };
  walk(words.en, 'w');
} else {
  const used = { string: new Set(), plurals: new Set() };
  const scan = (dir) => { for (const f of readdirSync(dir, { withFileTypes: true })) f.isDirectory() ? scan(join(dir, f.name)) : f.name.endsWith('.kt') && [...readFileSync(join(dir, f.name), 'utf8').matchAll(/R\.(string|plurals)\.(w_\w+)/g)].forEach((m) => used[m[1]].add(m[2])); };
  scan(join(app, 'kotlin'));
  let failed = false, stale = false;
  for (const [lang, folder] of [['en', 'values'], ['tr', 'values-tr']]) {
    const lines = [];
    for (const kind of ['string', 'plurals']) for (const name of [...used[kind]].sort()) {
      try {
        const v = at(words[lang], name);
        if (v === undefined) throw new Error('no such word');
        if (typeof v === 'object' && !v?.props && !Array.isArray(v)) throw new Error('a group of words');
        lines.push(kind === 'string' ? `    <string name="${name}">${xml(text(v))}</string>`
          : `    <plurals name="${name}"><item quantity="one">${xml(one(v, counted(at(words.en, name))))}</item><item quantity="other">${xml(text(v))}</item></plurals>`);
      } catch (e) { failed = true; console.error(`${lang} ${name}: ${e.message}`); }
    }
    const file = join(app, 'res', folder, 'web.xml');
    const body = `<?xml version="1.0" encoding="utf-8"?>\n<!-- written by tools/android-words.mjs from the web client's words -->\n<resources xmlns:tools="http://schemas.android.com/tools" tools:ignore="Typos,TypographyDashes,TypographyEllipsis">\n${lines.join('\n')}\n</resources>\n`;
    if (existsSync(file) && readFileSync(file, 'utf8').replace(/\r\n/g, '\n') === body) continue;
    stale = true;
    if (!process.argv.includes('--check')) writeFileSync(file, body);
  }
  if (failed || (stale && process.argv.includes('--check'))) { if (stale) console.error('Run node tools/android-words.mjs'); process.exit(1); }
}
