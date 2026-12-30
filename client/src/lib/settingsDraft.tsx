import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useT } from './i18n';
import { setNavigationGuard } from './router';
import { confirmAction } from '../components/ConfirmDialog';

type Edit = { save: () => Promise<unknown>; reset: () => void };
const Context = createContext<(key: string, edit: Edit | null) => void>(() => {});
const StatusContext = createContext({ dirty: false, busy: false });
export const useSettingsDraftStatus = () => useContext(StatusContext);

/** Register only ordinary preferences; explicit security actions keep their own submit. */
export function useSettingsDraft(key: string, dirty: boolean, save: Edit['save'], reset: Edit['reset']) {
  const register = useContext(Context);
  const latest = useRef({ save, reset });
  latest.current = { save, reset };
  useEffect(() => {
    register(key, dirty ? { save: () => latest.current.save(), reset: () => latest.current.reset() } : null);
    return () => register(key, null);
  }, [key, dirty, register]);
}

export function SettingsDrafts({ children }: { children: ReactNode }) {
  const T = useT(), W = T.settingsDraft;
  const edits = useRef(new Map<string, Edit>());
  const [count, setCount] = useState(0), [busy, setBusy] = useState(false), [error, setError] = useState(false);
  // An optimistic store update can unregister the last edit before its PUT settles.
  const active = count > 0 || busy;
  const [warning, setWarning] = useState(0);
  const warned = useRef(false);
  const confirming = useRef(false);
  const discardApproved = useRef(false);
  const discard = async (retry?: () => void) => {
    if (confirming.current) return;
    confirming.current = true;
    try {
      if (await confirmAction(W.discard, W.unsaved, W.reset, T.cancel)) {
        discardApproved.current = true;
        reset();
        if (retry) window.setTimeout(retry, 0);
      }
    } finally { confirming.current = false; }
  };
  useEffect(() => {
    if (!warning) return;
    const timer = window.setTimeout(() => setWarning(0), 1500);
    return () => window.clearTimeout(timer);
  }, [warning]);
  const [register] = useState(() => (key: string, edit: Edit | null) => {
    if (edit) edits.current.set(key, edit); else edits.current.delete(key);
    setCount(edits.current.size);
  });
  const reset = () => { [...edits.current.values()].forEach(e => e.reset()); warned.current = false; setError(false); };
  const save = async () => {
    if (busy) return;
    setBusy(true); setError(false);
    try { for (const edit of [...edits.current.values()]) await edit.save(); warned.current = false; }
    catch { setError(true); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    if (!active) { warned.current = false; discardApproved.current = false; return; }
    return setNavigationGuard(retry => {
      if (discardApproved.current) return true;
      if (busy) return false;
      if (!warned.current) { warned.current = true; setWarning(n => n + 1); return false; }
      void discard(retry); return false;
    });
  }, [active, busy, W.discard]);
  useEffect(() => {
    if (!active) return;
    const unload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' || e.key === 'Enter' && !(e.target as HTMLElement).closest('input,textarea,select,button,form,[contenteditable]')) { e.preventDefault(); void save(); }
      if (e.key === 'Escape' && !busy && !(e.target as HTMLElement).closest('dialog')) { e.preventDefault(); void discard(); }
    };
    window.addEventListener('beforeunload', unload); window.addEventListener('keydown', key);
    return () => { window.removeEventListener('beforeunload', unload); window.removeEventListener('keydown', key); };
  }, [active, busy, W.discard]);
  return <Context.Provider value={register}><StatusContext.Provider value={{ dirty: active, busy }}>{children}</StatusContext.Provider>{active && <div key={warning} className={'settings-draft-bar' + (warning ? ' attention' : '')} role="region" aria-label={W.unsaved}>
    <span role="status" aria-live="polite">{error ? T.save.error : W.unsaved}</span>
    <div className="row-actions"><button className="btn" disabled={busy} onClick={reset}>{W.reset}</button><button className="btn primary" disabled={busy} onClick={() => void save()}>{busy ? T.save.saving : W.save}</button></div>
  </div>}</Context.Provider>;
}
