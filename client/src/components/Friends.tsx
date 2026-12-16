import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useSettings } from '../App';
import { api, ApiError } from '../lib/api';
import { duration } from '../lib/dates';
import { settingsFocus, startFocus, useFocusDay } from '../lib/focus';
import { useT } from '../lib/i18n';
import { showNotification } from '../lib/pwa';
import { navigate, usePath } from '../lib/router';
import { refreshSocial, useSocial, useSocialState, type Friend, type RoomInfo } from '../lib/social';
import { IconCopy, IconSettings, IconX } from './Icons';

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
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const [email, setEmail] = useState('');
  const [adding, setAdding] = useState(false);
  const [picking, setPicking] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [optionsOpen, setOptionsOpen] = useState(() => {
    try { return localStorage.getItem('sc-friends-options') === 'open'; } catch { return false; }
  });
  const optionsButton = useRef<HTMLButtonElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const emailInput = useRef<HTMLInputElement>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick((x) => x + 1), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (adding) emailInput.current?.focus();
  }, [adding]);

  const roomId = active?.roomId;
  const room = social?.room && social.room.id === roomId ? social.room : null;
  const isHost = !!roomId && (room?.isHost || hosted === roomId);
  const canInvite = !active || isHost;
  const url = invitation && invitation.roomId === roomId ? invitation.url : undefined;
  const minutes = length ?? defaultLength;
  const lengths = [...new Set([15, 25, 30, 45, 50, 60, 90, defaultLength])].sort((a, b) => a - b);

  function showOptions(open: boolean) {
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
      return isOnline ? T.friendOnline : T.friendOffline;
    }
    const what = state.state === 'paused' ? T.friendPaused : state.state === 'focus' ? T.friendFocusing : T.friendBreak;
    return [what, left != null && left > 0 ? T.minutesLeft(duration(left)) : '', state.label, roomId && state.roomId === roomId ? T.sameRoom : ''].filter(Boolean).join(' · ');
  }

  const friends = social?.friends ?? [];
  const friendIds = new Set(friends.map((friend) => friend.id));
  const online = new Set(social?.online.map((person) => person.id));
  const others = social?.online.filter((person) => !friendIds.has(person.id)) ?? [];
  const privatePresence = social && !social.share.online && !social.share.focus;
  const selecting = picking && !active;
  const hasSelectedFriends = selecting && chosen.some((id) => friendIds.has(id));
  const hasPeople = friends.length + others.length + (social ? social.incoming.length + social.outgoing.length + social.invites.length : 0) > 0;
  const canAdd = optionsOpen || !hasPeople;
  const timeLeft = active && (active.pausedLeft != null ? T.friendPaused
    : T.minutesLeft(duration(minutesLeft({ startsAt: active.startedAt, minutes: active.plannedMin }))));

  function inviteAction(id: string, name: string) {
    return canInvite && (
      <button type="button" className="btn ghost sm" aria-label={active ? T.inviteFriend(name) : T.togetherStartInvitePerson(name)}
        disabled={busy} onClick={() => invite(id)}>{T.togetherInvite}</button>
    );
  }

  return (
    <section className="panel friends" aria-labelledby="fr-h" onKeyDown={(e) => {
      if (e.key === 'Escape' && optionsOpen) {
        e.stopPropagation();
        showOptions(false);
        optionsButton.current?.focus();
      }
    }}>
      <header>
        <h2 id="fr-h">{T.together}</h2>
        {social && <button ref={optionsButton} type="button" className="btn ghost sm icon friends-icon"
          aria-label={T.friendsOptions} title={T.friendsOptions} aria-expanded={optionsOpen}
          aria-controls={optionsOpen ? 'fr-options' : undefined} onClick={() => showOptions(!optionsOpen)}>
          <IconSettings />
        </button>}
      </header>
      {loadStatus === 'error' && <div className="friends-row">
        <p className="friends-error" role="status">{T.friendsLoadFailed}</p>
        <button type="button" className="btn ghost sm" onClick={() => refreshSocial()}>{T.retry}</button>
      </div>}
      {!social ? loadStatus === 'loading' && <p className="friends-hint muted" role="status">{T.friendsLoading}</p> : <>
        {hasPeople &&
          <ul className="friends-list" id="fr-list">
            {friends.map((f) => <PersonRow key={f.id} name={f.name} status={presence(f, online.has(f.id))}>
              {selecting ? <label className="friends-pick">
                <input type="checkbox" className="check" checked={chosen.includes(f.id)} disabled={busy}
                  onChange={(e) => setChosen((ids) => e.target.checked ? [...ids, f.id] : ids.filter((id) => id !== f.id))} />
                <span className="sr-only">{T.inviteFriend(f.name)}</span>
              </label> : online.has(f.id) && (!roomId || f.status?.roomId !== roomId) && inviteAction(f.id, f.name)}
            </PersonRow>)}
            {social.incoming.map((r) => <PersonRow key={r.id} name={r.name} status={T.wantsFriend(r.email)}>
              <span className="friends-actions">
                <button type="button" className="btn sm" disabled={busy} onClick={() => update(() => api.acceptFriend(r.id))}>{T.accept}</button>
                <button type="button" className="btn ghost sm" disabled={busy} onClick={() => update(() => api.removeFriend(r.id))}>{T.decline}</button>
              </span>
            </PersonRow>)}
            {social.outgoing.map((r) => <PersonRow key={r.id} name={r.name} status={T.friendWaiting}>
              <button type="button" className="btn ghost sm icon friends-icon" disabled={busy}
                aria-label={T.cancelRequest(r.email)} title={T.cancelRequest(r.email)} onClick={() => update(() => api.removeFriend(r.id))}><IconX /></button>
            </PersonRow>)}
            {social.invites.map((r) => <PersonRow key={r.id} name={r.host}
              status={[T.togetherRoomInvite(r.minutes), T.roomLeft(duration(minutesLeft(r))), r.people.length > 1 ? T.roomWith(r.people.join(', ')) : ''].filter(Boolean).join(' · ')}>
              <span className="friends-actions">
                <button type="button" className="btn sm" disabled={busy || !!active} onClick={() => perform(() => joinRoom(r, T.togetherLabel))}>{T.join}</button>
                <button type="button" className="btn ghost sm" disabled={busy} onClick={() => update(() => api.declineRoom(r.id))}>{T.decline}</button>
              </span>
            </PersonRow>)}
            {others.map((person) => <PersonRow key={person.id} name={person.name} status={T.friendOnline}>
              {!selecting && inviteAction(person.id, person.name)}
            </PersonRow>)}
          </ul>}
        {(canAdd || adding) && <div className="friends-row friends-add">
          {!hasPeople && <p className="friends-hint muted">{T.friendsNone}</p>}
          <button ref={addButton} type="button" className="btn ghost sm" aria-expanded={adding}
            aria-controls={adding ? 'fr-add' : undefined} onClick={() => setAdding(!adding)}>{T.togetherAddFriend}</button>
        </div>}
        {adding && <form id="fr-add" className="friends-field-row" onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            setAdding(false);
            (canAdd ? addButton : optionsButton).current?.focus();
          }
        }} onSubmit={(e) => {
          e.preventDefault();
          void update(async () => {
            await api.addFriend(email.trim());
            setEmail('');
            optionsButton.current?.focus();
            setAdding(false);
            setNotice({ text: T.friendAsked });
          });
        }}>
          <input ref={emailInput} className="input" type="email" aria-label={T.togetherAddFriend}
            placeholder={T.friendEmailPh} value={email} onChange={(e) => setEmail(e.target.value)} required />
          <button type="submit" className="btn sm" disabled={busy || !email.includes('@')}>{T.addFriend}</button>
        </form>}
        {optionsOpen && <div className="friends-switches" id="fr-options" role="group" aria-label={T.friendsSharing}>
          <label className="switch-row"><input type="checkbox" className="switch" checked={social.share.online} disabled={busy} onChange={(e) => { const online = e.target.checked; void update(() => api.shareFocus({ online })); }} />{T.showOnline}</label>
          <label className="switch-row"><input type="checkbox" className="switch" checked={social.share.focus} disabled={busy} onChange={(e) => { const focus = e.target.checked; void update(() => api.shareFocus({ focus })); }} />{T.shareFocus}</label>
          <label className="switch-row"><input type="checkbox" className="switch" checked={social.share.label} disabled={busy || !social.share.focus} aria-describedby={social.share.focus ? undefined : 'fr-label-off'} onChange={(e) => { const label = e.target.checked; void update(() => api.shareFocus({ label })); }} />{T.shareLabel}</label>
          {!social.share.focus && <small className="sr-only" id="fr-label-off">{T.shareLabelOff}</small>}
          {url && isHost && <button type="button" className="btn ghost sm" disabled={busy} onClick={() => invite()}>{T.togetherNewLink}</button>}
        </div>}
        {roomId && active && (!url || !!room?.people.length) && <div className="friends-row friends-hint muted">
          <span>{!url && T.togetherActive}{!url && !!room?.people.length && ' · '}{!!room?.people.length && T.roomPeople(room.people.join(', '))}</span>
          {!url && <span className="friends-time num">{timeLeft}</span>}
        </div>}
        {notice ? <p className={notice.error ? 'friends-error' : 'friends-hint muted'} role="status">{notice.text}</p>
          : !canInvite && !roomId ? <p className="friends-hint muted">{T.togetherFinishFirst}</p>
          : privatePresence && !optionsOpen && <p className="friends-hint muted">{T.friendsPrivate}</p>}
        {url ? <div className="together-link friends-field-row">
          <input id="together-url" className="input" readOnly value={url} aria-label={T.togetherLinkReady} onFocus={(e) => e.target.select()} />
          <button type="button" className="btn ghost sm icon friends-icon" aria-label={T.copyLink} title={T.copyLink}
            disabled={busy} onClick={() => perform(async () => {
              await navigator.clipboard.writeText(url);
              setNotice({ text: T.linkCopied });
            }, T.togetherCopyFailed)}><IconCopy /></button>
          <span className="friends-time muted num">{timeLeft}</span>
        </div> : canInvite && <div className="friends-actions">
          {!active && <select id="together-length" className="input num" aria-label={T.lengthLabel}
            value={minutes} disabled={busy} onChange={(e) => setLength(Number(e.target.value))}>
            {lengths.map((m) => <option key={m} value={m}>{T.togetherDuration(m)}</option>)}
          </select>}
          <button type="button" className="btn sm" disabled={busy} onClick={() => invite()}>{hasSelectedFriends ? T.togetherStartFriends : T.togetherLink}</button>
          {!active && friends.length > 0 && <button type="button" className="btn ghost sm" aria-expanded={selecting}
            aria-controls="fr-list" disabled={busy} onClick={() => { setPicking(!selecting); setChosen([]); }}>
            {selecting ? T.cancel : T.togetherPickFriends}
          </button>}
        </div>}
      </>}
    </section>
  );
}

function PersonRow({ name, status, children }: { name: string; status: string; children?: ReactNode }) {
  const T = useT();
  return <li>
    <span className="friends-avatar" aria-hidden="true">{(name.trim()[0] ?? '?').toLocaleUpperCase(T.locale)}</span>
    <span className="friends-person">
      <b title={name}>{name}</b>
      <small className="muted" title={status}>{status}</small>
    </span>
    {children}
  </li>;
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
