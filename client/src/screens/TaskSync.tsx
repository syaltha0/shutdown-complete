import { confirmAction } from '../components/ConfirmDialog';
import { useAccount } from '../App';
import { refreshCalendars, viewerZone } from '../lib/calendar';
import { useEffect, useState } from 'react';
import { IconCopy, IconX } from '../components/Icons';
import { api, ApiError, type ApiTokenScope, type ApiTokensInfo, type DavInfo, type NextcloudLink } from '../lib/api';
import { getLang, useT } from '../lib/i18n';
import { LoadFailed } from '../components/Common';
import { useAction } from './AccountSettings';
import { SettingDisclosure, Switch } from '../components/SettingRow';

const ago = (iso: string) => {
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  const rtf = new Intl.RelativeTimeFormat(getLang(), { numeric: 'auto' });
  return s < 60 ? rtf.format(0, 'second') : s < 3600 ? rtf.format(-Math.round(s / 60), 'minute') : s < 86400 ? rtf.format(-Math.round(s / 3600), 'hour') : rtf.format(-Math.round(s / 86400), 'day');
};
function Copy({ text, label }: { text: string; label: string }) {
  const T = useT();
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="btn" aria-label={label} onClick={() => { navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1600); }); }}>
      <IconCopy />{done ? T.dav.copied : T.dav.copy}
    </button>
  );
}
const Guide = () => {
  const T = useT();
  const { source } = useAccount();
  return <a href={`${source.replace(/\/$/, '')}/blob/main/docs/self-hosting.md#task-apps-and-nextcloud`} target="_blank" rel="noopener noreferrer">{T.serverStatus.remedy}</a>;
};

/**
 * Task apps over CalDAV: the address and user name to give a phone or desktop app, and a password per device (shown
 * once, revocable), since an app cannot do two-step sign-in.
 */
export function TaskApps() {
  const T = useT(), W = T.dav, S = T.settingsUi;
  const [info, setInfo] = useState<DavInfo | null>(null);
  const [name, setName] = useState('');
  const [fresh, setFresh] = useState<{ name: string; password: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [actionFailed, setActionFailed] = useState(false);
  const revoke = useAction();
  const load = () => { setFailed(false); api.appPasswords().then(setInfo).catch(() => setFailed(true)); };
  useEffect(load, []);
  const list = failed ? <LoadFailed retry={load} /> : info && (info.passwords.length > 0 || fresh) ? <>
    {fresh && (
      <div className="dav-fresh" role="status">
        <p>{W.madeFor(fresh.name)}</p>
        <div className="dav-pw"><code className="num">{fresh.password}</code><Copy text={fresh.password} label={W.copyPassword} /></div>
        <p className="muted">{W.onlyNow}</p>
      </div>
    )}
    {info.passwords.length > 0 && (
      <div className="set-list">
        {info.passwords.map((p) => (
          <div className="set-item session-row" key={p.id}>
            <span><b>{p.name}</b><small className="num">{W.made(ago(p.created))} · {p.lastUsed ? W.lastUsed(ago(p.lastUsed)) : W.neverUsed}</small></span>
            <button type="button" className="btn ghost icon" aria-label={W.revoke(p.name)} title={W.revoke(p.name)} disabled={revoke.busy}
              onClick={() => { setActionFailed(false); void revoke.run(async () => { setInfo(await api.appPasswordRemove(p.id)); if (fresh?.name === p.name) setFresh(null); }); }}><IconX /></button>
          </div>
        ))}
      </div>
    )}
    {revoke.error && <p className="err-line" role="alert">{T.somethingWrong}</p>}
  </> : null;
  return (
    <SettingDisclosure id="a-dav" title={W.appsTitle} about={<>{S.davAbout} <Guide /></>} summary={info ? S.davSummary(info.passwords.length) : undefined} action={S.setUp} list={list}
      actions={info && info.passwords.length > 0 && <button type="button" className="btn" disabled={revoke.busy} onClick={async () => {
        if (await confirmAction(T.accountTools.revokeConfirm, info.passwords.map(p => p.name).join('\n'), T.accountTools.revokeAll, T.cancel)) revoke.run(async () => { setInfo(await api.appPasswordsRevoke()); setFresh(null); });
      }}>{T.accountTools.revokeAll}</button>}>
      {!info ? <div className="skeleton" style={{ height: 56 }} /> : <>
        <dl className="set-facts one">
          <div className="set-address"><dt>{W.serverAddress}</dt><dd><code>{info.url}</code><Copy text={info.url} label={W.copyAddress} /></dd></div>
          <div><dt>{W.userName}</dt><dd><code>{info.user}</code></dd></div>
        </dl>
        <form className="set-fields" onSubmit={(e) => {
          e.preventDefault();
          const n = name.trim();
          if (!n) return;
          setBusy(true); setActionFailed(false);
          api.appPasswordAdd(n).then((r) => { setInfo(r); setFresh({ name: n, password: r.password }); setName(''); }).catch(() => setActionFailed(true)).finally(() => setBusy(false));
        }}>
          <div className="field grow"><label htmlFor="a-dav-name">{W.deviceName}</label>
            <input id="a-dav-name" className="input" maxLength={80} placeholder={W.devicePh} value={name} onChange={(e) => setName(e.target.value)} /></div>
          <button className="btn primary" type="submit" disabled={busy || !name.trim()}>{W.makePassword}</button>
        </form>
        {actionFailed && <p className="err-line" role="alert">{T.somethingWrong}</p>}
      </>}
    </SettingDisclosure>
  );
}

/**
 * Scoped API tokens for self-hosted automations: capture (POST /api/v1/tasks) or read (GET /api/v1/tasks).
 */
export function ApiTokens() {
  const T = useT(), W = T.dav, S = T.settingsUi;
  const [info, setInfo] = useState<ApiTokensInfo | null>(null);
  const [name, setName] = useState('');
  const [scope, setScope] = useState<ApiTokenScope>('capture');
  const [fresh, setFresh] = useState<{ name: string; token: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [actionFailed, setActionFailed] = useState(false);
  const revoke = useAction();
  const load = () => { setFailed(false); api.apiTokens().then(setInfo).catch(() => setFailed(true)); };
  useEffect(load, []);
  const scopeLabel = (sc: ApiTokenScope) => sc === 'capture' ? W.apiScopeCaptureShort : W.apiScopeReadShort;
  const list = failed ? <LoadFailed retry={load} /> : info && (info.tokens.length > 0 || fresh) ? <>
    {fresh && (
      <div className="dav-fresh" role="status">
        <p>{W.apiTokenMadeFor(fresh.name)}</p>
        <div className="dav-pw"><code className="num">{fresh.token}</code><Copy text={fresh.token} label={W.apiTokenCopy} /></div>
        <p className="muted">{W.apiTokenOnlyNow}</p>
      </div>
    )}
    {info.tokens.length > 0 && (
      <div className="set-list">
        {info.tokens.map((t) => (
          <div className="set-item session-row" key={t.id}>
            <span><b>{t.name}</b> <small>({scopeLabel(t.scope)})</small><small className="num">{W.made(ago(t.created))} · {t.lastUsed ? W.lastUsed(ago(t.lastUsed)) : W.neverUsed}</small></span>
            <button type="button" className="btn ghost icon" aria-label={W.apiTokenRevoke(t.name)} title={W.apiTokenRevoke(t.name)} disabled={revoke.busy}
              onClick={() => { setActionFailed(false); void revoke.run(async () => { setInfo(await api.apiTokenRemove(t.id)); if (fresh?.name === t.name) setFresh(null); }); }}><IconX /></button>
          </div>
        ))}
      </div>
    )}
    {revoke.error && <p className="err-line" role="alert">{T.somethingWrong}</p>}
  </> : null;
  return (
    <SettingDisclosure id="a-api-tokens" title={W.apiTokensTitle} about={S.apiTokensAbout} summary={info ? S.apiTokensSummary(info.tokens.length) : undefined} action={S.setUp} list={list}
      actions={info && info.tokens.length > 0 && <button type="button" className="btn" disabled={revoke.busy} onClick={async () => {
        if (await confirmAction(W.apiTokensRevokeConfirm, info.tokens.map((t) => t.name).join('\n'), T.accountTools.revokeAll, T.cancel)) revoke.run(async () => { setInfo(await api.apiTokensRevoke()); setFresh(null); });
      }}>{T.accountTools.revokeAll}</button>}>
      {!info ? <div className="skeleton" style={{ height: 56 }} /> : <>
        <dl className="set-facts one">
          <div className="set-address"><dt>{W.apiTokensEndpoint}</dt><dd><code>{info.url}</code><Copy text={info.url} label={W.copyAddress} /></dd></div>
        </dl>
        <form className="set-fields" onSubmit={(e) => {
          e.preventDefault();
          const n = name.trim();
          if (!n) return;
          setBusy(true); setActionFailed(false);
          api.apiTokenAdd(n, scope).then((r) => { setInfo(r); setFresh({ name: n, token: r.token }); setName(''); }).catch(() => setActionFailed(true)).finally(() => setBusy(false));
        }}>
          <div className="field grow"><label htmlFor="a-api-tok-name">{W.apiTokenName}</label>
            <input id="a-api-tok-name" className="input" maxLength={80} placeholder={W.apiTokenPh} value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="field"><label htmlFor="a-api-tok-scope">{W.apiTokenScope}</label>
            <select id="a-api-tok-scope" className="input" value={scope} onChange={(e) => setScope(e.target.value as ApiTokenScope)}>
              <option value="capture">{W.apiScopeCapture}</option>
              <option value="read">{W.apiScopeRead}</option>
            </select></div>
          <button className="btn primary" type="submit" disabled={busy || !name.trim()}>{W.apiTokenMake}</button>
        </form>
        {actionFailed && <p className="err-line" role="alert">{T.somethingWrong}</p>}
      </>}
    </SettingDisclosure>
  );
}

/** The link to a Nextcloud: made with its address, a user name and an app password from it; synced every few minutes. */
export function Nextcloud() {
  const T = useT(), W = T.dav, S = T.settingsUi;
  const [link, setLink] = useState<NextcloudLink | null | undefined>(undefined);
  const [url, setUrl] = useState('');
  const [user, setUser] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const { refresh } = useAccount();
  const load = () => { setFailed(false); api.nextcloud().then(setLink).catch(() => setFailed(true)); };
  useEffect(load, []);
  const said = (code: string | null | undefined) => (code ? W.errors[code] ?? W.errors.failed : null);
  const act = (fn: () => Promise<NextcloudLink | null>) => {
    setBusy(true); setError(null);
    // its calendars show on other screens: they ask again after any change here
    fn().then((l) => { setLink(l); refresh(); refreshCalendars(); }).catch((e) => setError(e instanceof ApiError ? e.code : 'failed')).finally(() => setBusy(false));
  };
  const host = link ? (() => { try { return new URL(link.url).host; } catch { return link.url; } })() : '';
  return (
    <SettingDisclosure id="a-nc" title={W.ncTitle} about={<>{S.ncAbout} <Guide /></>} summary={link === undefined ? undefined : link ? host : S.ncNotLinked} action={link ? S.edit : S.setUp}
      list={failed ? <LoadFailed retry={load} /> : link?.error ? <p className="err-line" role="alert">{said(link.error)} <Guide /></p> : null}
      actions={link && <button type="button" className="btn" disabled={busy} onClick={() => act(() => api.nextcloudSync())}>{busy ? W.syncing : W.syncNow}</button>}>
      {link === undefined ? <div className="skeleton" style={{ height: 56 }} /> : link ? (
        <div className="dav-linked">
          <p><b>{W.linkedTo(link.url)}</b><small className="num">{W.as(link.username)} · {W.listsN(link.lists)}{link.lastSync ? ` · ${W.synced(ago(link.lastSync))}` : ''}</small></p>
          <div className="set-subs narrow">
            <label className="set-sub"><span><b>{W.planSync}</b><small id="a-nc-plan-about">{W.planSyncAbout}</small></span>
              <Switch aria-label={W.planSync} aria-describedby="a-nc-plan-about" checked={link.plan} disabled={busy} onChange={e => act(() => api.nextcloudChoose({ plan: e.target.checked, timezone: viewerZone() }))} /></label>
          </div>
          {link.calendars.length > 0 && <div className="set-subs narrow" role="group" aria-labelledby="a-nc-cals">
            <p className="set-note"><b id="a-nc-cals">{W.ncCalendars}</b> {W.ncCalendarsAbout}</p>
            {link.calendars.map(cal => <label className="set-sub" key={cal.id}><b>{cal.name}</b>
              <Switch aria-label={cal.name} checked={cal.shown} disabled={busy} onChange={e => act(() => api.nextcloudChoose({ id: cal.id, shown: e.target.checked, timezone: viewerZone() }))} /></label>)}
          </div>}
          <p className="set-note">{W.howItSyncs} {W.duplicateWarning}</p>
          {link.routes.length > 0 && <div className="set-list">{link.routes.map(route => <label className="set-item switch-item" key={route.id}>
            <span><b>{route.name}</b><small>{W.viaNextcloud} · {W.publishDirect}</small></span>
            <Switch aria-label={`${route.name}: ${W.publishDirect}`} checked={route.published} disabled={busy} onChange={e => act(() => api.nextcloudPublish(route.id, e.target.checked))} />
          </label>)}</div>}
          {link.history?.length > 0 && <section className="set-history" aria-label={W.syncLog.last}>
            {link.history.map((run, index) => <details key={run.at}>
              <summary>{index === 0 ? W.syncLog.last : W.syncLog.previous} · {new Date(run.at).toLocaleString(getLang())} · {run.ok ? W.syncLog.success : W.syncLog.failed}</summary>
              <p className="muted">{W.syncLog.duration}: {run.durationMs}</p>
              <p className="muted">{W.syncLog.counts}</p>
              <div style={{ overflowX: 'auto' }}><table className="set-table">
                <thead><tr>{[W.syncLog.list, W.syncLog.received, W.syncLog.sent, W.syncLog.deleted, W.syncLog.skipped].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
                <tbody>{run.lists.map(l => <tr key={l.id}><th scope="row">{l.name}</th><td>{l.received}</td><td>{l.sent}</td><td>{l.deleted}</td><td>{l.skipped}</td></tr>)}</tbody>
              </table></div>
              {run.errors.map((e, n) => <p className="err-line" key={n}>{run.lists.find(l => l.id === e.listId)?.name} · {e.title || W.syncLog.unknown} · {said(e.reason)}{e.status ? ' (' + e.status + ')' : ''}</p>)}
              {run.error && !run.errors.length && <p className="err-line">{said(run.error)} <Guide /></p>}
              {index === 0 && <button type="button" className="btn" disabled={busy} onClick={() => act(() => api.nextcloudSync())}>{W.syncLog.retry}</button>}
            </details>)}
          </section>}
          {error && <p className="err-line" role="alert">{said(error)} <Guide /></p>}
          <div className="row-actions"><button type="button" className="btn" disabled={busy} onClick={() => act(() => api.nextcloudUnlink())}>{W.unlink}</button></div>
        </div>
      ) : (
        <form className="set-form" onSubmit={(e) => { e.preventDefault(); act(() => api.nextcloudLink({ url: url.trim(), username: user.trim(), password: pw.trim(), timezone: viewerZone() })); }}>
          <div className="set-fields">
            <div className="field grow"><label htmlFor="a-nc-url">{W.ncAddress}</label>
              <input id="a-nc-url" className="input" type="url" inputMode="url" autoComplete="url" placeholder="https://cloud.example.org" value={url} onChange={(e) => setUrl(e.target.value)} /></div>
            <div className="field"><label htmlFor="a-nc-user">{W.ncUser}</label>
              <input id="a-nc-user" className="input" autoComplete="off" autoCapitalize="off" value={user} onChange={(e) => setUser(e.target.value)} /></div>
            <div className="field"><label htmlFor="a-nc-pw">{W.ncPassword}</label>
              <input id="a-nc-pw" className="input" type="password" autoComplete="off" value={pw} aria-describedby="a-nc-pw-hint" onChange={(e) => setPw(e.target.value)} /></div>
          </div>
          <p className="set-note" id="a-nc-pw-hint">{W.ncPasswordHint}</p>
          {error && <p className="err-line" role="alert">{said(error)} <Guide /></p>}
          <div className="row-actions"><button className="btn primary" type="submit" disabled={busy || !url.trim() || !user.trim() || !pw.trim()}>{busy ? W.linking : W.link}</button></div>
        </form>
      )}
    </SettingDisclosure>
  );
}
