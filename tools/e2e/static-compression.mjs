// Built assets go out precompressed (client/scripts/compress.mjs + serveStatic precompressed): brotli or gzip when the
// client accepts it, the plain file otherwise, with Vary and the immutable cache header kept.
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startServer } from '../lib/server.mjs';

const dist = resolve(import.meta.dirname, '../../client/dist');
let passed = 0;
const check = (name, ok) => { if (!ok) throw Error(name); passed++; console.log('PASS ' + name); };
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
    console.log(`  ${path}: ${plain.length} B plain, ${br.headers.get('content-length')} B brotli, ${gz.headers.get('content-length')} B gzip`);
  }
  const home = await fetch(s.url + '/day', { headers: { 'Accept-Encoding': 'br, gzip' } });
  check('the app shell still answers', home.ok && (await home.text()).includes('<div id="root">'));
  console.log(`${passed} passed`);
} finally { s.stop(); }
