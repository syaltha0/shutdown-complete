import { foldSearch } from '../../../server/src/search-text.mjs';
import { OverlayDialog } from './OverlayDialog';
import { IconX } from './Icons';
import { useEffect, useRef, useState } from 'react';
import { monthOf, quarterOf, today, displayWeekOf as weekOf } from '../lib/dates';
import { useT } from '../lib/i18n';
import { navigate } from '../lib/router';
import { useSettings } from '../App';
import { featureOn } from '../lib/model';
import { dismissUndo, undo, undoStep, useUndoOffer } from '../lib/undo';
import { prefersMotion } from '../lib/motion';

// Keyboard shortcuts for the planner, and the note that offers to undo a deletion.
// Single keys work anywhere except while typing in a field or with a dialog open; ? lists them.

/** Screens listen for these to do their part (the Day screen adds a block, opens the revise dialog). */
export const SHORTCUT = 'sc:shortcut';
export type ShortcutAction = 'new-block' | 'revise';

const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

export function Shortcuts({ paletteOpen = false }: { paletteOpen?: boolean }) {
  const T = useT(), K = T.keys;
  const [help, setHelp] = useState(false);
  const [query, setQuery] = useState('');
  const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform;
  const mod = /mac|iphone|ipad/i.test(platform) ? '⌘' : 'Ctrl';
  const { settings } = useSettings();
  const paletteRef = useRef(paletteOpen);
  paletteRef.current = paletteOpen;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => {
    const open = () => setHelp(true);
    window.addEventListener('sc:help', open);
    return () => window.removeEventListener('sc:help', open);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (paletteRef.current) return;
      // undo step by step: Ctrl+Z / ⌘Z, unless a text field is undoing its own typing
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') {
        if (!typing(e.target) && undoStep()) e.preventDefault();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || typing(e.target)) return;
      if (document.querySelector('dialog[open]') || document.querySelector('.more-sheet, .tour, .focus-room')) return;
      if (location.pathname.startsWith('/focus') && [' ', 's', 'r', '+', '='].includes(e.key.toLowerCase())) return;
      const t = today();
      const go = (to: string) => { e.preventDefault(); navigate(to); };
      const step = (dir: 'first' | 'last') => {
        const a = document.querySelector<HTMLAnchorElement>(`.canvas .stepper a:${dir}-child`);
        if (a) { e.preventDefault(); a.click(); }
      };
      const tell = (action: ShortcutAction) => { e.preventDefault(); window.dispatchEvent(new CustomEvent(SHORTCUT, { detail: action })); };
      switch (e.key) {
        case '?': e.preventDefault(); setHelp(true); break;
        case 'a': go('/agenda'); break;
        case 't': go(`/day/${t}`); break;
        case 'w': go(`/week/${weekOf(t)}`); break;
        case 'm': if (featureOn(settingsRef.current, 'longTerm')) go(`/month/${monthOf(t)}`); break;
        case 'y': if (featureOn(settingsRef.current, 'longTerm')) go(`/year/${t.slice(0,4)}`); break;
        case 'q': if (featureOn(settingsRef.current, 'longTerm')) go(`/quarter/${quarterOf(t)}`); break;
        case 'f': go('/focus'); break;
        case 'h': if (featureOn(settingsRef.current, 'habits')) go('/habits'); break;
        case 'i': if (featureOn(settingsRef.current, 'inbox')) go('/tasks'); break;
        case 's': go(`/shutdown/${t}`); break;
        case 'p': go(`/plan/${weekOf(t)}`); break;
        case 'ArrowLeft': step('first'); break;
        case 'ArrowRight': step('last'); break;
        case 'n': tell('new-block'); break;
        case 'r': tell('revise'); break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => { if (!help) setQuery(''); }, [help]);

  // Each inner array is a chord; multiple chords are alternatives.
  type Row = [string[][], string];
  const row = (key: string, label: string): Row => [[[key]], label];
  const groups: [string, Row[]][] = [
    [K.navigation, [row('T', K.today), row('W', K.week),
      ...(featureOn(settings, 'longTerm') ? [row('M', K.month), row('Q', K.quarter), row('Y', T.year.current)] : []),
      row('A', T.calendarViews.agenda), row('P', K.planWeek), row('F', K.focus),
      ...(featureOn(settings, 'habits') ? [row('H', K.habits)] : []),
      ...(featureOn(settings, 'inbox') ? [row('I', K.inbox)] : []), row('S', K.shutdown)]],
    [K.planning, [[[['←'], ['→']], K.prevNext], row('N', K.newBlock), row('R', K.revise), [[['Enter'], [K.space]], K.openBlock], [[['Alt', '\u2191'], ['Alt', '\u2193']], K.moveBlock], [[['Alt', 'Shift', '\u2191'], ['Alt', 'Shift', '\u2193']], K.resizeBlock]]],
    ...(featureOn(settings, 'inbox') ? [[K.tasks, [row('N', K.newTask), row('/', K.searchTasks), row('X', K.selectTasks)]] as [string, Row[]]] : []),
    ...(featureOn(settings, 'boards') ? [[K.boards, [[[['←'], ['↑'], ['↓'], ['→']], K.goCard], [[['Alt', '←'], ['Alt', '→']], K.moveCardList], [[['Alt', '↑'], ['Alt', '↓']], K.moveCard]]] as [string, Row[]]] : []),
    [K.focus, [row(K.space, K.focusSpace), row('S', K.focusSkip), row('R', K.focusReset), [[['+'], ['=']], K.focusExtend], [[['Alt', 'P']], K.pauseFocus], row('Esc', K.leaveRoom)]],
    [K.general, [[[[mod, 'K']], T.historySearch.placeholder], [[[mod, 'Z']], K.undo], row('?', K.help), row('Esc', K.dismiss)]],
  ];
  const needle = foldSearch(query.trim());
  const filtered = groups.map(([title, rows]): [string, Row[]] => [title, rows.filter(([keys, label]) =>
    foldSearch(title + ' ' + label + ' ' + keys.map(chord => chord.join(' + ')).join(' ')).includes(needle))]).filter(([, rows]) => rows.length);
  return (
    <>
      <OverlayDialog open={help} variant="utility" className="sheet keys-sheet" labelledBy="keys-h"
        title={K.title} onClose={() => setHelp(false)} footer={<p className="keys-foot">{K.physical}</p>}
        leading={<div className="keys-search">
          <label htmlFor="keys-search">{K.search}</label>
          <input data-overlay-focus id="keys-search" type="search" value={query} onChange={e => setQuery(e.target.value)} autoComplete="off" />
        </div>}>
        <div className="keys-body">
          <p className="keys-context">{K.context}</p>
          <div className="keys-grid">
            {filtered.map(([title, rows]) => <section className="keys-group" key={title}><h3>{title}</h3><dl className="keys">
              {rows.map(([chords, what]) => <div key={what}>
                <dt>{what}</dt><dd>{chords.map((chord, i) => <span className="keys-chord" key={chord.join()}>
                  {i > 0 && <span className="keys-separator">/</span>}
                  {chord.map((key, j) => <span className="keys-key" key={key}>{j > 0 && <span className="keys-separator">+</span>}<kbd>{key}</kbd></span>)}
                </span>)}</dd>
              </div>)}
            </dl></section>)}
          </div>
          {!filtered.length && <p className="empty" role="status">{K.noResults}</p>}
        </div>
      </OverlayDialog>
      <UndoNote />
    </>
  );
}

/** The note at the bottom after a deletion: what went, and a way to put it back. */
function UndoNote() {
  const T = useT();
  const offer = useUndoOffer();
  // when the note goes (undone, dismissed or timed out) its last words fade out instead of vanishing at once
  const [leaving, setLeaving] = useState<typeof offer>(null);
  const last = useRef(offer);
  useEffect(() => {
    const was = last.current;
    last.current = offer;
    if (offer || !was || !prefersMotion()) { setLeaving(null); return; }
    setLeaving(was);
    const t = window.setTimeout(() => setLeaving(null), 180);
    return () => window.clearTimeout(t);
  }, [offer]);
  if (!offer) return leaving ? <div className="undo-note is-leaving" aria-hidden="true" inert key={leaving.id}><span>{leaving.message}</span></div> : null;
  return (
    <div className="undo-note" role="status" key={offer.id}>
      <span>{offer.undone ? T.undone(offer.message) : offer.message}</span>
      {!offer.undone && <button type="button" className="btn" onClick={() => undo()}>{offer.action ?? T.undo}</button>}
      <button type="button" className="btn ghost icon" aria-label={T.close} onClick={dismissUndo}><IconX /></button>
    </div>
  );
}
