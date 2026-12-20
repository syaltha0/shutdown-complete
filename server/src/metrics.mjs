// Optional Prometheus metrics for operators: off unless METRICS_TOKEN is set, then served at GET /api/metrics to a
// scraper that sends `Authorization: Bearer <token>`. Only totals about the installation itself — no names, e-mail
// addresses, documents, IP addresses or per-account figures.
import { statSync } from 'node:fs';
import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (s) => createHash('sha256').update(String(s)).digest();

export const MIN_TOKEN = 24;

export function metrics({ token, db, backups, dbFile, version, now = () => Date.now(), log = console.error }) {
  // the endpoint has no rate limit of its own, so a short token could be guessed: refuse to serve with one
  if (token && token.length < MIN_TOKEN) {
    log(`[config] METRICS_TOKEN is shorter than ${MIN_TOKEN} characters; /api/metrics stays off. Use e.g. openssl rand -hex 32.`);
    token = '';
  }
  const started = now();
  const responses = { '1xx': 0, '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0 };
  const expected = token ? digest(token) : null;

  /** Middleware: counts responses by status class. */
  const count = async (c, next) => {
    await next();
    const cls = `${Math.floor((c.res?.status ?? 500) / 100)}xx`;
    if (cls in responses) responses[cls]++;
  };

  const allowed = (header) => {
    if (!expected) return false;
    const m = /^Bearer\s+(.+)$/i.exec(header ?? '');
    return !!m && timingSafeEqual(digest(m[1].trim()), expected); // equal-length digests: no length or timing leak
  };

  const render = () => {
    const lines = [];
    const gauge = (name, help, value, type = 'gauge') => { lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`, `${name} ${value}`); };
    lines.push('# HELP shutdown_complete_info Build information.', '# TYPE shutdown_complete_info gauge', `shutdown_complete_info{version="${String(version).replace(/[^\w.+-]/g, '')}"} 1`);
    gauge('shutdown_complete_up_seconds', 'Seconds since the server started.', Math.round((now() - started) / 1000));
    gauge('process_resident_memory_bytes', 'Resident memory of the server process.', process.memoryUsage().rss);
    let users = NaN;
    try { users = db.users.count(); } catch { /* reported as NaN */ }
    gauge('shutdown_complete_accounts', 'Accounts on this installation.', users);
    let size = NaN;
    try { size = statSync(dbFile).size; } catch { /* missing */ }
    gauge('shutdown_complete_database_bytes', 'Size of the SQLite database file.', size);
    const attempt = backups?.status?.() ?? null;
    let list = [];
    try { list = backups?.list?.() ?? []; } catch { /* unreadable folder */ }
    gauge('shutdown_complete_backups', 'Backups kept in the backup folder.', list.length);
    const last = list.map((b) => Date.parse(b.at)).filter(Number.isFinite).sort((a, b) => b - a)[0];
    gauge('shutdown_complete_backup_last_timestamp_seconds', 'Time of the newest backup file (0 when there is none).', last ? Math.round(last / 1000) : 0);
    gauge('shutdown_complete_backup_last_attempt_ok', 'Whether the last scheduled backup attempt succeeded (1), failed (0), or none ran yet (-1).', attempt ? (attempt.ok ? 1 : 0) : -1);
    lines.push('# HELP shutdown_complete_http_responses_total Responses sent, by status class.', '# TYPE shutdown_complete_http_responses_total counter');
    for (const [cls, n] of Object.entries(responses)) lines.push(`shutdown_complete_http_responses_total{class="${cls}"} ${n}`);
    return lines.join('\n') + '\n';
  };

  /** Route handler for GET /api/metrics; 404 when metrics are off, so the endpoint does not exist at all. */
  const route = (c) => {
    if (!expected) return c.notFound();
    if (!allowed(c.req.header('authorization'))) return c.text('Unauthorized\n', 401, { 'WWW-Authenticate': 'Bearer' });
    return c.body(render(), 200, { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8', 'Cache-Control': 'no-store' });
  };

  return { count, route, render };
}
