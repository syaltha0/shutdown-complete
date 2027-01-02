import { useEffect, useState } from 'react';
import { useT } from '../lib/i18n';
import type { SaveStatus } from '../lib/useDoc';
import { SkForm, SkScreen } from './Skeleton';
import { SyncDetailsButton } from './SyncDetails';

/** Quiet placeholder for a lazy-loaded screen while its chunk arrives, in the shape of the screen at `path`. */
export function ScreenLoading({ label, full, path = '/plan' }: { label?: string; full?: boolean; path?: string }) {
  const T = useT();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setShown(true), 150);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <div className={full ? 'loading-screen screen-loading' : 'screen-wait screen-loading'} role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">{label ?? T.save.loading}</span>
      {shown && (
        <div className="screen-loading-body">{full ? <SkForm /> : <SkScreen path={path} />}</div>
      )}
    </div>
  );
}

/** The stamp in the title row speaks only when something is wrong; a normal save stays silent. */
export function SaveStamp({ status }: { status: SaveStatus }) {
  const save = useT().save;
  const text = status === 'error' ? save[status] : '';
  return <span className="stamp" role="status" aria-live="polite">{text && <span className="m-fade">{text}</span>}</span>;
}

/** A part of a screen that could not load: says so and offers another try, instead of showing it as empty. */
export function LoadFailed({ retry }: { retry: () => void }) {
  const T = useT();
  return (
    <div className="notice error" role="alert">
      <span>{T.loadFailed}</span>
      <button type="button" className="btn ghost" onClick={retry}>{T.retry}</button>
    </div>
  );
}

/** Shown inside the screen, above its content, when a save failed or another device won. */
export function DocNotice({ status, error, retry }: { status: SaveStatus; error: string | null; retry: () => void }) {
  const T = useT();
  // a refused local version is kept and shown by ConflictDraft; a conflict with nothing to keep only refreshes the page
  if (status === 'conflict') return null;
  // offline is said once, for the whole app, by OfflineQueue
  if (status === 'offline') return null;
  if (status === 'error') {
    return (
      <div className="notice error" role="alert">
        <span>{error || T.somethingWrong} {T.errorKept}</span>
        <span className="sync-notice-actions">
          <SyncDetailsButton />
          <button type="button" className="btn ghost" onClick={retry}>{T.retry}</button>
        </span>
      </div>
    );
  }
  return null;
}
