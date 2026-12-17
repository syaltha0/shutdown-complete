import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useT } from '../lib/i18n';
import { today } from '../lib/dates';
import { clearDrafts, describe, draftKeys, draftRevision, finishFieldRestore, keysForPath, liveKeys, readDrafts, same, subscribeDrafts, toText, type Draft, type HomeField, type Section } from '../lib/drafts';
import { isHomeCard, resolveHome, type HomeSize } from '../lib/homeLayout';
import { restoreDraft, useDoc } from '../lib/useDoc';
import { homeRegistry } from './overview/registry';

const STACKED_QUERY = '(max-width: 560px)'; // Matches the conflict layout in styles/common.css.

/**
 * Shown when a save lost to another device (409): the local version was kept as a draft. A quiet note, then on request
 * the two versions side by side, in the fields a person knows (block names and times, notes, task texts).
 * Nothing is merged: the draft can be put back over the server's version (after a confirmation), copied or let go.
 */
export function ConflictDraft({ path }: { path: string }) {
  const rev = useSyncExternalStore(subscribeDrafts, draftRevision);
  const day = today();
  const found = useMemo(() => {
    const keys = [...new Set([...keysForPath(path, day), ...liveKeys()])];
    const stored = new Set(draftKeys());
    const key = keys.find((k) => stored.has(k) && readDrafts(k).length);
    return key ? { key, draft: readDrafts(key)[0] } : null;
  }, [path, day, rev]);
  return found ? <Note key={found.key + found.draft.at} docKey={found.key} draft={found.draft} /> : null;
}

function Note({ docKey, draft }: { docKey: string; draft: Draft }) {
  const T = useT(), D = T.draft;
  const [open, setOpen] = useState(false);
  const [reviewedVersion, setReviewedVersion] = useState<number | null>(null);
  const [restoreField, setRestoreField] = useState<HomeField>();
  const [restoring, setRestoring] = useState(false);
  const [restoreResult, setRestoreResult] = useState<'changed' | 'failed' | null>(null);
  const [copied, setCopied] = useState(false);
  const [stacked, setStacked] = useState(() => window.matchMedia(STACKED_QUERY).matches);
  useEffect(() => {
    const media = window.matchMedia(STACKED_QUERY);
    const sync = () => setStacked(media.matches);
    media.addEventListener('change', sync);
    sync();
    return () => media.removeEventListener('change', sync);
  }, []);
  const { value: server, version } = useDoc<unknown>(docKey, () => null);
  const comparisonChanged = reviewedVersion != null && reviewedVersion !== version;
  const ask = reviewedVersion != null && !comparisonChanged;
  const fields = Object.keys(draft.scope?.fields ?? {}) as HomeField[];
  const fieldLabel = (field: HomeField) => field === 'home' ? T.homeEdit.restoreLayout : T.homeEdit.restoreNote;
  const sides = useMemo(() => {
    const sections = (value: unknown) => {
      const sections = !draft.scope || draft.scope.other ? describe(docKey, value, D.words) : [];
      const settings = value as Record<string, unknown> | null;
      if (draft.scope?.fields.home) {
        const { layout, future } = resolveHome(settings?.home);
        const lines = layout?.cards.map(card => isHomeCard(card.id)
          ? [homeRegistry[card.id].title(T), T.homeEdit.sizes[card.size as HomeSize], card.hidden && T.homeEdit.show].filter(Boolean).join(' · ')
          : card.id);
        sections.push({ title: T.homeTitle, lines: lines ?? [future ? T.homeEdit.future : T.homeEdit.reset] });
      }
      if (draft.scope?.fields.homeScratchpad) sections.push({
        title: D.words.notes, lines: typeof settings?.homeScratchpad === 'string' ? settings.homeScratchpad.split('\n') : [], prose: true,
      });
      return sections;
    };
    const a = sections(server), b = sections(draft.value);
    return { a, b, hidden: (!draft.scope || draft.scope.other) && !same(server, draft.value) && a.every((s, i) => same(s.lines, b[i].lines)) };
  }, [docKey, server, draft, D, T]);
  const copy = () => {
    navigator.clipboard?.writeText(sides.hidden ? JSON.stringify(draft.value, null, 2) : toText(sides.b)).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 2000); }, () => { /* the clipboard is not available */ });
  };
  const confirmRestore = async (reviewed: number) => {
    setRestoring(true);
    const change = restoreField && draft.scope?.fields[restoreField];
    const result = await restoreDraft(docKey, change || draft.value, reviewed, restoreField);
    if (result === 'saved' && restoreField) finishFieldRestore(draft, restoreField);
    setRestoring(false);
    setReviewedVersion(null);
    setRestoreResult(result === 'saved' ? null : result);
  };
  return (
    <div className="draft" role="status">
      <div className="draft-head">
        <span>{D.notice}</span>
        <span className="draft-actions">
          <button type="button" className="btn ghost" aria-expanded={open} onClick={() => { setReviewedVersion(null); setOpen(!open); }}>{open ? D.hide : D.show}</button>
          <button type="button" className="btn ghost" disabled={restoring} onClick={() => clearDrafts(docKey)}>{D.dismiss}</button>
        </span>
      </div>
      {open && (
        <div className="draft-body">
          <div className="draft-cols" role="group">
            <b className="draft-col-head">{D.server}</b>
            <b className="draft-col-head">{D.mine}</b>
            {sides.a.map((s, i) => (s.lines.length || sides.b[i].lines.length) ? <Row key={i} server={s} mine={sides.b[i]} none={D.none} labels={[D.server, D.mine]} stacked={stacked} /> : null)}
          </div>
          {sides.hidden && <><p className="muted draft-hidden">{D.hiddenDiff}</p><div className="draft-cols"><Row server={{ title: D.server, lines: [JSON.stringify(server, null, 2)], prose: true }} mine={{ title: D.mine, lines: [JSON.stringify(draft.value, null, 2)], prose: true }} none={D.none} labels={null} stacked={stacked} /></div></>}
          <div className="draft-foot">
            {(comparisonChanged || restoreResult === 'changed') && <span>{D.comparisonChanged}</span>}
            {restoreResult === 'failed' && <span>{D.restoreFailed}</span>}
            {ask ? (
              <>
                <span>{restoreField === 'home' ? T.homeEdit.restoreLayoutAsk : restoreField === 'homeScratchpad' ? T.homeEdit.restoreNoteAsk : D.restoreAsk}</span>
                <button type="button" className="btn primary" disabled={restoring} onClick={() => { void confirmRestore(reviewedVersion); }}>{D.restoreYes}</button>
                <button type="button" className="btn ghost" disabled={restoring} onClick={() => setReviewedVersion(null)}>{D.cancel}</button>
              </>
            ) : (
              <>
                {fields.map(field => <button key={field} type="button" className="btn" disabled={restoring || version == null}
                  onClick={() => { setRestoreField(field); setRestoreResult(null); setReviewedVersion(version); }}>{fieldLabel(field)}</button>)}
                {(!draft.scope || draft.scope.other) && <button type="button" className="btn" disabled={restoring || version == null}
                  onClick={() => { setRestoreField(undefined); setRestoreResult(null); setReviewedVersion(version); }}>{D.restore}</button>}
                <button type="button" className="btn ghost" onClick={copy}>{copied ? D.copied : D.copy}</button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** One field, the server's lines on the left and the local ones on the right (stacked, each labelled, on a phone); a line the other side lacks is marked. */
function Row({ server, mine, none, labels, stacked }: { server: Section; mine: Section; none: string; labels: [string, string] | null; stacked: boolean }) {
  const side = (s: Section, other: Section, label: string | undefined) => (
    <div className="draft-cell">
      {label && <b className="draft-side">{label}</b>}
      <span className="draft-title">{s.title}</span>
      {s.lines.length ? (
        <ul className={s.prose ? 'draft-lines prose' : 'draft-lines'} role={stacked ? 'list' : undefined} aria-label={stacked ? label ?? s.title : undefined}>
          {s.lines.map((l, i) => <li key={i} className={other.lines.includes(l) ? undefined : 'changed'}>{l || ' '}</li>)}
        </ul>
      ) : <span className="muted">{none}</span>}
    </div>
  );
  return <>{side(server, mine, labels?.[0])}{side(mine, server, labels?.[1])}</>;
}
