import { ago, clockOf, shortDate, toISODate } from '../lib/dates';
import { useEffect, useRef, useState } from 'react';
import { useAccount } from '../App';
import { useT } from '../lib/i18n';
import './server-status.css';
import type { ServerStatusData as Status } from '../lib/server-status';
import { api, ApiError, type SecurityEvent, type BackupState } from '../lib/api';
import { MenuButton, SettingRow } from '../components/SettingRow';
import { IconAlert, IconDash, IconExternal, IconMore, IconOk, IconRefresh, IconRight } from '../components/Icons';
import { SettingsGroup } from '../components/SettingsGroup';

type State = 'ok' | 'warn' | 'off';
/** A status mark drawn by shape, not colour: a check (working), a triangle (needs attention), a dash (not in use). */
const Mark = ({ state }: { state: State }) =>
  <span className="status-mark" data-state={state} aria-hidden="true">{state === 'ok' ? <IconOk /> : state === 'warn' ? <IconAlert /> : <IconDash />}</span>;
/** Where the self-hosting guide explains each warning's fix. */
const remedies: Record<string, string> = { backupOld: '#backups-and-recovery', backupFailed: '#backups-and-recovery', diskFull: '#backups-and-recovery', appUrlMissing: '#settings' };

/** The Server tab's last three groups: the security log, backups, and the server's health, storage and connections. */
export function ServerStatus() {
    const { user, source } = useAccount(), T = useT(), W = T.serverStatus, S = T.settingsUi;
    const [data, setData] = useState<Status | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(false);
    const [backups, setBackups] = useState<BackupState | null>(null);
    const [backupError, setBackupError] = useState<string | null>(null);
    const [sure, setSure] = useState<string | null>(null), [pw, setPw] = useState('');
    const [restarting, setRestarting] = useState(false);
    const file = useRef<HTMLInputElement>(null);
    // when the status was last fetched; a slow clock keeps "Checked 2 minutes ago" and the uptime current
    const [checkedAt, setCheckedAt] = useState(0), [now, setNow] = useState(() => Date.now());
    useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 30000); return () => window.clearInterval(timer); }, []);
    const fresh = (status: Status) => { setData(status); setCheckedAt(Date.now()); setNow(Date.now()); };
    useEffect(() => {
        if (!restarting) return;
        const timer = window.setInterval(() => { fetch('/api/health').then(r => { if (r.ok) location.href = '/'; }).catch(() => {}); }, 2000);
        return () => window.clearInterval(timer);
    }, [restarting]);
    async function upload(file: File) {
        setBusy(true); setBackupError(null);
        try { setBackups(await api.backupUpload(file)); fresh(await api.serverStatus()); }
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
            fresh(status); setBackups(copies);
        }
        catch { setError(true); }
        finally { setBusy(false); }
    }
    useEffect(() => { if (user.isAdmin) void load(); }, [user.isAdmin]);
    if (!user.isAdmin) return null;
    const date = (v: string | null | undefined) => {
        if (!v) return W.unknown;
        const value = new Date(v);
        return `${value.toLocaleDateString(T.locale, { day: 'numeric', month: 'short',
            ...(value.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } as const : {}) })} ${clockOf(value)}`;
    };
    const bytes = (v: number | null | undefined) => {
        if (v == null) return W.unknown;
        const unit = v < 1024 ? 0 : Math.min(3, Math.floor(Math.log(v) / Math.log(1024)));
        return new Intl.NumberFormat(T.locale, { maximumFractionDigits: 1 }).format(v / 1024 ** unit) + ' ' + ['B', 'KB', 'MB', 'GB'][unit];
    };
    const uptime = (s: number) => {
        if (s < 60) return W.startedNow;
        const m = Math.floor(s / 60), h = Math.floor(m / 60), d = Math.floor(h / 24);
        return d ? `${d} ${W.days} ${h % 24} ${W.hours}` : h ? `${h} ${W.hours} ${m % 60} ${W.minutes}` : `${m} ${W.minutes}`;
    };
    const count = (v: number) => new Intl.NumberFormat(T.locale).format(v);
    const percent = (v: number) => new Intl.NumberFormat(T.locale, { style: 'percent' }).format(v);
    const repo = source.replace(/\/$/, ''), guide = `${repo}/blob/main/docs/self-hosting.md`;
    const guideLink = (hash: string) => <a className="status-link" href={guide + hash} target="_blank" rel="noopener noreferrer">{W.remedy}<IconExternal /></a>;
    // One line of the connections checklist: mark, name, state (with a guide link while it is not set up) and an
    // optional second line; e-mail and notifications keep a live region there for their test results.
    const check = (key: string, state: State, label: string, value: string, link?: React.ReactNode, sub?: string) =>
        <li className="status-check" key={key} data-check={key}>
          <Mark state={state} />
          <span className="status-check-label">{label}</span>
          <span className="status-value"><span className="status-value-line"><span>{value}</span>{link}</span>
            {key === 'email' || key === 'push' ? <small role="status">{sub}</small> : sub && <small>{sub}</small>}</span>
        </li>;
    const facts = (rows: [string, React.ReactNode][]) => <dl className="set-facts">{rows.map(([label, value]) => <div className="status-row" key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
    const renderBackup = (b: BackupState['list'][number]) => <div className="set-item status-backup-file" key={b.name}>
           <span><b className="num">{date(b.at)}</b><small>{bytes(b.size)} · {T.backup.kinds[b.kind]}</small></span>
           <MenuButton key={busy ? "refreshing" : "ready"} icon={<IconMore />} label={S.backupActions(date(b.at))} title={S.backupActions(date(b.at))} disabled={busy} items={[
             { key: 'download', label: W.download, hint: S.downloadHint, href: `/api/admin/backups/${encodeURIComponent(b.name)}`, download: true },
             { key: 'restore', label: T.backup.restore, hint: S.restoreAbout, disabled: busy, onSelect: () => { setSure(b.name); setPw(''); setBackupError(null); } },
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
    const loading = !data && <div className="set-row" role="status"><span className="sr-only">{W.checking}</span><div className="skeleton status-loading" aria-hidden="true" /></div>;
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
        {error && <div className="set-row"><p className="err-line" role="alert">{W.error}</p>{!data && <button type="button" className="btn" disabled={busy} onClick={() => void load()}>{W.refresh}</button>}</div>}
        {loading || (data && <>
          <SettingRow id="status-health" className="status-head" inline
            title={<><Mark state={data.warnings.length ? 'warn' : 'ok'} />{data.warnings.length ? W.attentionCount(data.warnings.length) : W.allGood}</>}
            about={<span role="status">{busy ? W.checking : W.checkedAgo(ago(checkedAt, T.locale, W.justNow))}</span>}
            body={<>
              {!!data.warnings.length && <ul className="status-issues">{data.warnings.map(w => {
                const text = W.issues[w];
                return <li className="status-issue" key={w} data-issue={w}>
                  <Mark state="warn" />
                  <span className="status-issue-text"><b>{text?.title ?? W.unknown}</b>{text && <small>{text.about}</small>}</span>
                  <span className="status-issue-links">{w === 'syncFailed'
                    ? <>{data.nextcloud.errors > 0 && <a className="status-link" href="/settings/account#a-nc">{W.nextcloud}<IconRight /></a>}
                        {data.calendars.errors > 0 && <a className="status-link" href="/settings#s-cal">{W.calendarFeeds}<IconRight /></a>}</>
                    : remedies[w] && guideLink(remedies[w])}</span>
                </li>;
              })}</ul>}
              {facts([
                [W.version, <span className="status-value-line"><span className="num">{data.version}</span><span aria-hidden="true">·</span>{data.release
                  ? data.release.update
                    ? <a className="status-link" href={`${repo}/releases/tag/${encodeURIComponent(data.release.version)}`} target="_blank" rel="noopener noreferrer">{W.available(data.release.version.replace(/^v/, ''))}<IconExternal /></a>
                    : <span className="status-quiet">{W.upToDate}</span>
                  : <span className="status-quiet">{W.notChecked}</span>}</span>],
                [W.uptime, <span className="num">{uptime(data.uptime + Math.max(0, Math.floor((now - checkedAt) / 1000)))}</span>],
                [W.accounts, <span className="num">{count(data.accounts)}</span>],
                [W.pending, data.pending > 0
                  ? <a className="status-link" href="#server-signups"><span className="num">{count(data.pending)}</span> · {W.review}</a>
                  : <span className="num">{count(0)}</span>],
              ])}
            </>}>
            <button type="button" className="btn icon status-refresh" aria-label={W.refresh} title={W.refresh} aria-busy={busy} disabled={busy} onClick={() => void load()}><IconRefresh /></button>
          </SettingRow>
          <SettingRow id="status-storage" title={W.storage} about={S.storageAbout}
            body={<>
              {data.storage.used != null && <div className="status-disk">
                <div className="status-disk-line"><span>{W.disk}</span><span className="num">{W.diskUse(percent(data.storage.used), bytes(data.storage.free), bytes(data.storage.total))}</span></div>
                <meter className="status-meter" min={0} max={1} high={0.9} optimum={0} value={data.storage.used} aria-label={W.disk} aria-valuetext={percent(data.storage.used)} />
              </div>}
              {facts([[W.dataFolder, <span className="num">{bytes(data.storage.data)}</span>], [W.databaseFiles, <span className="num">{bytes(data.storage.database)}</span>]])}
            </>} />
          <SettingRow id="status-connections" title={W.connections} about={S.connectionsAbout}
            body={<ul className="status-checks">
              {check('email', data.config.smtp ? 'ok' : 'off', W.email, data.config.smtp ? W.ready : W.notSet, !data.config.smtp && guideLink('#e-mail-optional'), results.email)}
              {check('push', data.config.vapid ? 'ok' : 'off', W.devices, data.config.vapid ? `${W.ready} · ${W.deviceCount(data.push)}` : W.notSet, !data.config.vapid && guideLink('#mobile-reminders-and-offline-edits'), results.push)}
              {check('app-url', data.config.appUrl ? 'ok' : 'warn', W.appUrlName, data.config.appUrl ? W.ready : W.notSet, !data.config.appUrl && guideLink('#settings'))}
              {check('nextcloud', !data.nextcloud.count ? 'off' : data.nextcloud.errors ? 'warn' : 'ok', 'Nextcloud',
                data.nextcloud.count ? `${W.linkCount(data.nextcloud.count)} · ${data.nextcloud.errors ? W.failing(data.nextcloud.errors) : W.noErrors}` : W.noLinks,
                null, data.nextcloud.count ? (data.nextcloud.last ? W.syncedAgo(ago(data.nextcloud.last, T.locale, W.justNow)) : W.neverSynced) : undefined)}
              {check('calendars', !data.calendars.checked ? 'off' : data.calendars.errors ? 'warn' : 'ok', W.calendarFeeds,
                data.calendars.checked ? `${W.feedCount(data.calendars.checked)} · ${data.calendars.errors ? W.failing(data.calendars.errors) : W.noErrors}` : W.noFeeds)}
            </ul>}>
            <MenuButton label={S.testMenu} title={W.connections} disabled={testing !== null} items={[
              { key: 'email', label: W.testEmail, hint: data.config.smtp ? S.testEmailHint : W.smtpDisabled, disabled: !data.config.smtp, onSelect: () => void test('email') },
              { key: 'push', label: W.testPush, hint: data.config.vapid ? S.testPushHint : W.pushDisabled, disabled: !data.config.vapid, onSelect: () => void test('push') },
            ]} />
          </SettingRow>
        </>)}
      </SettingsGroup>
    </>;
}

function restoredAccountNames(event: SecurityEvent) {
  if (event.kind !== 'admin.restore-accounts' || !('detail' in event)) return '';
  const detail = event.detail;
  if (!detail || typeof detail !== 'object' || !('accounts' in detail) || !Array.isArray(detail.accounts)) return '';
  return detail.accounts.flatMap((account: unknown) => {
    if (!account || typeof account !== 'object' || !('name' in account) || !('email' in account) ||
        typeof account.name !== 'string' || typeof account.email !== 'string') return [];
    return account.name && account.name !== account.email ? `${account.name} (${account.email})` : account.email;
  }).join(', ');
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
            <b><time dateTime={e.at} className="num">{shortDate(toISODate(new Date(e.at)))} {clockOf(new Date(e.at))}</time> · {W.kinds[e.kind as keyof typeof W.kinds] || W.title}</b>
            <small>{restoredAccountNames(e) || <>{e.actor_id && (e.actor_name || W.deleted)}{e.target_id && <> → {e.target_name || W.deleted}</>}{(e.actor_id || e.target_id) ? ' · ' : ''}<span className="num">{e.ip}</span>{e.ua && <> · {e.ua.replace(/^Browser(?= ? |$)/, T.browserName)}</>}</>}</small>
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
