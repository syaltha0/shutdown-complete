// Focusing together (server/src/social.mjs): friends on this server, whether they are focusing now, invitations to a
// shared session. One store for the whole app, refreshed every 30 seconds (every 10 while the Focus screen or the
// room is open), so the shell's invitation note and the Focus screen agree.
import { useEffect, useState } from 'react';
import { api } from './api';

export interface FriendStatus { state: 'focus' | 'short' | 'long' | 'paused'; endsAt: string | null; label: string; roomId: string | null }
export interface Friend { id: string; name: string; status: FriendStatus | null }
export interface RoomInfo { isHost: boolean; id: string; host: string; minutes: number; startsAt: string; label: string; people: string[] }
export interface Social {
  online: { id: string; name: string }[];
  friends: Friend[];
  incoming: { id: string; name: string; email: string }[];
  outgoing: { id: string; name: string; email: string }[];
  invites: RoomInfo[];
  room: RoomInfo | null;
  share: { online: boolean; focus: boolean; label: boolean };
}

let snapshot: { data: Social | null; status: 'loading' | 'ready' | 'error' } = { data: null, status: 'loading' };
const listeners = new Set<() => void>();
let timer = 0, fast = 0;

export async function refreshSocial() {
  try { snapshot = { data: await api.friends(), status: 'ready' }; }
  catch { snapshot = { data: snapshot.data, status: 'error' }; }
  listeners.forEach((f) => f());
}
function schedule() {
  window.clearTimeout(timer);
  timer = window.setTimeout(async () => { await refreshSocial(); schedule(); }, fast > 0 ? 10_000 : 30_000);
}

/** The shared store; `quick` asks for the faster refresh while the caller is on screen. */
export function useSocialState(quick = false) {
  const [, tick] = useState(0);
  useEffect(() => {
    const on = () => tick((x) => x + 1);
    listeners.add(on);
    if (quick) fast++;
    if (!snapshot.data) refreshSocial();
    schedule();
    return () => { listeners.delete(on); if (quick) fast--; };
  }, [quick]);
  return snapshot;
}

export function useSocial(quick = false) { return useSocialState(quick).data; }
