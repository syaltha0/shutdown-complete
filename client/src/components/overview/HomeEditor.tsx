import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { useSettings } from '../../App';
import { same } from '../../lib/drafts';
import { changeHomeCard, defaultHome, moveHomeCard, resolveHome, type HomeCardId, type HomeLayout, type HomeSize, type HomeV1 } from '../../lib/homeLayout';
import { useT } from '../../lib/i18n';
import { setNavigationGuard } from '../../lib/router';
import { confirmAction } from '../ConfirmDialog';
import { homeRegistry, visibleHomeCard } from './registry';

interface EditSession {
  base?: HomeLayout;
  layout?: HomeV1;
  seed: HomeV1;
  history: (HomeV1 | undefined)[];
}

export function useHomeEditor(grid: RefObject<HTMLDivElement | null>) {
  const T = useT(), W = T.homeEdit;
  const { settings, update, status = 'saved', retry } = useSettings();
  const { layout: saved, future } = resolveHome(settings.home);
  const [session, setSession] = useState<EditSession>();
  const [gallery, setGallery] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [move, setMove] = useState<{ id: HomeCardId; preview?: HomeV1 }>();
  const savingRef = useRef(false);
  const confirming = useRef(false);
  const discardApproved = useRef(false);
  const customize = useRef<HTMLButtonElement>(null);
  const addCards = useRef<HTMLButtonElement>(null);
  const layout = session ? move?.preview ?? session.layout : saved;
  const seed = session?.seed ?? defaultHome();
  const dirty = !!session && !same(session.layout, resolveHome(session.base).layout);
  const visible = (value: HomeV1) => value.cards.filter(card => visibleHomeCard(card, settings));
  const focus = (id?: HomeCardId, reveal = false) => requestAnimationFrame(() => {
    const card = id ? grid.current?.querySelector(`[data-home-card="${id}"]`) : undefined;
    const handle = card?.querySelector<HTMLButtonElement>('[data-home-move]');
    const button = handle?.getClientRects().length ? handle : card?.querySelector<HTMLButtonElement>('.home-card-menu') ?? addCards.current;
    if (reveal) button?.scrollIntoView({ block: 'nearest' });
    (button ?? addCards.current)?.focus({ preventScroll: true });
  });
  const announce = (value: HomeV1, id: HomeCardId) => {
    const cards = visible(value), index = cards.findIndex(card => card.id === id);
    if (index >= 0) setAnnouncement(W.position(homeRegistry[id].title(T), index + 1, cards.length, W.sizes[cards[index].size as HomeSize]));
  };
  const start = (openGallery = false) => {
    if (future || savingRef.current) return;
    discardApproved.current = false;
    setSession({ base: settings.home, layout: saved, seed: defaultHome(matchMedia('(max-width: 860px)').matches), history: [] });
    setConflict(false);
    setGallery(openGallery);
    if (!openGallery) focus();
  };
  const close = () => {
    setSession(undefined);
    setGallery(false);
    setMove(undefined);
    setConflict(false);
    setAnnouncement('');
    requestAnimationFrame(() => customize.current?.focus({ preventScroll: true }));
  };
  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', unload);
    const unregister = setNavigationGuard(retryNavigation => {
      if (discardApproved.current) return true;
      if (!confirming.current && !savingRef.current) {
        confirming.current = true;
        void confirmAction(W.discard, W.unsaved, W.discardAction, T.cancel).then(approved => {
          if (approved) {
            discardApproved.current = true;
            close();
            window.setTimeout(retryNavigation, 0);
          }
        }).finally(() => { confirming.current = false; });
      }
      return false;
    });
    return () => { unregister(); window.removeEventListener('beforeunload', unload); };
  }, [dirty, T.cancel, W.discard, W.unsaved, W.discardAction]);

  const apply = (next?: HomeV1) => {
    setMove(undefined);
    setSession(current => !current || same(current.layout, next) ? current
      : { ...current, layout: next, history: [...current.history, current.layout] });
  };
  const undo = () => {
    setMove(undefined);
    setSession(current => current?.history.length
      ? { ...current, layout: current.history.at(-1), history: current.history.slice(0, -1) } : current);
  };
  const moveRelative = (id: HomeCardId, offset: number, preview = false) => {
    const source = layout ?? seed;
    const cards = visible(source);
    const index = cards.findIndex(card => card.id === id);
    const target = cards[index + offset];
    if (index < 0 || !target) return;
    const next = moveHomeCard(source, id, target.id, offset > 0);
    if (preview) setMove({ id, preview: next });
    else apply(next);
    announce(next, id);
    focus(id, true);
  };
  const resize = (id: HomeCardId, size: HomeSize) => {
    const source = layout ?? seed;
    if (source.cards.find(card => card.id === id)?.size === size) return;
    const next = changeHomeCard(source, id, { size });
    apply(next);
    announce(next, id);
    focus(id);
  };
  const hide = (id: HomeCardId) => {
    const source = layout ?? seed, cards = visible(source);
    const index = cards.findIndex(card => card.id === id);
    apply(changeHomeCard(source, id, { hidden: true }));
    focus((cards[index + 1] ?? cards[index - 1])?.id, true);
  };
  const show = (id: HomeCardId) => {
    const next = changeHomeCard(layout ?? seed, id, { hidden: false });
    apply(next);
    setGallery(false);
    announce(next, id);
    focus(id, true);
  };
  const moveKeys = (id: HomeCardId, event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === ' ' && !event.repeat) {
      event.preventDefault();
      if (move?.id === id) {
        if (move.preview) apply(move.preview);
        else setMove(undefined);
      } else {
        setMove({ id });
        announce(layout ?? seed, id);
      }
    } else if (move?.id === id) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setMove(undefined);
        announce(session?.layout ?? seed, id);
        focus(id);
      } else if (['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'].includes(event.key)) {
        event.preventDefault();
        moveRelative(id, event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1, true);
      }
    }
  };
  const busy = status === 'unsaved' || status === 'saving' || status === 'offline' || status === 'error';
  const save = async (replace = false) => {
    if (!session || savingRef.current || move) return;
    if (!dirty) { close(); return; }
    savingRef.current = true;
    setSaving(true);
    let changed = false;
    try {
      await update(current => {
        if (resolveHome(current.home).future || !same(current.home, replace ? settings.home : session.base)) {
          changed = true;
          return current;
        }
        const next = { ...current };
        if (session.layout) next.home = session.layout;
        else delete next.home;
        return next;
      }, 'home');
      if (changed) setConflict(true);
      else close();
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  return {
    session, layout, seed, future, customize, addCards, gallery, setGallery, start, close, apply, undo,
    conflict, reload: () => { if (future) close(); else start(); }, save, saving, busy, status, retry, visible, moveRelative,
    show, hide, resize, move, moveKeys, cancelMove: () => setMove(undefined), announcement,
  };
}
