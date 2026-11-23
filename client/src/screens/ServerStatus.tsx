import { shortDate, toISODate } from '../lib/dates';
import { Segmented } from '../components/Segmented';
import { useEffect, useState } from 'react';
import { useAccount } from '../App';
import { useT } from '../lib/i18n';
import './server-status.css';
import type { ServerStatusData as Status } from '../lib/server-status';
import { api, ApiError, type SecurityEvent, type BackupState } from '../lib/api';

export function ServerStatus({ embedded = false }: {
    embedded?: boolean;
}) {
    const { user } = useAccount(), T = useT(), W = T.serverStatus, useAttention = T.uiux.attention;
    const [data, setData] = useState<Status | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(false);
    const [backups, setBackups] = useState<BackupState | null>(null);
    const [backupError, setBackupError] = useState<string | null>(null);
    const [sure, setSure] = useState<string | null>(null), [pw, setPw] = useState('');
    const [restarting, setRestarting] = useState(false);
    useEffect(() => {
        if (!restarting) return;
        const timer = window.setInterval(() => { fetch('/api/health').then(r => { if (r.ok) location.href = '/'; }).catch(() => {}); }, 2000);
        return () => window.clearInterval(timer);
    }, [restarting]);
    async function upload(file: File) {
        setBusy(true); setBackupError(null);
        try { setBackups(await api.backupUpload(file)); setData(await api.serverStatus()); }
        catch (e) { setBackupError(e instanceof ApiError ? e.code : 'failed'); }
        finally { setBusy(false); }
    }
    const [copied, setCopied] = useState(false);
    const restoreCommand = 'node server/src/cli.mjs restore-new /safe/planner-manual-DATE.db.gz /srv/planner-recovered';
    const [testing, setTesting] = useState<'email' | 'push' | null>(null);
    const [results, setResults] = useState<Partial<Record<'email' | 'push', string>>>({});
    async function test(kind: 'email' | 'push') {
        setTesting(kind);
        setResults(r => ({ ...r, [kind]: W.testSending }));
        try {
            await api.testConnection(kind);
            setResults(r => ({ ...r, [kind]: W.testSent }));
        } catch (e) {
            const messages: Record<string, string> = { 'smtp-disabled': W.smtpDisabled, 'push-disabled': W.pushDisabled, 'no-subscriptions': W.noSubscriptions, 'mail-failed': W.mailFailed, 'push-failed': W.pushFailed, 'too-many': W.testLimited };
            setResults(r => ({ ...r, [kind]: e instanceof ApiError ? messages[e.code] ?? W.testFailed : W.testFailed }));
        } finally { setTesting(null); }
    }
    async function load(backup = false) {
        setBusy(true);
        setError(false);
        try {
            if (backup)
                await api.backupNow();
            const [status, copies] = await Promise.all([api.serverStatus(), api.backups()]);
            setData(status); setBackups(copies);
        }
        catch {
            setError(true);
        }
        finally {
            setBusy(false);
        }
    }
    useEffect(() => { if (user.isAdmin)
        void load(); }, [user.isAdmin]);
    if (!user.isAdmin)
        return null;
    const date = (v: string | null | undefined) => {
        if (!v) return W.unknown;
        const value = new Date(v);
        return value.toLocaleString(T.locale, { day: 'numeric', month: 'short',
            ...(value.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } as const : {}),
            hour: '2-digit', minute: '2-digit' });
    };
    const bytes = (v: number | null | undefined) => {
        if (v == null)
            return W.unknown;
        const unit = v < 1024 ? 0 : Math.min(3, Math.floor(Math.log(v) / Math.log(1024)));
        return new Intl.NumberFormat(T.locale, { maximumFractionDigits: 1 }).format(v / 1024 ** unit) + ' ' + ['B', 'KB', 'MB', 'GB'][unit];
    };
    const uptime = (s: number) => {
        const m = Math.floor(s / 60), h = Math.floor(m / 60), d = Math.floor(h / 24);
        return d ? `${d} ${W.days} ${h % 24} ${W.hours}` : h ? `${h} ${W.hours} ${m % 60} ${W.minutes}` : `${m} ${W.minutes}`;
    };
    const guide = 'https://github.com/syaltha0/shutdown-complete/blob/main/docs/self-hosting.md';
    const remedy = (w: string) => w === 'appUrlMissing' ? guide + '#e-mail-optional' : w.startsWith('backup') || w === 'diskFull' ? guide + '#backups-and-recovery' : /push|vapid/i.test(w) ? guide + '#mobile-reminders-and-offline-edits' : null;
    const Heading = embedded ? 'h2' : 'h1';
    const yes = (v: boolean) => v ? W.yes : W.no;
    const row = (label: string, value: React.ReactNode) => <div className="status-row" key={label}><dt>{label}</dt><dd>{value}</dd></div>;
    const renderBackup = (b: BackupState['list'][number]) => <div className="status-backup-file" key={b.name}>
           <span>{date(b.at)}<small>{bytes(b.size)} / {T.backup.kinds[b.kind]}</small></span>
           <div className="row-actions"><a className="btn" href={`/api/admin/backups/${encodeURIComponent(b.name)}`} download aria-label={T.backup.download(date(b.at))}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5" /></svg>{W.download}</a>
           <button type="button" className="btn" disabled={busy} onClick={() => { setSure(sure === b.name ? null : b.name); setPw(''); setBackupError(null); }}>{T.backup.restore}</button></div>
           {sure === b.name && <form className="backup-sure" onSubmit={e => {
             e.preventDefault(); if (!pw || busy) return;
             setBusy(true); setBackupError(null);
             api.backupRestore(b.name, pw).then(() => setRestarting(true)).catch(x => setBackupError(x instanceof ApiError ? x.code : 'failed')).finally(() => setBusy(false));
           }}>
             <p>{T.backup.sure(date(b.at))}</p>
             <div className="field"><label htmlFor={`bk-pw-${b.name}`}>{T.backup.password}</label><input id={`bk-pw-${b.name}`} className="input" type="password" required autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} /></div>
             <div className="row-actions"><button type="submit" className="btn danger" disabled={busy || !pw}>{T.backup.restoreNow}</button><button type="button" className="btn" disabled={busy} onClick={() => setSure(null)}>{T.cancel}</button></div>
           </form>}
         </div>;
    return <section className="server-status" aria-label={W.title}>
   {user?.isAdmin && <SecurityLog />}
   <header className="status-heading"><Heading>{W.title}</Heading><div className="status-actions"><button className="btn" disabled={busy} onClick={() => void load()}>{W.refresh}</button></div></header>
   {error && <p role="alert">{W.error}</p>}{busy && <p role="status">{W.loading}</p>}
   {data && <div className="status-grid">
     <section className="status-card status-health" aria-labelledby="status-health">
       <h3 id="status-health">{W.health}</h3>
       <div role="status"><p className="status-summary">{data.warnings.length ? useAttention : W.healthy}</p>
         {!!data.warnings.length && <ul className="status-warnings">{data.warnings.map(w => <li className="status-warning" key={w}>
           {typeof W[w as keyof typeof W] === 'string' ? W[w as keyof typeof W] as string : W.unknown}{' '}{remedy(w) && <a href={remedy(w)!}>{W.remedy}</a>}
           {w === 'syncFailed' && <span className="status-sync-links">{data.nextcloud.errors > 0 && <a href="/settings/account#a-nc">{W.nextcloud}</a>}{data.calendars.errors > 0 && <a href="/settings#s-cal">{W.calendars}</a>}</span>}
         </li>)}</ul>}
       </div>
       <dl>{row(W.version, data.version)}{row(W.release, data.release?.version ?? W.unknown)}{row(W.uptime, uptime(data.uptime))}{row(W.accounts, data.accounts)}{row(W.pending, data.pending)}</dl>
       {data.release?.update && <p>{W.update}</p>}
     </section>
     <section className="status-card" aria-labelledby="status-backup">
       <header><h3 id="status-backup">{W.backup}</h3><button className="btn" disabled={busy} onClick={() => void load(true)}>{W.now}</button></header>
       <dl>{row(W.last, date(data.backup.last?.at))}{row(W.attempt, data.backup.attempt ? date(data.backup.attempt.at) + ' / ' + (data.backup.attempt.ok ? W.success : W.failed) : W.unknown)}{row(W.size, bytes(data.backup.last?.size))}{row(W.count, data.backup.count)}{row(W.keep, data.backup.keep)}{row(W.next, date(data.backup.next))}</dl>
       {restarting ? <p role="status">{T.backup.restarting}</p> : <>
       <label className="btn status-upload">{T.backup.upload}<input type="file" className="sr-only" accept=".gz,.db" disabled={busy} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} /></label>
       {backupError && <p className="err-line" role="alert">{T.backup.errors[backupError] ?? T.backup.errors.failed}</p>}
       {backups && <div className="status-backups">{!backups.list.length && <p>{T.backup.none}</p>}{backups.list.slice(0, 10).map(b => {
         return renderBackup(b);
       })}{backups.list.length > 10 && <details><summary>{W.allBackups(backups.list.length)}</summary>{backups.list.slice(10).map(b => renderBackup(b))}</details>}</div>}
       </> }
       <p>{W.restoreHelp}</p><code className="status-restore">{restoreCommand}</code>
       <button className="btn" onClick={() => { void navigator.clipboard.writeText(restoreCommand).then(() => setCopied(true)).catch(() => setError(true)); }}>{copied ? W.commandCopied : W.copyCommand}</button>
     </section>
     <section className="status-card" aria-labelledby="status-storage">
       <h3 id="status-storage">{W.storage}</h3>
       <dl>{row(W.used, data.storage.used == null ? W.unknown : Math.round(data.storage.used * 100) + '%')}</dl>
       {data.storage.used != null && <meter className="status-meter" min={0} max={1} high={0.9} optimum={0} value={data.storage.used} aria-label={W.used}/>}
       <dl>{row(W.data, bytes(data.storage.data))}{row(W.database, bytes(data.storage.database))}{row(W.free, bytes(data.storage.free))}</dl>
     </section>
     <section className="status-card" aria-labelledby="status-connections">
       <h3 id="status-connections">{W.connections}</h3>
       {(['email', 'push'] as const).map(kind => {
         const configured = kind === 'email' ? data.config.smtp : data.config.vapid;
         return <div className="status-test" key={kind}>
           <button className="btn" disabled={!configured || testing !== null} onClick={() => void test(kind)}>{kind === 'email' ? W.testEmail : W.testPush}</button>
           {!configured && <p>{kind === 'email' ? W.smtpDisabled : W.pushDisabled} <a href={guide + (kind === 'email' ? '#e-mail-optional' : '#mobile-reminders-and-offline-edits')}>{W.remedy}</a></p>}
           <p role="status">{results[kind]}</p>
         </div>;
       })}
       <dl>{row(W.smtp, yes(data.config.smtp))}{row(W.vapid, yes(data.config.vapid))}{row(W.appUrl, yes(data.config.appUrl))}{row(W.push, data.push)}{row(W.nextcloud, data.nextcloud.count + ' / ' + W.errors + ': ' + data.nextcloud.errors)}{row(W.lastSync, date(data.nextcloud.last))}{row(W.calendars, data.calendars.checked + ' / ' + W.errors + ': ' + data.calendars.errors)}</dl>
     </section>
   </div>}
 </section>;
}


function SecurityLog() {
  const T = useT(), W = T.securityLog;
  const [items, setItems] = useState<SecurityEvent[]>([]), [group, setGroup] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(false), [more, setMore] = useState(false);
  async function load(before?: number, signal?: AbortSignal) {
    setBusy(true); setError(false);
    try {
      const data = await api.securityLog(group, before, signal);
      if (signal?.aborted) return;
      setItems(old => before ? [...old, ...data.items] : data.items); setMore(data.items.length === 50);
    } catch { if (!signal?.aborted) setError(true); }
    finally { if (!signal?.aborted) setBusy(false); }
  }
  useEffect(() => { const c = new AbortController(); setItems([]); void load(undefined, c.signal); return () => c.abort(); }, [group]);
  return <article className="status-card"><h2>{W.title}</h2>
    <Segmented aria-label={W.title}>{[['', W.all], ['login.', W.login], ['admin.', W.admin], ['settings.', W.settings]].map(([value,label]) => <button type="button" key={value} aria-pressed={group === value} style={{minHeight: 44}} onClick={() => setGroup(value)}>{label}</button>)}</Segmented>
    {error && <p role="alert">{W.error}</p>}
    {!busy && !items.length && !error && <p className="empty">{W.empty}</p>}
    <ul style={{listStyle: 'none', padding: 0}}>{items.map(e => <li key={e.id} style={{minHeight: 44, padding: '8px 0', overflowWrap: 'anywhere'}}>
      <time dateTime={e.at}>{shortDate(toISODate(new Date(e.at)))} {new Date(e.at).toLocaleTimeString(T.locale, {hour: '2-digit', minute: '2-digit'})}</time>{' ? '}{W.kinds[e.kind as keyof typeof W.kinds] || W.title}
      <div>{e.actor_id && (e.actor_name || W.deleted)}{e.target_id && <> ? {e.target_name || W.deleted}</>}</div>
      <small style={{color: 'var(--muted)'}}>{e.ip} ? {e.ua}</small>
    </li>)}</ul>
    {more && <button className="btn" disabled={busy} onClick={() => void load(items.at(-1)?.id)}>{W.more}</button>}
  </article>;
}
