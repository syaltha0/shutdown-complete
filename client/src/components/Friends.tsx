import { useEffect, useRef, useState } from 'react';
import { useSettings } from '../App';
import { api, ApiError } from '../lib/api';
import { duration } from '../lib/dates';
import { settingsFocus, startFocus, useFocusDay } from '../lib/focus';
import { useT } from '../lib/i18n';
import { showNotification } from '../lib/pwa';
import { navigate, usePath } from '../lib/router';
import { refreshSocial, useSocial, useSocialState, type Friend, type RoomInfo } from '../lib/social';
import { IconX } from './Icons';

const minutesLeft = (r: { startsAt: string; minutes: number }) => Math.max(0, Math.ceil((Date.parse(r.startsAt) + r.minutes * 60_000 - Date.now()) / 60_000));

/** Join a shared session: this person's timer starts at the room's start, so everyone's ends together. */
export async function joinRoom(r: RoomInfo, fallback: string) {
  const room = await api.joinRoom(r.id);
  await startFocus({ blockId: null, label: room.label || fallback, minutes: room.minutes, startedAt: room.startsAt, roomId: room.id });
  refreshSocial();
}

/** Shared sessions, friend activity and visibility on the Focus screen. */
export function FriendsPanel() {
  const T = useT();
  const { data: social, status: loadStatus } = useSocialState(true);
  const { settings } = useSettings();
  const active = useFocusDay().active;
  const preferredLength = Math.round(settingsFocus(settings).focusMin);
  const defaultLength = preferredLength >= 5 && preferredLength <= 180 ? preferredLength : 25;
  const [length, setLength] = useState<number>();
  const [hosted, setHosted] = useState<string>();
  const [invitation, setInvitation] = useState<{ roomId: string; url: string }>();
  const [copiedLink, setCopiedLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const [email, setEmail] = useState('');
  const [picking, setPicking] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [optionsOpen, setOptionsOpen] = useState(() => {
    try { return localStorage.getItem('sc-friends-options') === 'open'; } catch { return false; }
  });
  const optionsButton = useRef<HTMLButtonElement>(null);
  const emailInput = useRef<HTMLInputElement>(null);
  const focusEmail = useRef(false);
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick((x) => x + 1), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (optionsOpen && focusEmail.current) {
      focusEmail.current = false;
      emailInput.current?.focus();
    }
  }, [optionsOpen]);

  const roomId = active?.roomId;
  const room = social?.room && social.room.id === roomId ? social.room : null;
  const isHost = !!roomId && (room?.isHost || hosted === roomId);
  const canInvite = !active || isHost;
  const url = invitation && invitation.roomId === roomId ? invitation.url : undefined;
  const minutes = length ?? defaultLength;
  const lengths = [...new Set([15, 25, 30, 45, 50, 60, 90, defaultLength])].sort((a, b) => a - b);

  function showOptions(open: boolean, addFriend = false) {
    if (optionsOpen && addFriend) emailInput.current?.focus();
    else focusEmail.current = addFriend;
    setOptionsOpen(open);
    try { localStorage.setItem('sc-friends-options', open ? 'open' : 'closed'); } catch { /* private window */ }
  }

  async function perform(action: () => Promise<unknown>, fallback = T.friendFailed) {
    if (busy) return;
    setBusy(true);
    setNotice(undefined);
    try { await action(); }
    catch (err) { setNotice({ text: err instanceof ApiError && err.code === 'self' ? T.friendSelf : fallback, error: true }); }
    finally { setBusy(false); }
  }

  const update = (action: () => Promise<unknown>) => perform(async () => {
    await action();
    await refreshSocial();
  });

  function invite(userId?: string) {
    return perform(async () => {
      let id = isHost ? roomId : undefined;
      if (!id) {
        if (!canInvite) return;
        const selected = picking ? chosen.filter((person) => social?.friends.some((friend) => friend.id === person)) : [];
        const created = await api.createRoom(minutes, selected, '');
        await startFocus({ blockId: null, label: T.togetherLabel, minutes: created.minutes, startedAt: created.startsAt, roomId: created.id });
        id = created.id;
        setHosted(id);
        setPicking(false);
        setChosen([]);
      }
      if (userId) {
        await api.inviteOnline(id, userId);
        setNotice({ text: T.togetherSent });
      } else {
        setInvitation({ roomId: id, url: location.origin + (await api.roomLink(id)).path });
      }
      await refreshSocial();
    }, T.togetherInviteFailed);
  }

  function presence(friend: Friend | undefined, isOnline: boolean) {
    const state = friend?.status;
    const left = state?.endsAt ? Math.ceil((Date.parse(state.endsAt) - Date.now()) / 60_000) : null;
    if (!state || (state.state !== 'paused' && left != null && left < 1)) {
      return isOnline ? T.friendIdle : T.friendOffline;
    }
    const what = state.state === 'paused' ? T.friendPaused : state.state === 'focus' ? T.friendFocusing : T.friendBreak;
    return [what, left != null && left > 0 ? T.minutesLeft(duration(left)) : '', state.label, roomId && state.roomId === roomId ? T.sameRoom : ''].filter(Boolean).join(' · ');
  }

  const friends = social?.friends ?? [];
  const online = new Set(social?.online.map((person) => person.id));
  const others = social?.online.filter((person) => !friends.some((friend) => friend.id === person.id)) ?? [];
  const privatePresence = social && !social.share.online && !social.share.focus;
  const hasSelectedFriends = picking && friends.some((friend) => chosen.includes(friend.id));
  const startLabel = hasSelectedFriends ? T.togetherStartFriends : T.togetherStartLink;
  const inviteLabel = active ? T.togetherInvite : T.togetherStartInvite;

  return (
    <section className="panel friends" aria-labelledby="fr-h">
      <header>
        <h2 id="fr-h">{T.together}</h2>
        {social && <button ref={optionsButton} type="button" className="friends-opt" aria-expanded={optionsOpen} aria-controls={optionsOpen ? 'fr-options' : undefined} onClick={() => showOptions(!optionsOpen)}>
          {T.friendsOptions}
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
        </button>}
      </header>
      <p className="friends-hint muted">{T.togetherHint}</p>
      {loadStatus === 'error' && <div className="friends-meta">
        <p className="friends-error" role="status">{T.friendsLoadFailed}</p>
        <button type="button" className="btn" onClick={() => refreshSocial()}>{T.retry}</button>
      </div>}
      {!social ? loadStatus === 'loading' && <p className="friends-hint muted" role="status">{T.friendsLoading}</p> : <>
        {roomId && active && <div className="friends-session">
          <div className="friends-meta">
            <h3>{T.togetherActive}</h3>
            <span className="muted num">{active.pausedLeft != null ? T.friendPaused : T.minutesLeft(duration(minutesLeft({ startsAt: active.startedAt, minutes: active.plannedMin })))}</span>
          </div>
          {!!room?.people.length && <p className="friends-hint muted">{T.roomPeople(room.people.join(', '))}</p>}
        </div>}
        {url ? <div className="together-link">
          <label htmlFor="together-url">{T.togetherLinkReady}</label>
          <div className="together-link-row">
            <input id="together-url" className="input" readOnly value={url} aria-describedby="together-link-hint" onFocus={(e) => e.target.select()} />
            <button type="button" className="btn primary" disabled={busy} onClick={() => perform(async () => {
              await navigator.clipboard.writeText(url);
              setCopiedLink(url);
            }, T.togetherCopyFailed)}>{T.copyLink}</button>
          </div>
          <small className="muted" role="status" id="together-link-hint">{copiedLink === url ? T.linkCopied : T.togetherLinkHint}</small>
          {isHost && <button type="button" className="friends-text-action" disabled={busy} onClick={() => invite()}>{T.togetherNewLink}</button>}
        </div> : canInvite ? <div className="friends-start">
          {!active && <div className="friends-duration">
            <label htmlFor="together-length">{T.lengthLabel}</label>
            <select id="together-length" className="input num" value={minutes} disabled={busy} onChange={(e) => setLength(Number(e.target.value))}>
              {lengths.map((m) => <option key={m} value={m}>{T.togetherDuration(m)}</option>)}
            </select>
          </div>}
          <button type="button" className="btn primary" disabled={busy} onClick={() => invite()}>{active ? T.togetherLink : startLabel}</button>
        </div> : !roomId && <p className="friends-hint muted">{T.togetherFinishFirst}</p>}
        {notice && <p className={notice.error ? 'friends-error' : 'friends-hint muted'} role="status">{notice.text}</p>}
        {social.invites.length > 0 && <div className="friends-group">
          <h3>{T.togetherInvitations}</h3>
          {social.invites.map((r) => <div className="invite-row" key={r.id}>
            <span><b>{T.roomInvite(r.host, r.minutes)}</b><small className="muted">{T.roomLeft(duration(minutesLeft(r)))}{r.people.length > 1 ? ` · ${T.roomWith(r.people.join(', '))}` : ''}</small></span>
            <span className="row-actions">
              <button type="button" className="btn" disabled={busy || !!active} onClick={() => perform(() => joinRoom(r, T.togetherLabel))}>{T.join}</button>
              <button type="button" className="btn ghost" disabled={busy} onClick={() => update(() => api.declineRoom(r.id))}>{T.decline}</button>
            </span>
          </div>)}
        </div>}
        {(social.incoming.length > 0 || social.outgoing.length > 0) && <div className="friends-group">
          <h3>{T.friendRequests}</h3>
          {social.incoming.map((r) => <div className="invite-row" key={r.id}>
            <span><b>{r.name}</b><small className="muted">{T.wantsFriend(r.email)}</small></span>
            <span className="row-actions">
              <button type="button" className="btn" disabled={busy} onClick={() => update(() => api.acceptFriend(r.id))}>{T.accept}</button>
              <button type="button" className="btn ghost" disabled={busy} onClick={() => update(() => api.removeFriend(r.id))}>{T.decline}</button>
            </span>
          </div>)}
          {social.outgoing.map((r) => <div className="invite-row" key={r.id}>
            <span><b>{r.name}</b><small className="muted">{T.friendWaiting}</small></span>
            <button type="button" className="btn ghost icon" disabled={busy} aria-label={T.cancelRequest(r.email)} onClick={() => update(() => api.removeFriend(r.id))}><IconX /></button>
          </div>)}
        </div>}
        <div className="friends-group">
          <div className="friends-meta">
            <h3>{T.togetherFriends}</h3>
            {friends.length > 0 && !active && <button type="button" className="friends-text-action" aria-expanded={picking} aria-controls="fr-list" onClick={() => { setPicking(!picking); setChosen([]); }}>
              {picking ? T.cancel : T.togetherPickFriends}
            </button>}
          </div>
          {picking && !active && <p className="friends-hint muted">{T.togetherPickHint}</p>}
          {friends.length ? <ul className="friend-list" id="fr-list">
            {friends.map((f) => <li key={f.id}>
              <i className="avatar" aria-hidden="true">{(f.name.trim()[0] ?? '?').toLocaleUpperCase(T.locale)}</i>
              <span className="who"><b>{f.name}</b><small className="muted">{presence(f, online.has(f.id))}</small></span>
              {picking && !active ? <label className="friends-pick">
                <input type="checkbox" className="check" checked={chosen.includes(f.id)} disabled={busy}
                  onChange={(e) => setChosen((ids) => e.target.checked ? [...ids, f.id] : ids.filter((id) => id !== f.id))} />
                <span className="sr-only">{T.inviteFriend(f.name)}</span>
              </label> : online.has(f.id) && <button type="button" className="btn" aria-label={active ? T.inviteFriend(f.name) : T.togetherStartInvitePerson(f.name)} disabled={busy || !canInvite} onClick={() => invite(f.id)}>{inviteLabel}</button>}
            </li>)}
          </ul> : <p className="friends-hint muted">{T.friendsNone}</p>}
          {!optionsOpen && !friends.length && <button type="button" className="friends-text-action" onClick={() => showOptions(true, true)}>{T.togetherAddFriend}</button>}
        </div>
        {others.length > 0 && <div className="friends-group">
          <h3>{T.onlinePeople}</h3>
          <ul className="friend-list">
            {others.map((person) => <li key={person.id}>
              <i className="avatar" aria-hidden="true">{(person.name.trim()[0] ?? '?').toLocaleUpperCase(T.locale)}</i>
              <span className="who"><b>{person.name}</b><small className="muted">{T.friendOnline}</small></span>
              <button type="button" className="btn" aria-label={active ? T.inviteFriend(person.name) : T.togetherStartInvitePerson(person.name)} disabled={busy || !canInvite} onClick={() => invite(person.id)}>{inviteLabel}</button>
            </li>)}
          </ul>
        </div>}
        {privatePresence && !optionsOpen && <div className="friends-meta friends-privacy">
          <small className="muted">{T.friendsPrivate}</small>
          <button type="button" className="friends-text-action" onClick={() => { showOptions(true); optionsButton.current?.focus(); }}>{T.friendsSharing}</button>
        </div>}
        {optionsOpen && <div className="friends-group" id="fr-options" onKeyDown={(e) => {
          if (e.key === 'Escape') { showOptions(false); optionsButton.current?.focus(); }
        }}>
          <h3>{T.friendsSharing}</h3>
          <div className="friends-switches">
            <label className="switch-row"><input type="checkbox" className="switch" checked={social.share.online} disabled={busy} onChange={(e) => { const online = e.target.checked; void update(() => api.shareFocus({ online })); }} />{T.showOnline}</label>
            <label className="switch-row"><input type="checkbox" className="switch" checked={social.share.focus} disabled={busy} onChange={(e) => { const focus = e.target.checked; void update(() => api.shareFocus({ focus })); }} />{T.shareFocus}</label>
            <label className="switch-row"><input type="checkbox" className="switch" checked={social.share.label} disabled={busy || !social.share.focus} aria-describedby={social.share.focus ? undefined : 'fr-label-off'} onChange={(e) => { const label = e.target.checked; void update(() => api.shareFocus({ label })); }} />{T.shareLabel}</label>
            {!social.share.focus && <small className="muted" id="fr-label-off">{T.shareLabelOff}</small>}
          </div>
          <form className="friend-add" onSubmit={(e) => {
            e.preventDefault();
            void update(async () => { await api.addFriend(email.trim()); setEmail(''); setNotice({ text: T.friendAsked }); });
          }}>
            <label htmlFor="fr-email">{T.togetherAddFriend}</label>
            <div className="together-link-row">
              <input ref={emailInput} id="fr-email" className="input" type="email" placeholder={T.friendEmailPh} value={email} onChange={(e) => setEmail(e.target.value)} required />
              <button type="submit" className="btn" disabled={busy || !email.includes('@')}>{T.addFriend}</button>
            </div>
          </form>
        </div>}
      </>}
    </section>
  );
}

/**
 * In the shell: an invitation to a shared session shows as a note at the foot of any screen (and a notification
 * when the planner is in the background), so a friend's call is not missed while planning elsewhere.
 */
export function FriendsWatcher() {
  const T = useT();
  const S = useSocial(false);
  const path = usePath();
  const focusing = !!useFocusDay().active;
  const seen = useRef(new Set<string>());
  const [gone, setGone] = useState<string[]>([]);
  const [linkError, setLinkError] = useState(false);
  const attempted = useRef(false);
  useEffect(() => {
    const token = sessionStorage.getItem('together');
    if (!token || attempted.current || focusing) return;
    attempted.current = true;
    api.redeemRoom(token).then(async (r) => {
      sessionStorage.removeItem('together');
      await startFocus({ blockId: null, label: r.label || T.togetherLabel, minutes: r.minutes, startedAt: r.startsAt, roomId: r.id });
      refreshSocial(); navigate('/focus');
    }).catch(() => { sessionStorage.removeItem('together'); setLinkError(true); });
  }, [focusing, T.togetherLabel]);
  const invite = S?.invites.find((r) => !gone.includes(r.id)) ?? null;
  useEffect(() => {
    for (const r of S?.invites ?? []) {
      if (seen.current.has(r.id)) continue;
      seen.current.add(r.id);
      showNotification(T.roomInvite(r.host, r.minutes), T.roomLeft(duration(minutesLeft(r))), '/focus', 'room');
    }
  }, [S?.invites]); // eslint-disable-line react-hooks/exhaustive-deps
  if (linkError) return <div className="friend-note" role="alert">{T.togetherGone}<button className="btn" onClick={() => setLinkError(false)}>{T.close}</button></div>;
  if (!invite || path.startsWith('/focus') || focusing) return null;
  return (
    <div className="friend-note" role="status">
      <span>{T.roomInvite(invite.host, invite.minutes)}</span>
      <button type="button" className="btn primary" onClick={() => joinRoom(invite, T.togetherLabel).then(() => navigate('/focus'))}>{T.join}</button>
      <button type="button" className="btn ghost" onClick={() => api.declineRoom(invite.id).then(() => { setGone((g) => [...g, invite.id]); refreshSocial(); })}>{T.decline}</button>
    </div>
  );
}
