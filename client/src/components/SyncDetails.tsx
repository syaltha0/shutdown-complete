import { createContext, useCallback, useContext, useState, useSyncExternalStore, type ReactNode } from 'react';
import { fmtDay, monthTitle, weekNumber } from '../lib/dates';
import { draftKeys, draftRevision, readDrafts, subscribeDrafts } from '../lib/drafts';
import { useT } from '../lib/i18n';
import { pendingDocRevision, pendingDocs, retryNow, subscribePendingDocs } from '../lib/useDoc';
import { OverlayDialog } from './OverlayDialog';

const OpenSyncDetails = createContext<(() => void) | null>(null);

export function SyncDetailsProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);
  return <OpenSyncDetails.Provider value={show}>
    {children}
    {open && <SyncDetails onClose={() => setOpen(false)} />}
  </OpenSyncDetails.Provider>;
}

export function SyncDetailsButton() {
  const T = useT();
  const show = useContext(OpenSyncDetails);
  return show && <button type="button" className="btn ghost sync-details-trigger" aria-haspopup="dialog" onClick={show}>{T.syncDetails.open}</button>;
}

function docLabel(key: string, T: ReturnType<typeof useT>, name?: string) {
  const [kind, id] = key.split(':');
  switch (kind) {
    case 'day': return `${T.calendarViews.day} · ${fmtDay(id, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}`;
    case 'week': return `${T.weekN(weekNumber(id))} · ${id.slice(0, 4)}`;
    case 'month': return monthTitle(id);
    case 'quarter': return `${T.nav.quarter} ${id.at(-1)} · ${id.slice(0, 4)}`;
    case 'year': return `${T.nav.year} · ${id}`;
    case 'settings': return T.nav.settings;
    case 'inbox': return T.nav.inbox;
    case 'boards': return T.nav.boards;
    case 'team': {
      const draft = readDrafts(key)[0]?.value as { name?: string } | undefined;
      return `${T.syncDetails.teamProject} · ${name || draft?.name || id}`;
    }
    default: return key;
  }
}

function subscribeOnline(listener: () => void) {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

function SyncDetails({ onClose }: { onClose: () => void }) {
  const T = useT(), S = T.syncDetails;
  useSyncExternalStore(subscribePendingDocs, pendingDocRevision);
  useSyncExternalStore(subscribeDrafts, draftRevision);
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine);
  const pending = new Map(pendingDocs().map(doc => [doc.key, doc]));
  const drafts = new Set(draftKeys());
  const keys = [...new Set([...pending.keys(), ...drafts])];
  const canRetry = online && pending.size > 0;

  return <OverlayDialog title={S.title} className="sync-details" variant="utility" onClose={onClose}
    footer={<button type="button" className="btn" aria-disabled={!canRetry} onClick={() => { if (canRetry) retryNow(); }}>{T.retry}</button>}>
    <div aria-live="polite">
      {keys.length === 0 ? <p className="muted">{S.clear}</p> : <ul className="sync-details-list">
        {keys.map(key => {
          const doc = pending.get(key);
          const reason = doc?.status === 'error' ? doc.error?.slice(0, 160) || S.rejected
            : doc?.status === 'offline' && online ? S.unreachable : null;
          return <li key={key}>
            <b>{docLabel(key, T, doc?.name)}</b>
            {doc && <span className="muted">{reason ? S.failed(reason) : S.waiting}</span>}
            {drafts.has(key) && <span className="muted">{S.conflict}</span>}
          </li>;
        })}
      </ul>}
    </div>
  </OverlayDialog>;
}
