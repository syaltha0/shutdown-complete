import { useAccount } from '../App';
import { useEffect, useState } from 'react';
import { IconCopy, IconX } from '../components/Icons';
import { api, ApiError, type DavInfo, type NextcloudLink } from '../lib/api';
import { getLang, useT } from '../lib/i18n';
import { LoadFailed } from '../components/Common';
import { useAction } from './AccountSettings';

const ago = (iso: string) => {
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  const rtf = new Intl.RelativeTimeFormat(getLang(), { numeric: 'auto' });
  return s < 60 ? rtf.format(0, 'second') : s < 3600 ? rtf.format(-Math.round(s / 60), 'minute') : s < 86400 ? rtf.format(-Math.round(s / 3600), 'hour') : rtf.format(-Math.round(s / 86400), 'day');
};
function Copy({ text, label }: { text: string; label: string }) {
  const T = useT();
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="btn ghost sm" aria-label={label} onClick={() => { navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1600); }); }}>
      <IconCopy />{done ? T.dav.copied : T.dav.copy}
    </button>
  );
}
const Row = ({ id, title, about, children }: { id: string; title: string; about: React.ReactNode; children: React.ReactNode }) => (
  <section className="set-row" aria-labelledby={id}>
    <div className="about"><h2 id={id}>{title}</h2><p>{about}</p></div>
    <div className="set-panel">{children}</div>
  </section>
);

/**
 * Task apps over CalDAV: the address and user name to give a phone or desktop app, and a password per device (shown
 * once, revocable), since an app cannot do two-step sign-in.
 */
export function TaskApps() {
  const T = useT(), W = T.dav;
  const { source } = useAccount();
  const [info, setInfo] = useState<DavInfo | null>(null);
  const [name, setName] = useState('');
  const [fresh, setFresh] = useState<{ name: string; password: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [actionFailed, setActionFailed] = useState(false);
  const revoke = useAction();
  const load = () => { setFailed(false); api.appPasswords().then(setInfo).catch(() => setFailed(true)); };
  useEffect(load, []);
  return (
    <Row id="a-dav" title={W.appsTitle} about={<>{W.appsAbout} <a href={`${source.replace(/\/$/, '')}/blob/main/docs/self-hosting.md#task-apps-and-nextcloud`} target="_blank" rel="noopener noreferrer">{T.serverStatus.remedy}</a></>}>
      {failed ? <LoadFailed retry={load} /> : !info ? <div className="skeleton" style={{ height: 56 }} /> : (
        <>
          <dl className="dav-facts">
            <div><dt>{W.serverAddress}</dt><dd><code>{info.url}</code><Copy text={info.url} label={W.copyAddress} /></dd></div>
            <div><dt>{W.userName}</dt><dd><code>{info.user}</code></dd></div>
          </dl>
          {fresh && (
            <div className="dav-fresh" role="status">
              <p>{W.madeFor(fresh.name)}</p>
              <div className="dav-pw"><code className="num">{fresh.password}</code><Copy text={fresh.password} label={W.copyPassword} /></div>
              <p className="muted">{W.onlyNow}</p>
            </div>
          )}
          {info.passwords.length > 0 && (
            <div className="session-list">
              {info.passwords.map((p) => (
                <div className="session-row" key={p.id}>
                  <span><b>{p.name}</b><small className="num">{W.made(ago(p.created))} · {p.lastUsed ? W.lastUsed(ago(p.lastUsed)) : W.neverUsed}</small></span>
                  <button type="button" className="btn ghost icon" aria-label={W.revoke(p.name)} title={W.revoke(p.name)}
                    onClick={() => { setActionFailed(false); api.appPasswordRemove(p.id).then((r) => { setInfo(r); if (fresh?.name === p.name) setFresh(null); }).catch(() => setActionFailed(true)); }}><IconX /></button>
                </div>
              ))}
            </div>
          )}
          {info.passwords.length > 0 && <div><button type="button" className="btn" disabled={revoke.busy} onClick={() => {
            if (window.confirm(T.accountTools.revokeConfirm + '\n\n' + info.passwords.map(p => p.name).join('\n'))) revoke.run(async () => { setInfo(await api.appPasswordsRevoke()); setFresh(null); });
          }}>{T.accountTools.revokeAll}</button></div>}
          {revoke.error && <p className="err-line" role="alert">{T.somethingWrong}</p>}
          <form className="inline-form" onSubmit={(e) => {
            e.preventDefault();
            const n = name.trim();
            if (!n) return;
            setBusy(true); setActionFailed(false);
            api.appPasswordAdd(n).then((r) => { setInfo(r); setFresh({ name: n, password: r.password }); setName(''); }).catch(() => setActionFailed(true)).finally(() => setBusy(false));
          }}>
            <div className="field"><label htmlFor="a-dav-name">{W.deviceName}</label>
              <input id="a-dav-name" className="input" maxLength={80} placeholder={W.devicePh} value={name} onChange={(e) => setName(e.target.value)} /></div>
            {actionFailed && <p className="err-line" role="alert">{T.somethingWrong}</p>}
            <div><button className="btn primary" type="submit" disabled={busy || !name.trim()}>{W.makePassword}</button></div>
          </form>
        </>
      )}
    </Row>
  );
}

/** The link to a Nextcloud: made with its address, a user name and an app password from it; synced every few minutes. */
export function Nextcloud() {
  const T = useT(), W = T.dav;
  const { source } = useAccount();
  const [link, setLink] = useState<NextcloudLink | null | undefined>(undefined);
  const [url, setUrl] = useState('');
  const [user, setUser] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => { setFailed(false); api.nextcloud().then(setLink).catch(() => setFailed(true)); };
  useEffect(load, []);
  const said = (code: string | null | undefined) => (code ? W.errors[code] ?? W.errors.failed : null);
  const act = (fn: () => Promise<NextcloudLink | null>) => {
    setBusy(true); setError(null);
    fn().then(setLink).catch((e) => setError(e instanceof ApiError ? e.code : 'failed')).finally(() => setBusy(false));
  };
  return (
    <Row id="a-nc" title={W.ncTitle} about={<>{W.ncAbout} <a href={`${source.replace(/\/$/, '')}/blob/main/docs/self-hosting.md#task-apps-and-nextcloud`} target="_blank" rel="noopener noreferrer">{T.serverStatus.remedy}</a></>}>
      {failed ? <LoadFailed retry={load} /> : link === undefined ? <div className="skeleton" style={{ height: 56 }} /> : link ? (
        <div className="dav-linked">
          <p><b>{W.linkedTo(link.url)}</b><small className="num">{W.as(link.username)} · {W.listsN(link.lists)}{link.lastSync ? ` · ${W.synced(ago(link.lastSync))}` : ''}</small></p>
          {link.error && <p className="err-line" role="alert">{said(link.error)} <a href={`${source.replace(/\/$/, '')}/blob/main/docs/self-hosting.md#task-apps-and-nextcloud`} target="_blank" rel="noopener noreferrer">{T.serverStatus.remedy}</a></p>}
          <div className="row-actions">
            <button type="button" className="btn" disabled={busy} onClick={() => act(() => api.nextcloudSync())}>{busy ? W.syncing : W.syncNow}</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => act(() => api.nextcloudUnlink())}>{W.unlink}</button>
          </div>
          {link.history?.length > 0 && <section aria-label={W.syncLog.last}>
            {link.history.map((run, index) => <details key={run.at}>
              <summary>{index === 0 ? W.syncLog.last : W.syncLog.previous} · {new Date(run.at).toLocaleString(getLang())} · {run.ok ? W.syncLog.success : W.syncLog.failed}</summary>
              <p className="muted">{W.syncLog.duration}: {run.durationMs}</p>
              <p className="muted">{W.syncLog.counts}</p>
              <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', fontSize: '0.85rem' }}>
                <thead><tr>{[W.syncLog.list, W.syncLog.received, W.syncLog.sent, W.syncLog.deleted, W.syncLog.skipped].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
                <tbody>{run.lists.map(l => <tr key={l.id}><th scope="row">{l.name}</th><td>{l.received}</td><td>{l.sent}</td><td>{l.deleted}</td><td>{l.skipped}</td></tr>)}</tbody>
              </table></div>
              {run.errors.map((e, n) => <p className="err-line" key={n}>{run.lists.find(l => l.id === e.listId)?.name} · {e.title || W.syncLog.unknown} · {said(e.reason)}{e.status ? ' (' + e.status + ')' : ''}</p>)}
              {run.error && !run.errors.length && <p className="err-line">{said(run.error)} <a href={`${source.replace(/\/$/, '')}/blob/main/docs/self-hosting.md#task-apps-and-nextcloud`} target="_blank" rel="noopener noreferrer">{T.serverStatus.remedy}</a></p>}
              {index === 0 && <button type="button" className="btn" disabled={busy} onClick={() => act(() => api.nextcloudSync())}>{W.syncLog.retry}</button>}
            </details>)}
          </section>}
          {error && <p className="err-line" role="alert">{said(error)} <a href={`${source.replace(/\/$/, '')}/blob/main/docs/self-hosting.md#task-apps-and-nextcloud`} target="_blank" rel="noopener noreferrer">{T.serverStatus.remedy}</a></p>}

          <p className="muted">{W.howItSyncs}</p>
          <p className="muted">{W.duplicateWarning}</p>
          {link.routes.map(route => <label className="session-row" key={route.id}>
            <span>{route.name}<small>{W.viaNextcloud}</small></span>
            <span><input type="checkbox" checked={route.published} disabled={busy} onChange={e => act(() => api.nextcloudPublish(route.id, e.target.checked))} />{W.publishDirect}</span>
          </label>)}
        </div>
      ) : (
        <form className="inline-form" onSubmit={(e) => { e.preventDefault(); act(() => api.nextcloudLink({ url: url.trim(), username: user.trim(), password: pw.trim() })); }}>
          <div className="field"><label htmlFor="a-nc-url">{W.ncAddress}</label>
            <input id="a-nc-url" className="input" type="url" inputMode="url" autoComplete="url" placeholder="https://cloud.example.org" value={url} onChange={(e) => setUrl(e.target.value)} /></div>
          <div className="field"><label htmlFor="a-nc-user">{W.ncUser}</label>
            <input id="a-nc-user" className="input" autoComplete="off" autoCapitalize="off" value={user} onChange={(e) => setUser(e.target.value)} /></div>
          <div className="field"><label htmlFor="a-nc-pw">{W.ncPassword}</label>
            <input id="a-nc-pw" className="input" type="password" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} />
            <span className="hint">{W.ncPasswordHint}</span></div>
          {error && <p className="err-line" role="alert">{said(error)} <a href={`${source.replace(/\/$/, '')}/blob/main/docs/self-hosting.md#task-apps-and-nextcloud`} target="_blank" rel="noopener noreferrer">{T.serverStatus.remedy}</a></p>}
          <div><button className="btn primary" type="submit" disabled={busy || !url.trim() || !user.trim() || !pw.trim()}>{busy ? W.linking : W.link}</button></div>
        </form>
      )}
    </Row>
  );
}
