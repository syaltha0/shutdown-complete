import { shortDate, toISODate } from '../lib/dates';
import { useEffect, useRef, useState } from 'react';
import { useAccount } from '../App';
import { useT } from '../lib/i18n';
import './server-status.css';
import type { ServerStatusData as Status } from '../lib/server-status';
import { api, ApiError, type SecurityEvent, type BackupState } from '../lib/api';
import { MenuButton, SettingRow } from '../components/SettingRow';
import { IconMore } from '../components/Icons';
import { SettingsGroup } from '../components/SettingsGroup';

/** The Server tab's last three groups: the security log, backups, and the server's health, storage and connections. */
export function ServerStatus() {
    const { user, source } = useAccount(), T = useT(), W = T.serverStatus, S = T.settingsUi, useAttention = T.uiux.attention;
    const [data, setData] = useState<Status | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(false);
    const [backups, setBackups] = useState<BackupState | null>(null);
    const [backupError, setBackupError] = useState<string | null>(null);
    const [sure, setSure] = useState<string | null>(null), [pw, setPw] = useState('');
    const [restarting, setRestarting] = useState(false);
    const file = useRef<HTMLInputElement>(null);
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
            if (backup) await api.backupNow();
            const [status, copies] = await Promise.all([api.serverStatus(), api.backups()]);
            setData(status); setBackups(copies);
        }
        catch { setError(true); }
        finally { setBusy(false); }
    }
    useEffect(() => { if (user.isAdmin) void load(); }, [user.isAdmin]);
    if (!user.isAdmin) return null;
    const date = (v: string | null | undefined) => {
        if (!v) return W.unknown;
        const value = new Date(v);
        return value.toLocaleString(T.locale, { day: 'numeric', month: 'short',
            ...(value.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } as const : {}),
            hour: '2-digit', minute: '2-digit' });
    };
    const bytes = (v: number | null | undefined) => {
        if (v == null) return W.unknown;
        const unit = v < 1024 ? 0 : Math.min(3, Math.floor(Math.log(v) / Math.log(1024)));
        return new Intl.NumberFormat(T.locale, { maximumFractionDigits: 1 }).format(v / 1024 ** unit) + ' ' + ['B', 'KB', 'MB', 'GB'][unit];
    };
    const uptime = (s: number) => {
        const m = Math.floor(s / 60), h = Math.floor(m / 60), d = Math.floor(h / 24);
        return d ? `${d} ${W.days} ${h % 24} ${W.hours}` : h ? `${h} ${W.hours} ${m % 60} ${W.minutes}` : `${m} ${W.minutes}`;
    };
    const guide = `${source.replace(/\/$/, '')}/blob/main/docs/self-hosting.md`;
    const remedy = (w: string) => w === 'appUrlMissing' ? guide + '#e-mail-optional' : w.startsWith('backup') || w === 'diskFull' ? guide + '#backups-and-recovery' : /push|vapid/i.test(w) ? guide + '#mobile-reminders-and-offline-edits' : null;
    const yes = (v: boolean) => v ? W.yes : W.no;
    const facts = (rows: [string, React.ReactNode][]) => <dl className="set-facts">{rows.map(([label, value]) => <div className="status-row" key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
    const renderBackup = (b: BackupState['list'][number]) => <div className="set-item status-backup-file" key={b.name}>
           <span><b className="num">{date(b.at)}</b><small>{bytes(b.size)} · {T.backup.kinds[b.kind]}</small></span>
           <MenuButton icon={<IconMore />} label={S.backupActions(date(b.at))} title={S.backupActions(date(b.at))} items={[
             { key: 'download', label: W.download, hint: S.downloadHint, href: `/api/admin/backups/${encodeURIComponent(b.name)}`, download: true },
             { key: 'restore', label: T.backup.restore, hint: S.restoreAbout, danger: true, disabled: busy, onSelect: () => { setSure(b.name); setPw(''); setBackupError(null); } },
           ]} />
           {sure === b.name && <form className="set-form backup-sure" onSubmit={e => {
             e.preventDefault(); if (!pw || busy) return;
             setBusy(true); setBackupError(null);
             api.backupRestore(b.name, pw).then(() => setRestarting(true)).catch(x => setBackupError(x instanceof ApiError ? x.code : 'failed')).finally(() => setBusy(false));
           }}>
             <p className="set-note">{T.backup.sure(date(b.at))}</p>
             <div className="set-fields">
               <div className="field"><label htmlFor={`bk-pw-${b.name}`}>{T.backup.password}</label><input id={`bk-pw-${b.name}`} className="input" type="password" required autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} /></div>
               <button type="submit" className="btn danger" disabled={busy || !pw}>{T.backup.restoreNow}</button>
               <button type="button" className="btn" disabled={busy} onClick={() => setSure(null)}>{T.cancel}</button>
             </div>
           </form>}
         </div>;
    const loading = !data && <div className="set-row"><div className="skeleton" style={{ height: 40 }} /></div>;
    return <>
      <SettingsGroup id="server-log" title={T.securityLog.title}>
        <SecurityLog />
      </SettingsGroup>
      <SettingsGroup id="server-backups" title={W.backup}>
        {loading || (data && <SettingRow id="status-backup" title={S.backupTitle}
          about={<>{S.backupAbout} <a href={guide + '#backups-and-recovery'} target="_blank" rel="noopener noreferrer">{W.remedy}</a></>}
          summary={<span className="num">{date(data.backup.last?.at)}</span>}
          body={<>
            {facts([[W.last, date(data.backup.last?.at)], [W.attempt, data.backup.attempt ? date(data.backup.attempt.at) + ' · ' + (data.backup.attempt.ok ? W.success : W.failed) : W.unknown], [W.size, bytes(data.backup.last?.size)], [W.count, data.backup.count], [W.keep, data.backup.keep], [W.next, date(data.backup.next)]])}
            {restarting && <p className="set-note" role="status">{T.backup.restarting}</p>}
            {backupError && <p className="err-line" role="alert">{T.backup.errors[backupError] ?? T.backup.errors.failed}</p>}
            {backups && (backups.list.length ? <div className="set-list status-backups">{backups.list.slice(0, 10).map(renderBackup)}
              {backups.list.length > 10 && <details><summary>{W.allBackups(backups.list.length)}</summary>{backups.list.slice(10).map(renderBackup)}</details>}</div>
              : <p className="set-note">{T.backup.none}</p>)}
          </>}>
          {!restarting && <>
            <MenuButton label={S.backupMenu} title={W.backup} disabled={busy} items={[
              { key: 'now', label: W.now, hint: S.backupNowHint, onSelect: () => void load(true) },
              { key: 'upload', label: T.backup.upload, hint: S.uploadAbout, onSelect: () => file.current?.click() },
            ]} />
            <input ref={file} type="file" hidden accept=".gz,.db" disabled={busy} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} />
          </>}
        </SettingRow>)}
      </SettingsGroup>
      <SettingsGroup id="server-status" title={S.statusTitle}>
        {error && <div className="set-row"><p className="err-line" role="alert">{W.error}</p></div>}
        {loading || (data && <>
          <SettingRow id="status-health" title={W.health} about={S.healthAbout} summary={<span role="status">{busy ? W.loading : data.warnings.length ? useAttention : W.healthy}</span>}
            body={<>
              {!!data.warnings.length && <ul className="status-warnings">{data.warnings.map(w => <li className="status-warning" key={w}>
                {typeof W[w as keyof typeof W] === 'string' ? W[w as keyof typeof W] as string : W.unknown}{' '}{remedy(w) && <a href={remedy(w)!} target="_blank" rel="noopener noreferrer">{W.remedy}</a>}
                {w === 'syncFailed' && <span className="status-sync-links">{data.nextcloud.errors > 0 && <a href="/settings/account#a-nc">{W.nextcloud}</a>}{data.calendars.errors > 0 && <a href="/settings#s-cal">{T.calTitle}</a>}</span>}
              </li>)}</ul>}
              {facts([[W.version, data.version], [W.release, data.release?.version ?? W.unknown], [W.uptime, uptime(data.uptime)], [W.accounts, data.accounts], [W.pending, data.pending]])}
              {data.release?.update && <p className="set-note">{W.update}</p>}
            </>}>
            <button type="button" className="btn" disabled={busy} onClick={() => void load()}>{W.refresh}</button>
          </SettingRow>
          <SettingRow id="status-storage" title={W.storage} about={S.storageAbout} summary={data.storage.used == null ? W.unknown : new Intl.NumberFormat(T.locale, { style: 'percent' }).format(data.storage.used)}
            body={<>
              {data.storage.used != null && <meter className="status-meter" min={0} max={1} high={0.9} optimum={0} value={data.storage.used} aria-label={W.used} />}
              {facts([[W.data, bytes(data.storage.data)], [W.database, bytes(data.storage.database)], [W.free, bytes(data.storage.free)]])}
            </>} />
          <SettingRow id="status-connections" title={W.connections} about={S.connectionsAbout}
            body={<>
              {(['email', 'push'] as const).map(kind => {
                const configured = kind === 'email' ? data.config.smtp : data.config.vapid;
                return (!configured || results[kind]) && <p className="set-note status-test" key={kind} role="status">
                  {results[kind] ?? <>{kind === 'email' ? W.smtpDisabled : W.pushDisabled} <a href={guide + (kind === 'email' ? '#e-mail-optional' : '#mobile-reminders-and-offline-edits')} target="_blank" rel="noopener noreferrer">{W.remedy}</a></>}
                </p>;
              })}
              {facts([[W.smtp, yes(data.config.smtp)], [W.vapid, yes(data.config.vapid)], [W.appUrl, yes(data.config.appUrl)], [W.push, data.push], [W.nextcloud, data.nextcloud.count + ' · ' + W.errors + ': ' + data.nextcloud.errors], [W.lastSync, date(data.nextcloud.last)], [W.calendars, data.calendars.checked + ' · ' + W.errors + ': ' + data.calendars.errors]])}
            </>}>
            <MenuButton label={S.testMenu} title={W.connections} disabled={testing !== null} items={[
              { key: 'email', label: W.testEmail, hint: data.config.smtp ? S.testEmailHint : W.smtpDisabled, disabled: !data.config.smtp, onSelect: () => void test('email') },
              { key: 'push', label: W.testPush, hint: data.config.vapid ? S.testPushHint : W.pushDisabled, disabled: !data.config.vapid, onSelect: () => void test('push') },
            ]} />
          </SettingRow>
        </>)}
      </SettingsGroup>
    </>;
}

function SecurityLog() {
  const T = useT(), W = T.securityLog, S = T.settingsUi;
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
  return (
    <SettingRow id="server-security-log" title={S.logTitle} about={S.logAbout}
      body={<>
        {error && <p className="err-line" role="alert">{W.error}</p>}
        {!busy && !items.length && !error && <p className="set-note">{W.empty}</p>}
        {items.length > 0 && <div className="set-list">{items.map(e => <div className="set-item log-item" key={e.id}>
          <span>
            <b><time dateTime={e.at} className="num">{shortDate(toISODate(new Date(e.at)))} {new Date(e.at).toLocaleTimeString(T.locale, { hour: '2-digit', minute: '2-digit' })}</time> · {W.kinds[e.kind as keyof typeof W.kinds] || W.title}</b>
            <small>{e.actor_id && (e.actor_name || W.deleted)}{e.target_id && <> → {e.target_name || W.deleted}</>}{(e.actor_id || e.target_id) ? ' · ' : ''}<span className="num">{e.ip}</span> · {e.ua}</small>
          </span>
        </div>)}</div>}
        {more && <div className="row-actions"><button type="button" className="btn" disabled={busy} onClick={() => void load(items.at(-1)?.id)}>{W.more}</button></div>}
      </>}>
      <select className="input" aria-label={`${W.title}: ${S.logShow}`} value={group} onChange={(e) => setGroup(e.target.value)}>
        {[['', W.all], ['login.', W.login], ['admin.', W.admin], ['settings.', W.settings]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </SettingRow>
  );
}
