// Built assets go out precompressed (client/scripts/compress.mjs + serveStatic precompressed): brotli or gzip when the
// client accepts it, the plain file otherwise, with Vary and the immutable cache header kept.
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startServer } from '../lib/server.mjs';

const dist = resolve(import.meta.dirname, '../../client/dist');
let passed = 0;
const failed = [];
const check = (name, ok) => {
  if (!ok) { failed.push(name); console.error('FAIL ' + name); return; }
  passed++; console.log('PASS ' + name);
};
const s = await startServer();
try {
  const entry = readFileSync(join(dist, 'index.html'), 'utf8').match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  const css = readdirSync(join(dist, 'assets')).find((f) => f.endsWith('.css'));
  check('index.html names an entry script', !!entry);
  for (const path of [entry, `/assets/${css}`]) {
    const plain = readFileSync(join(dist, path));
    const get = (enc) => fetch(s.url + path, { headers: enc ? { 'Accept-Encoding': enc } : {} });
    const br = await get('br, gzip');
    check(`${path}: brotli when accepted`, br.headers.get('content-encoding') === 'br');
    // fetch decodes the body itself: it must come back as the file, while the wire carried fewer bytes
    check(`${path}: brotli body is the same file`, Buffer.from(await br.arrayBuffer()).equals(plain) && +br.headers.get('content-length') < plain.length);
    check(`${path}: Vary names Accept-Encoding`, /accept-encoding/i.test(br.headers.get('vary') ?? ''));
    check(`${path}: still immutable`, /immutable/.test(br.headers.get('cache-control') ?? ''));
    check(`${path}: type kept`, /javascript|css/.test(br.headers.get('content-type') ?? ''));
    const gz = await get('gzip');
    check(`${path}: gzip when only gzip is accepted`, gz.headers.get('content-encoding') === 'gzip');
    check(`${path}: gzip body is the same file`, Buffer.from(await gz.arrayBuffer()).equals(plain) && +gz.headers.get('content-length') < plain.length);
    const id = await get('identity');
    check(`${path}: plain without an accepted encoding`, !id.headers.get('content-encoding') && Buffer.from(await id.arrayBuffer()).equals(plain));
    check(`${path}: identity varies on Accept-Encoding`, /accept-encoding/i.test(id.headers.get('vary') ?? ''));
    const noBr = await get('br;q=0, gzip;q=0.5');
    check(`${path}: a refused Brotli variant falls back to acceptable gzip`, noBr.headers.get('content-encoding') === 'gzip');
    const noGzip = await get('gzip;q=0');
    check(`${path}: a refused gzip variant falls back to identity`, !noGzip.headers.get('content-encoding'));
    const weighted = await get('br;q=0.5, gzip;q=1');
    check(`${path}: gzip wins when its weight is higher`, weighted.headers.get('content-encoding') === 'gzip');
    const unacceptable = await get('*;q=0');
    check(`${path}: no acceptable variant returns 406`, unacceptable.status === 406);
    console.log(`  ${path}: ${plain.length} B plain, ${br.headers.get('content-length')} B brotli, ${gz.headers.get('content-length')} B gzip`);
  }
  const home = await fetch(s.url + '/day', { headers: { 'Accept-Encoding': 'br, gzip' } });
  check('the app shell still answers', home.ok && (await home.text()).includes('<div id="root">'));
  const missing = await fetch(s.url + '/assets/deleted-build-chunk.js');
  check('missing assets return a non-cacheable 404 with Vary', missing.status === 404 &&
    missing.headers.get('cache-control') === 'no-store' && /accept-encoding/i.test(missing.headers.get('vary') ?? '') &&
    !(await missing.text()).includes('<div id="root">'));
  console.log(`${passed} passed`);
  if (failed.length) process.exitCode = 1;
} finally { s.stop(); }
