import { settingMetadata } from '../lib/settingMetadata';
import { ActionRow, MenuButton, SettingDisclosure, SettingRow as Row } from '../components/SettingRow';
import { SettingsGroup } from '../components/SettingsGroup';
import { SettingsIndex } from '../components/SettingsIndex';
import { Pop } from '../components/Pop';
import { confirmAction } from '../components/ConfirmDialog';
import { ServerStatus } from './ServerStatus';
import { CalendarPublication } from './Publication';
import { useEffect, useState } from 'react';
import { useAccount } from '../App';
import { api, ApiError, type AdminUser, type AdminState, type SessionInfo, type SignupMode, type PasswordPolicy } from '../lib/api';
import { getLang, useT } from '../lib/i18n';
import { authError, useA } from '../lib/i18n-auth';
import { addPasskey, deviceName, passkeysSupported } from '../lib/passkey';
import { modeName, PasswordMeter, passwordOk, setPasswordPolicy } from './Auth';
import { passwordCheck } from '../../../server/src/passwords.mjs';
import { IconX, IconMore } from '../components/Icons';
import { Segmented } from '../components/Segmented';
import { ago, clockOf } from '../lib/dates';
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
            <div className="set-fields set-password-fields">
              <div className="field"><label htmlFor="a-cur">{A.currentPassword}</label>
                <input id="a-cur" className="input" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></div>
              <div className="field"><label htmlFor="a-new">{A.newPassword}</label>
                <input id="a-new" className="input" type="password" autoComplete="new-password" value={next} aria-describedby="a-new-rules" onChange={(e) => setNext(e.target.value)} /></div>
              <button className="btn primary" type="submit" disabled={pwA.busy || !cur || !passwordOk(next, user.email, user.name)}>{A.changePassword}</button>
            </div>
            <PasswordMeter id="a-new-rules" value={next} email={user.email} name={user.name} />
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
        <div className="set-fields set-password-fields">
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
          <button className="btn primary" type="submit" disabled={act.busy || code.trim().length < 6}>{A.confirmCode}</button>
          <button type="button" className="btn" onClick={() => setSetup(null)}>{A.cancel}</button>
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
        <button className={`btn${mode === 'off' ? ' danger' : ' primary'}`} type="submit" disabled={act.busy || !pw}>{mode === 'off' ? A.turnOff : A.newCodes}</button>
        <button type="button" className="btn" onClick={() => { setMode(null); setPw(''); act.setError(null); }}>{A.cancel}</button>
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
        {!list ? <div className="skeleton" style={{ height: 56 }} /> : (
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

export function ServerSettings({ focusStatus = false }: { focusStatus?: boolean }) {
  const A = useA();
  const T = useT(), W = T.serverStatus, S = T.settingsUi;
  const { refresh } = useAccount();
  const [state, setState] = useState<AdminState | null>(null);
  const [savedMode, setSavedMode] = useState<SignupMode | null>(null);
  useSettingsDraft('server-mode', !!state && savedMode !== null && state.mode !== savedMode, async () => {
    if (!state) return;
    const r = await api.setSignupMode(state.mode); setSavedMode(r.mode); setState(s => s && ({ ...s, mode: r.mode, signups: r.signups }));
  }, () => { if (savedMode) setState(s => s && ({ ...s, mode: savedMode })); });
  const act = useAction();
  useEffect(() => { api.adminState().then(s => { setState(s); setSavedMode(s.mode); }).catch(() => setState(null)); }, []);
  useEffect(() => {
    if (!focusStatus || !state) return;
    const t = window.setTimeout(() => document.getElementById('server-status')?.scrollIntoView({ block: 'start' }), 200);
    return () => window.clearTimeout(t);
  }, [focusStatus, !!state]);
  const groups = [{ id: 'server-signups', label: T.settingGroups.signups }, { id: 'server-users', label: T.settingGroups.users }, { id: 'server-log', label: T.securityLog.title }, { id: 'server-backups', label: W.backup }, { id: 'server-status', label: S.statusTitle }];
  if (!state) return <div className="settings-layout"><SettingsIndex label={W.management} groups={groups} /><div className="settings" tabIndex={0}><div className="skeleton" style={{ height: 160 }} /></div></div>;
  const setMode = (mode: SignupMode) => setState({ ...state, mode });
  const waiting = state.users.filter((u) => !u.approved && !u.isAdmin);
  return (
    <div className="settings-layout"><SettingsIndex label={W.management} groups={groups} /><div className="settings server-settings" tabIndex={0}>
      <SettingsGroup id="server-signups" title={T.settingGroups.signups}>
        <Row id="s-server" title={settingMetadata()['s-server'].title} about={A.modeAbout[state.mode]} body={<>{act.error && <p className="err-line" role="alert">{authError(act.error)}</p>}<p className="ok-line" role="status" aria-live="polite">{act.busy ? T.save.saving : act.done ? T.save.saved : ''}</p></>}>
          <select id="s-mode" className="input" aria-labelledby="s-server" disabled={act.busy} value={state.mode} onChange={(e) => setMode(e.target.value as SignupMode)}>
            {(['open', 'approve', 'invite', 'closed'] as SignupMode[]).map((m) => <option key={m} value={m}>{modeName(A, m)}</option>)}
          </select>
        </Row>
        {state.mode === 'open' && <Domains value={state.domains} onSaved={(domains) => setState({ ...state, domains })} />}
        <Policy value={state.policy} onChange={(policy) => { setState({ ...state, policy }); api.adminState().then(setState).catch(() => {}); }} />
        <Requests state={state} onChange={(requests, invites) => { setState({ ...state, requests, invites: invites ?? state.invites }); refresh(); }} />
        {waiting.length > 0 && (
          <Row id="s-waiting" title={A.waiting(waiting.length)} about={A.modeAbout.approve} body={
            <div className="set-list">
              {waiting.map((u) => (
                <div className="set-item session-row" key={u.id}>
                  <div><b>{u.name}</b><small>{u.email}</small></div>
                  <span className="row-actions">
                    <button type="button" className="btn" onClick={() => act.run(async () => { const r = await api.approveUser(u.id); setState({ ...state, users: r.users }); refresh(); })}>{A.approve}</button>
                    <button type="button" className="btn" disabled={act.busy} onClick={async () => {
                      const { declineTitle, declineBody } = T.signupReview;
                      if (!await confirmAction(declineTitle, declineBody(u.email), A.decline, T.cancel)) return;
                      await act.run(async () => {
                        const r = await api.declineUser(u.id);
                        setState(previous => previous && { ...previous, users: r.users });
                        refresh();
                      });
                    }}>{A.decline}</button>
                  </span>
                </div>
              ))}
            </div>} />
        )}
        <AnnouncementEditor value={state.announcement} />
        <SignupNote value={state.note} onSaved={(note) => setState({ ...state, note })} />
        <Invites state={state} onChange={(invites) => setState({ ...state, invites })} />
      </SettingsGroup>
      <SettingsGroup id="server-users" title={T.settingGroups.users}>
        <Row id="s-users" title={settingMetadata()['s-users'].title} about={S.usersAbout} summary={A.accounts(state.users.length)} body={
          <div className="set-list">
            {state.users.map((u) => (
              <div className="set-item user-row" key={u.id}>
                <div className="user-main">
                  <span className="user-name"><b>{u.name}</b>
                    {u.isAdmin && <span className="badge">{A.ownerTag}</span>}
                    {u.totp && <span className="badge">{A.twoTag}</span>}
                    {!u.approved && <span className="badge">{A.waitingTag}</span>}
                    {u.mustChange && <span className="badge">{A.mustTag}</span>}
                  </span>
                  <AccountMeta u={u} />
                </div>
                <AccountActions u={u} onChange={(users) => { setState({ ...state, users }); refresh(); }} />
              </div>
            ))}
          </div>} />
      </SettingsGroup>
      <ServerStatus />
    </div></div>
  );
}

/**
 * The password rules. Strong rules ask for the owner's password first and, when it does not meet them itself, a new one
 * that does; the standard rules come back at a click.
 */
function Policy({ value, onChange }: { value: PasswordPolicy; onChange: (p: PasswordPolicy) => void }) {
  const A = useA();
  const { user } = useAccount();
  const [asking, setAsking] = useState(false);
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const act = useAction();
  const shown = asking ? 'strong' : value;
  const ownFits = !passwordCheck(cur, { email: user.email, name: user.name }, 'strong').problem;
  const close = () => { setAsking(false); setCur(''); setNext(''); };
  const choose = (p: PasswordPolicy) => {
    if (p === value) { close(); return; }
    if (p === 'strong') { setAsking(true); return; }
    act.run(async () => { const r = await api.setPasswordPolicy('basic'); setPasswordPolicy(r.policy); onChange(r.policy); });
  };
  const body = asking ? (
    <form className="set-form" onSubmit={(e) => {
      e.preventDefault();
      act.run(async () => {
        const r = await api.setPasswordPolicy('strong', cur, ownFits ? undefined : next);
        setPasswordPolicy(r.policy); onChange(r.policy); close();
      });
    }}>
      <p className="set-note">{A.policyConfirm}</p>
      <div className="set-fields">
        <div className="field"><label htmlFor="s-pw-cur">{A.currentPassword}</label>
          <input id="s-pw-cur" className="input" type="password" autoComplete="current-password" value={cur} autoFocus onChange={(e) => setCur(e.target.value)} /></div>
        {cur && !ownFits && (
          <div className="field"><label htmlFor="s-pw-new">{A.newPassword}</label>
            <input id="s-pw-new" className="input" type="password" autoComplete="new-password" value={next} aria-describedby="s-pw-rules" onChange={(e) => setNext(e.target.value)} /></div>
        )}
      </div>
      {cur && !ownFits && <><p className="set-note">{A.policyOwnNew}</p><PasswordMeter id="s-pw-rules" value={next} email={user.email} name={user.name} rules="strong" /></>}
      {act.error && <p className="err-line" role="alert">{authError(act.error)}</p>}
      <div className="row-actions">
        <button className="btn primary" type="submit" disabled={act.busy || !cur || (!ownFits && !passwordOk(next, user.email, user.name, 'strong'))}>{A.policyOn}</button>
        <button className="btn" type="button" onClick={close}>{A.cancel}</button>
      </div>
    </form>
  ) : <>
    {act.error && <p className="err-line" role="alert">{authError(act.error)}</p>}
    {act.done && value === 'strong' && <p className="ok-line" role="status">{A.policyDone}</p>}
  </>;
  return (
    <Row id="s-pw" title={settingMetadata()['s-pw'].title} about={A.policyNote[shown]} body={(asking || act.error || (act.done && value === 'strong')) && body}>
      <Segmented role="group" aria-labelledby="s-pw">
        {(['basic', 'strong'] as PasswordPolicy[]).map((p) => (
          <button key={p} type="button" aria-pressed={shown === p} onClick={() => choose(p)}>{p === 'strong' ? A.policyStrong : A.policyBasic}</button>
        ))}
      </Segmented>
    </Row>
  );
}

/** A few lines from the owner, shown above the sign-up form. */
function SignupNote({ value, onSaved }: { value: string; onSaved: (n: string) => void }) {
  const A = useA();
  const W = useT().settingsUi;
  const act = useAction();
  const [text, setText] = useState(value);
  useSettingsDraft('server-note', text !== value, async () => { const r = await api.setSignupNote(text); onSaved(r.note); setText(r.note); }, () => setText(value));
  const [saved, setSaved] = useState(false);
  return (
    <SettingDisclosure id="s-note" {...settingMetadata()['s-note']} summary={<span className="set-clip">{value || W.noteNone}</span>}>
      <form className="set-form" onSubmit={(e) => e.preventDefault()}>
        <div className="field">
          <label htmlFor="s-note-text">{A.noteLabel}</label>
          <textarea id="s-note-text" className="input" rows={3} maxLength={400} disabled={act.busy} placeholder={A.notePh} value={text} onChange={(e) => { setText(e.target.value); setSaved(false); }} />
        </div>
        {act.error && <p className="err-line" role="alert">{authError(act.error)}</p>}
        <p className="ok-line" role="status" aria-live="polite">{saved ? A.noteSaved : ''}</p>
      </form>
    </SettingDisclosure>
  );
}

/** With open sign-ups: the e-mail domains that may sign up by themselves. */
function Domains({ value, onSaved }: { value: string[]; onSaved: (d: string[]) => void }) {
  const A = useA();
  const W = useT().settingsUi;
  const act = useAction();
  const [text, setText] = useState(value.join(', '));
  useSettingsDraft('server-domains', text !== value.join(', '), async () => { const r = await api.setDomains(text); onSaved(r.domains); setText(r.domains.join(', ')); }, () => setText(value.join(', ')));
  const [saved, setSaved] = useState(false);
  return (
    <SettingDisclosure id="s-domains-row" {...settingMetadata()['s-domains-row']} summary={<span className="set-clip">{value.join(', ') || W.domainsAny}</span>}>
      <form className="set-fields domains-form" onSubmit={(e) => {
        e.preventDefault();
      }}>
        <div className="field grow">
          <label htmlFor="s-domains">{A.domainsLabel}</label>
          <input id="s-domains" className="input" disabled={act.busy} placeholder={A.domainsPh} value={text} onChange={(e) => { setText(e.target.value); setSaved(false); }} />
        </div>
        <p className="ok-line" role="status" aria-live="polite">{saved ? A.domainsSaved : ''}</p>
      </form>
      {act.error && <p className="err-line" role="alert">{authError(act.error)}</p>}
    </SettingDisclosure>
  );
}

/** People who asked for an invite from the sign-up page: send one to their address, or decline. */
function Requests({ state, onChange }: { state: AdminState; onChange: (r: AdminState['requests'], i?: AdminState['invites']) => void }) {
  const A = useA();
  const W = useT().settingsUi;
  const lang = getLang();
  const [made, setMade] = useState<{ email: string; link: string; sent: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const date = (iso: string) => new Date(iso).toLocaleDateString(lang === 'tr' ? 'tr-TR' : 'en-GB', { day: 'numeric', month: 'short' });
  const act = useAction();
  // shown while someone asks, and after the last yes, until its link has been copied away
  if (!state.requests.length && !made) return null;
  return (
    <Row id="s-requests" title={state.requests.length ? A.requestsTitle(state.requests.length) : A.inviteMade(made!.email)} about={A.requestsAbout}
      summary={state.requests.length ? W.requestsSummary(state.requests.length) : undefined} body={<>
        {state.requests.length > 0 && <div className="set-list">
          {state.requests.map((r) => (
            <div className="set-item session-row" key={r.id}>
              <div><b>{r.email}</b><small>{r.note ? `“${r.note}” · ` : ''}{date(r.created)}</small></div>
              <span className="row-actions">
                <button type="button" className="btn" onClick={() => act.run(async () => { const x = await api.inviteRequest(r.id); setMade({ email: x.email, link: x.link, sent: x.sent }); setCopied(false); onChange(x.requests, x.invites); })}>{A.sendInvite}</button>
                <button type="button" className="btn" onClick={() => act.run(async () => { const x = await api.declineRequest(r.id); onChange(x.requests); })}>{A.decline}</button>
              </span>
            </div>
          ))}
        </div>}
        {act.error && <p className="err-line" role="alert">{authError(act.error)}</p>}
        {made && (
          <div className="invite-link">
            <input className="input num" readOnly value={made.link} aria-label={A.inviteMade(made.email)} onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="btn" onClick={() => navigator.clipboard.writeText(made.link).then(() => setCopied(true))}>{copied ? A.copied : A.copy}</button>
            <p className={made.sent ? 'ok-line' : 'hint'}>{made.sent ? A.inviteSent(made.email) : `${A.inviteMade(made.email)} ${A.inviteNotSent}`}</p>
          </div>
        )}
      </>} />
  );
}

/** Invite links: made here, shown once, listed with how often they were used, and revocable. */
function Invites({ state, onChange }: { state: AdminState; onChange: (i: AdminState['invites']) => void }) {
  const A = useA();
  const W = useT().settingsUi;
  const lang = getLang();
  const [uses, setUses] = useState(1);
  const [days, setDays] = useState(7);
  const [note, setNote] = useState('');
  const [email, setEmail] = useState('');
  const [link, setLink] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const act = useAction();
  const date = (iso: string) => new Date(iso).toLocaleDateString(lang === 'tr' ? 'tr-TR' : 'en-GB', { day: 'numeric', month: 'short' });
  const list = <>
    {state.mode === 'closed' && <p className="notice">{A.invitesNeedMode}</p>}
    {act.error && <p className="err-line" role="alert">{authError(act.error)}</p>}
    {link && (
      <div className="invite-link">
        <input className="input num" readOnly value={link} aria-label={A.invitesTitle} onFocus={(e) => e.currentTarget.select()} />
        <button type="button" className="btn" onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true))}>{copied ? A.copied : A.copy}</button>
        {sentTo != null && <p className={sentTo ? 'ok-line' : 'hint'}>{sentTo ? A.inviteSent(sentTo) : A.inviteNotSent}</p>}
        <p className="hint">{A.linkOnce}</p>
      </div>
    )}
    {state.invites.length > 0 && (
      <div className="set-list">
        {state.invites.map((i) => (
          <div className="set-item session-row" key={i.id}>
            <div>
              <b>{i.note || i.email || date(i.created)}</b>
              <small>{i.note && i.email ? `${i.email} · ` : ''}{i.live ? `${A.inviteUsed(i.uses, i.maxUses)} · ${i.expires ? A.inviteUntil(date(i.expires)) : A.inviteNoEnd}` : A.inviteDead}</small>
            </div>
            <button type="button" className="btn" onClick={() => act.run(async () => { const r = await api.revokeInvite(i.id); onChange(r.invites); })}>{A.revoke}</button>
          </div>
        ))}
      </div>
    )}
  </>;
  return (
    <SettingDisclosure id="s-invites" {...settingMetadata()['s-invites']} summary={W.invitesSummary(state.invites.filter(i => i.live).length)} action={W.newLink} list={list}>
      <form className="set-fields invite-form" onSubmit={(e) => {
        e.preventDefault();
        act.run(async () => {
          const r = await api.createInvite({ uses, days, note, email, lang });
          setLink(r.link); setSentTo(email ? (r.sent ? email : '') : null); setCopied(false); setNote(''); setEmail(''); onChange(r.invites);
        });
      }}>
        <div className="field grow">
          <label htmlFor="iv-email">{A.inviteEmail}</label>
          <input id="iv-email" className="input" type="email" placeholder={A.inviteEmailPh} value={email}
            onChange={(e) => { setEmail(e.target.value); if (e.target.value) setUses(1); }} />
        </div>
        <div className="field grow">
          <label htmlFor="iv-note">{A.inviteNote}</label>
          <input id="iv-note" className="input" maxLength={80} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="iv-uses">{A.inviteUses}</label>
          <select id="iv-uses" className="input" value={uses} disabled={!!email} onChange={(e) => setUses(Number(e.target.value))}>
            <option value={1}>{A.usesOne}</option><option value={5}>{A.usesFive}</option><option value={0}>{A.usesAny}</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="iv-days">{A.inviteDays}</label>
          <select id="iv-days" className="input" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={1}>{A.days1}</option><option value={7}>{A.days7}</option><option value={30}>{A.days30}</option><option value={0}>{A.daysAny}</option>
          </select>
        </div>
        <button type="submit" className="btn primary" disabled={act.busy}>{A.makeLink}</button>
      </form>
    </SettingDisclosure>
  );
}

function displayDevice(name: string, T: ReturnType<typeof useT>) {
  if (!/^(Browser|Chrome|Edge|Firefox|Safari)( on (Windows|Mac|Linux|Android|iPhone))?$/.test(name)) return name;
  const [br, os] = name.split(' on ');
  const browser = br === 'Browser' ? T.browserName : br;
  return os ? T.deviceOn(browser, os) : browser;
}

function AccountMeta({ u }: { u: AdminUser }) {
  const T = useT();
  const W = T.accountManagement;
  const unit = Math.min(3, Math.floor(Math.log(Math.max(1, u.bytes)) / Math.log(1024)));
  const space = new Intl.NumberFormat(T.locale, { maximumFractionDigits: 1 }).format(u.bytes / 1024 ** unit) + ' ' + ['B', 'KB', 'MB', 'GB'][unit];
  const seen = u.lastSeen ? `${new Date(u.lastSeen).toLocaleDateString(T.locale, { day: 'numeric', month: 'short' })} ${clockOf(new Date(u.lastSeen))}` : W.never;
  return <small className="num"><span className="e">{u.email}</span>{u.suspended ? ` · ${W.suspended}` : ''} · {W.seen}: {seen} · {W.space}: {space}</small>;
}

function AccountActions({ u, onChange }: { u: AdminUser; onChange: (users: AdminUser[]) => void }) {
  const T = useT();
  const W = T.accountManagement;
  const { user } = useAccount();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const act = useAction();
  const close = () => { setOpen(false); setKind(''); setPassword(''); setEmail(''); };
  const needsPassword = ['delete', 'promote', 'demote'].includes(kind);
  const choices = [[u.suspended ? 'resume' : 'suspend', u.suspended ? W.resume : W.suspend], ['logout', W.logout], ['reset-password', W.reset], [u.isAdmin ? 'demote' : 'promote', u.isAdmin ? W.demote : W.promote], ['delete', W.delete]];
  return (
    <div className="user-actions">
      <button type="button" className="btn ghost icon" aria-label={W.actions} aria-expanded={open} onClick={() => setOpen(!open)}><IconMore /></button>
      <Pop open={open} onClose={close} title={W.actions} align="right" className="set-menu-pop">
        {!kind ? choices.map(([k, label]) => <button key={k} type="button" className={'set-menu-item' + (k === 'delete' ? ' danger' : '')} disabled={user.id === u.id && ['suspend', 'demote', 'delete'].includes(k)} onClick={() => setKind(k)}><b>{label}</b></button>) : <form className="set-form" onSubmit={e => { e.preventDefault(); act.run(async () => { const r = await api.manageUser(u.id, kind, password); onChange(r.users); close(); }); }}>
          <p>{choices.find(([k]) => k === kind)?.[1]} → {u.email}</p>
          {needsPassword && <div className="field"><label htmlFor={`ua-pw-${u.id}`}>{W.password}</label><input id={`ua-pw-${u.id}`} className="input" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required /></div>}
          {kind === 'delete' && <div className="field"><label htmlFor={`ua-em-${u.id}`}>{W.email}</label><input id={`ua-em-${u.id}`} className="input" type="email" value={email} onChange={e => setEmail(e.target.value)} required /></div>}
          {act.error && <p className="err-line" role="alert">{authError(act.error)}</p>}
          <button type="submit" className={`btn ${kind === 'delete' ? 'danger permanent-delete' : 'primary'}`}
            disabled={act.busy || (kind === 'delete' && email !== u.email)}>{W.confirm}</button>
        </form>}
      </Pop>
    </div>
  );
}

function AnnouncementEditor({ value }: { value: import('../lib/api').Announcement | null }) {
  const T = useT(), W = T.settingsUi;
  const { refresh } = useAccount();
  const [current, setCurrent] = useState(value?.text ?? '');
  const [text, setText] = useState(value?.text ?? '');
  const [until, setUntil] = useState(() => value?.until ? new Date(Date.parse(value.until) - new Date(value.until).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');
  const [savedUntil, setSavedUntil] = useState(until);
  useSettingsDraft('server-announcement', text !== current || until !== savedUntil, async () => {
    await api.setAnnouncement(text, until ? new Date(until).toISOString() : null);
    setCurrent(text); setSavedUntil(until); refresh();
  }, () => { setText(current); setUntil(savedUntil); });
  return (
    <SettingDisclosure id="s-announcement" {...settingMetadata()['s-announcement']} summary={<span className="set-clip">{current || W.announcementNone}</span>}>
      <form className="set-form" onSubmit={e => e.preventDefault()}>
        <div className="set-fields">
          <div className="field grow"><label htmlFor="announcement-text">{T.announcement.title}</label>
            <input id="announcement-text" className="input" maxLength={200} value={text} onChange={(e) => setText(e.target.value)} /></div>
          <div className="field"><label htmlFor="announcement-until">{T.announcement.until}</label>
            <input id="announcement-until" className="input" type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} /></div>

        </div>
      </form>
    </SettingDisclosure>
  );
}
