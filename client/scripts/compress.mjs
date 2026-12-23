// Writes .br and .gz copies next to the built text assets, so the server can send them compressed without spending
// CPU per request (server/src/index.mjs serves them with serveStatic's `precompressed`). index.html is left out: the
// server keeps it in memory and sends it itself.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const TEXT = new Set(['.js', '.mjs', '.css', '.svg', '.json', '.webmanifest', '.txt', '.xml']);
let raw = 0, br = 0, gz = 0, files = 0;

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) { walk(path); continue; }
    if (!TEXT.has(extname(name)) || name === 'index.html') continue;
    const body = readFileSync(path);
    if (body.length < 1024) continue; // too small to gain anything
    const b = brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: body.length } });
    const g = gzipSync(body, { level: 9 });
    if (b.length < body.length) { writeFileSync(path + '.br', b); br += b.length; }
    if (g.length < body.length) { writeFileSync(path + '.gz', g); gz += g.length; }
    raw += body.length; files++;
  }
}

// Give each release its own shell and asset caches. The hashed files include
// lazy screens, so an installed planner can open a previously unvisited route offline.
const assets = readdirSync(join(dist, 'assets')).sort().map(name => `/assets/${name}`);
const build = createHash('sha256').update(JSON.stringify(assets)).digest('hex').slice(0, 16);
const sw = join(dist, 'sw.js');
writeFileSync(sw, readFileSync(sw, 'utf8')
  .replace("const BUILD = 'development';", `const BUILD = '${build}';`)
  .replace('const PRECACHE = [];', `const PRECACHE = ${JSON.stringify(assets)};`));

walk(dist);
const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
console.log(`compressed ${files} files: ${kb(raw)} raw, ${kb(gz)} gzip, ${kb(br)} brotli`);
