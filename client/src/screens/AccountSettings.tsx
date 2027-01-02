import { SkRows } from '../components/Skeleton';
import { settingMetadata } from '../lib/settingMetadata';
import { ActionRow, MenuButton, SettingDisclosure, SettingRow as Row } from '../components/SettingRow';
import { SettingsGroup } from '../components/SettingsGroup';
import { SettingsIndex } from '../components/SettingsIndex';
import { CalendarPublication } from './Publication';
import { useEffect, useState } from 'react';
import { useAccount } from '../App';
import { api, ApiError, type SessionInfo } from '../lib/api';
import { getLang, useT } from '../lib/i18n';
import { authError, useA } from '../lib/i18n-auth';
import { addPasskey, deviceName, passkeysSupported } from '../lib/passkey';
import { PasswordMeter, passwordOk } from './Auth';
import { IconX } from '../components/Icons';
import { ago } from '../lib/dates';
import { ApiTokens, Nextcloud, TaskApps } from './TaskSync';
import { useSettingsDraft } from '../lib/settingsDraft';

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  async function run(fn: () => Promise<void>) {
    setBusy(true); setError(null); setDone(false);
    try { await fn(); setDone(true); } catch (e) { setError(e instanceof ApiError ? e.code : 'other'); } finally { setBusy(false); }
  }
  return { busy, error, done, run, setError };
}

export function AccountSettings() {
  const A = useA();
  const T = useT(), W = T.settingsUi;
  const { user, refresh } = useAccount();
  const [name, setName] = useState(user.name);
  const nameA = useAction();
  const [savedName, setSavedName] = useState(user.name);
  useSettingsDraft('account-name', name !== savedName, async () => { await api.updateAccount({ name }); setSavedName(name); refresh(); }, () => setName(savedName));
  const outA = useAction();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const pwA = useAction();
  const [delPw, setDelPw] = useState('');
  const delA = useAction();

  return (
    <div className="settings-layout"><SettingsIndex label={T.sectionNav} groups={(['profile', 'security', 'sessions', 'apps', 'danger'] as const).map(key => ({ id: 'account-' + key, label: T.settingGroups[key] }))} /><div className="settings" tabIndex={0}>
      <SettingsGroup id="account-profile" title={T.settingGroups.profile}>
        <SettingDisclosure id="a-account" {...settingMetadata()['a-account']} summary={user.name} className="set-account-name">
          <form className="set-fields" onSubmit={(e) => e.preventDefault()}>
            <div className="field grow"><label htmlFor="a-name">{A.name}</label>
              <input id="a-name" className="input" value={name} autoComplete="name" disabled={nameA.busy} onChange={(e) => setName(e.target.value)} /></div>
          </form>
          {nameA.error && <p className="err-line" role="alert">{authError(nameA.error)}</p>}
          {nameA.done && <p className="ok-line" role="status">{A.saved}</p>}
        </SettingDisclosure>
        <EmailChange />
        <ActionRow id="a-signout" {...settingMetadata()['a-signout']} disabled={outA.busy} body={outA.error && <p className="err-line" role="alert">{authError(outA.error)}</p>}
          onClick={() => outA.run(async () => { await api.logout(); location.href = '/login'; })} />
      </SettingsGroup>
      <SettingsGroup id="account-security" title={T.settingGroups.security}>
        <SettingDisclosure id="a-pw" {...settingMetadata()['a-pw']} action={W.change}>
          <form className="set-form" onSubmit={(e) => { e.preventDefault(); pwA.run(async () => { await api.changePassword(cur, next); setCur(''); setNext(''); }); }}>
            <div className="set-fields">
              <div className="field"><label htmlFor="a-cur">{A.currentPassword}</label>
                <input id="a-cur" className="input" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></div>
              <div className="field"><label htmlFor="a-new">{A.newPassword}</label>
                <input id="a-new" className="input" type="password" autoComplete="new-password" value={next} aria-describedby="a-new-rules" onChange={(e) => setNext(e.target.value)} /></div>
              <PasswordMeter id="a-new-rules" value={next} email={user.email} name={user.name} />
              <button className="btn primary" type="submit" disabled={pwA.busy || !cur || !passwordOk(next, user.email, user.name)}>{A.changePassword}</button>
            </div>
            {pwA.error && <p className="err-line" role="alert">{authError(pwA.error)}</p>}
            {pwA.done && <p className="ok-line" role="status">{A.passwordChanged}</p>}
          </form>
        </SettingDisclosure>
        <Passkeys />
        <TwoStep />
      </SettingsGroup>
      <SettingsGroup id="account-sessions" title={T.settingGroups.sessions}>
        <Sessions />
      </SettingsGroup>
      <SettingsGroup id="account-apps" title={T.settingGroups.apps}>
        <CalendarPublication />
        <TaskApps />
        <ApiTokens />
        <Nextcloud />
      </SettingsGroup>
      <SettingsGroup id="account-danger" title={T.settingGroups.danger}>
        <SettingDisclosure id="a-del" {...settingMetadata()['a-del']} action={W.deleteOpen} className="danger-zone">
          <p className="set-note">{A.deleteAbout} <a href="/api/export" download>{T.accountTools.exportFirst}</a></p>
          <form className="set-fields" onSubmit={(e) => { e.preventDefault(); delA.run(async () => { await api.deleteAccount(delPw); location.href = '/login'; }); }}>
            <div className="field"><label htmlFor="a-del-pw">{A.passwordToConfirm}</label>
              <input id="a-del-pw" className="input" type="password" autoComplete="current-password" value={delPw} onChange={(e) => setDelPw(e.target.value)} /></div>
            <button className="btn danger" type="submit" disabled={delA.busy || !delPw}>{A.deleteConfirm}</button>
          </form>
          {delA.error && <p className="err-line" role="alert">{authError(delA.error)}</p>}
        </SettingDisclosure>
      </SettingsGroup>
    </div></div>
  );
}

function EmailChange() {
  const { mail, user } = useAccount();
  const T = useT(), W = T.settingsUi, E = T.emailChange;
  const A = useA();
  const row = settingMetadata()['a-email'];
  const [email, setEmail] = useState('');
  const [current, setCurrent] = useState('');
  const change = useAction();

  return (
    <SettingDisclosure id="a-email" {...row} className="set-email-change" about={mail ? row.about : E.mailRequired}
      summary={<span className="num">{user.email}</span>} action={W.change} disabled={!mail}>
      <form className="set-form" onSubmit={(event) => {
        event.preventDefault();
        if (change.busy) return;
        change.run(async () => {
          await api.changeEmail(email.trim(), current);
          setEmail('');
        });
        setCurrent('');
      }}>
        <div className="set-fields">
          <div className="field">
            <label htmlFor="a-email-new">{E.newAddress}</label>
            <input id="a-email-new" className="input" type="email" autoComplete="email" maxLength={254} required
              value={email} disabled={change.busy} onChange={(event) => setEmail(event.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="a-email-password">{A.currentPassword}</label>
            <input id="a-email-password" className="input" type="password" autoComplete="current-password" required
              value={current} disabled={change.busy} onChange={(event) => setCurrent(event.target.value)} />
          </div>
          <button className="btn primary" type="submit" disabled={change.busy || !email.trim() || !current}>{E.send}</button>
        </div>
        {change.error && <p className="err-line" role="alert">{E.errors[change.error as keyof typeof E.errors] ?? authError(change.error)}</p>}
        {change.done && <p className="ok-line" role="status">{E.sent}</p>}
      </form>
    </SettingDisclosure>
  );
}

function Passkeys() {
  const T = useT(), W = T.settingsUi;
  const A = useA();
  const [list, setList] = useState<{ id: string; name: string; created: string; lastUsed: string | null }[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const rename = useAction();
  const act = useAction();
  const load = () => api.passkeys().then(setList).catch(() => setList([]));
  useEffect(() => { load(); }, []);
  const lang = getLang();
  const supported = passkeysSupported();
  const body = <>
    {list && list.length > 0 && <div className="set-list">
      {list.map((p) => (
        <div className="set-item session-row" key={p.id}>
          <span><b>{displayDevice(p.name, T)}</b><small className="num">{A.signedInAt(ago(p.created, lang, A.justNow))} · {p.lastUsed ? A.passkeyLast(ago(p.lastUsed, lang, A.justNow)) : A.passkeyNever}</small></span>
          {editing === p.id ? <form className="row-actions" onSubmit={e => { e.preventDefault(); rename.run(async () => { await api.passkeyRename(p.id, draft.trim()); await load(); setEditing(null); }); }}>
            <input className="input" autoFocus aria-label={T.accountTools.passkeyName} maxLength={60} value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setEditing(null); }} />
            <button className="btn primary" disabled={rename.busy || !draft.trim() || draft.trim().length > 60}>{A.saveName}</button>
            <button className="btn" type="button" disabled={rename.busy} onClick={() => setEditing(null)}>{A.cancel}</button>
          </form> : <div className="row-actions">
            <button type="button" className="btn" disabled={rename.busy} onClick={() => { setDraft(p.name); setEditing(p.id); rename.setError(null); }}>{T.accountTools.rename}</button>
            <button type="button" className="btn ghost icon" aria-label={A.removePasskey(p.name)} title={A.removePasskey(p.name)} onClick={() => act.run(async () => { await api.passkeyRemove(p.id); await load(); })}><IconX /></button>
          </div>}
        </div>
      ))}
    </div>}
    {rename.error && <p className="err-line" role="alert">{authError(rename.error)}</p>}
    {act.error && <p className="err-line" role="alert">{authError(act.error)}</p>}
    {act.done && list && list.length > 0 && <p className="ok-line" role="status">{T.passkeys.added}</p>}
  </>;
  return (
    <Row id="a-pk" {...settingMetadata()['a-pk']} summary={!supported ? W.passkeysUnsupported : list ? W.passkeysSummary(list.length) : undefined} body={list?.length || rename.error || act.error ? body : undefined}>
      {supported && <button className="btn" type="button" disabled={act.busy} onClick={() => act.run(async () => {
        try { await addPasskey(displayDevice(deviceName(), T)); } catch (err) { if (err instanceof DOMException) throw new ApiError(0, 'cancelled', { error: 'cancelled' }); throw err; }
        await load();
      })}>{T.passkeys.add}</button>}
    </Row>
  );
}

function TwoStep() {
  const A = useA();
  const T = useT(), W = T.settingsUi;
  const { user, refresh } = useAccount();
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [pw, setPw] = useState('');
  const [mode, setMode] = useState<'off' | 'codes' | null>(null);
  const [copied, setCopied] = useState(false);
  const act = useAction();

  const download = () => {
    const blob = new Blob([`Shutdown Complete — ${user.email}\n\n${codes!.join('\n')}\n`], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'shutdown-complete-recovery-codes.txt';
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const idle = !setup && !mode && !codes;
  const body = codes ? (
    <div className="set-form">
      <h4>{A.recoveryTitle}</h4>
      <p className="set-note">{A.recoveryBody}</p>
      <div className="codes num">{codes.map((c) => <span key={c}>{c}</span>)}</div>
      <div className="row-actions">
        <button type="button" className="btn" onClick={download}>{A.download}</button>
        <button type="button" className="btn" onClick={() => navigator.clipboard.writeText(codes.join('\n')).then(() => setCopied(true))}>{copied ? A.copied : A.copy}</button>
        <button type="button" className="btn primary" onClick={() => { setCodes(null); setCopied(false); refresh(); }}>{A.done}</button>
      </div>
    </div>
  ) : setup ? (
    <form className="qr-box" onSubmit={(e) => { e.preventDefault(); act.run(async () => { const r = await api.totpEnable(code); setCodes(r.recoveryCodes); setSetup(null); setCode(''); }); }}>
      <div className="qr" dangerouslySetInnerHTML={{ __html: setup.qr }} />
      <div className="set-form">
        <p>{A.scan}</p>
        <div><span className="set-note">{A.orKey}</span><div className="secret num">{setup.secret.match(/.{1,4}/g)!.join(' ')}</div></div>
        <div className="set-fields">
          <div className="field"><label htmlFor="a-code">{A.code}</label>
            <input id="a-code" className="input code-input" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} /></div>
          <div className="row-actions"><button className="btn primary" type="submit" disabled={act.busy || code.trim().length < 6}>{A.confirmCode}</button>
            <button type="button" className="btn" onClick={() => setSetup(null)}>{A.cancel}</button></div>
        </div>
        {act.error && <p className="err-line" role="alert">{authError(act.error)}</p>}
      </div>
    </form>
  ) : mode ? (
    <form className="set-form" onSubmit={(e) => {
      e.preventDefault();
      act.run(async () => {
        if (mode === 'off') { await api.totpDisable(pw); refresh(); } else { setCodes((await api.totpRecovery(pw)).recoveryCodes); }
        setPw(''); setMode(null);
      });
    }}>
      <div className="set-fields">
        <div className="field"><label htmlFor="a-2pw">{A.passwordToConfirm}</label>
          <input id="a-2pw" className="input" type="password" autoComplete="current-password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} /></div>
        <div className="row-actions"><button className={`btn${mode === 'off' ? ' danger' : ' primary'}`} type="submit" disabled={act.busy || !pw}>{mode === 'off' ? A.turnOff : A.newCodes}</button>
          <button type="button" className="btn" onClick={() => { setMode(null); setPw(''); act.setError(null); }}>{A.cancel}</button></div>
      </div>
      {act.error && <p className="err-line" role="alert">{act.error === 'wrong' ? T.emailChange.errors.wrong : authError(act.error)}</p>}
    </form>
  ) : act.error ? <p className="err-line" role="alert">{authError(act.error)}</p> : null;
  return (
    <Row id="a-2fa" {...settingMetadata()['a-2fa']} body={body}
      summary={<>{user.totp ? A.twoOn : A.twoOff}{user.totp && !codes ? ` · ${A.recoveryLeft(user.recoveryLeft)}` : ''}</>}>
      {idle && !user.totp && <button type="button" className="btn" disabled={act.busy} onClick={() => act.run(async () => setSetup(await api.totpStart()))}>{A.turnOn}</button>}
      {idle && user.totp && <MenuButton label={W.manage} title={A.twoStep} items={[
        { key: 'codes', label: A.newCodes, hint: W.newCodesHint, onSelect: () => setMode('codes') },
        { key: 'off', label: A.turnOff, hint: W.turnOffHint, onSelect: () => setMode('off') },
      ]} />}
    </Row>
  );
}

function Sessions() {
  const T = useT(), W = T.settingsUi;
  const A = useA();
  const [list, setList] = useState<SessionInfo[] | null>(null);
  const act = useAction();
  const load = () => api.sessions().then(setList).catch(() => setList([]));
  useEffect(() => { load(); }, []);
  const lang = getLang();
  return (
    <Row id="a-sessions" {...settingMetadata()['a-sessions']} summary={list ? W.sessionsSummary(list.length) : undefined}
      body={<>
        {!list ? <SkRows n={2} two end /> : (
          <div className="set-list">
            {list.map((s) => (
              <div className="set-item session-row" key={s.id}>
                <span>
                  <b>{displayDevice(s.device, T)}</b>{s.current && <span className="badge">{A.thisDevice}</span>}
                  <small className="num">{A.lastActive(ago(s.lastSeen, lang, A.justNow))} · {A.signedInAt(ago(s.created, lang, A.justNow))} · {s.ip}{s.remember ? ` · ${A.remembered}` : ''}</small>
                </span>
                {!s.current && <button type="button" className="btn" onClick={() => act.run(async () => { await api.endSession(s.id); await load(); })}>{A.signOutDevice}</button>}
              </div>
            ))}
          </div>
        )}
        {act.error && <p className="err-line" role="alert">{authError(act.error)}</p>}
      </>}>
      {list && list.length > 1 && <button type="button" className="btn" onClick={() => act.run(async () => { await api.endOtherSessions(); await load(); })}>{A.signOutOthers}</button>}
    </Row>
  );
}

function displayDevice(name: string, T: ReturnType<typeof useT>) {
  if (!/^(Browser|Chrome|Edge|Firefox|Safari)( on (Windows|Mac|Linux|Android|iPhone))?$/.test(name)) return name;
  const [br, os] = name.split(' on ');
  const browser = br === 'Browser' ? T.browserName : br;
  return os ? T.deviceOn(browser, os) : browser;
}
