import { SkCard, SkRows } from '../../components/Skeleton';
import { settingMetadata } from '../../lib/settingMetadata';
import { SettingDisclosure, SettingRow as Row } from '../../components/SettingRow';
import { SettingsGroup } from '../../components/SettingsGroup';
import { SettingsIndex } from '../../components/SettingsIndex';
import { Pop } from '../../components/Pop';
import { confirmAction } from '../../components/ConfirmDialog';
import { ServerStatus } from '../ServerStatus';
import { useEffect, useState } from 'react';
import { useAccount } from '../../App';
import { api, type AdminUser, type AdminState, type SignupMode, type PasswordPolicy } from '../../lib/api';
import { getLang, useT } from '../../lib/i18n';
import { authError, useA } from '../../lib/i18n-auth';
import { modeName, PasswordMeter, passwordOk, setPasswordPolicy } from '../Auth';
import { passwordCheck } from '../../../../server/src/passwords.mjs';
import { IconMore } from '../../components/Icons';
import { Segmented } from '../../components/Segmented';
import { clockOf } from '../../lib/dates';
import { useSettingsDraft } from '../../lib/settingsDraft';
import { useAction } from '../AccountSettings';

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
  if (!state) return <div className="settings-layout"><SettingsIndex label={W.management} groups={groups} /><div className="settings" tabIndex={0}><SkCard><SkRows n={6} two end /></SkCard></div></div>;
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
      <form className="set-fields" onSubmit={(e) => {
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
        <div className="set-pair"><div className="field">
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
        </div></div>
        <button type="submit" className="btn primary" disabled={act.busy}>{A.makeLink}</button>
      </form>
    </SettingDisclosure>
  );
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
          {act.error && <p className="err-line" role="alert">{act.error === 'last-admin' ? W.lastAdmin : authError(act.error)}</p>}
          <button type="submit" className={`btn ${kind === 'delete' ? 'danger permanent-delete' : 'primary'}`}
            disabled={act.busy || (kind === 'delete' && email !== u.email)}>{W.confirm}</button>
        </form>}
      </Pop>
    </div>
  );
}

function AnnouncementEditor({ value }: { value: import('../../lib/api').Announcement | null }) {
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
