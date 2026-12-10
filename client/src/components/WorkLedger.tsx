import { useState } from 'react';
import { activeColumn, uid, type DayDoc, type FocusReason } from '../lib/model';
import { clock, duration } from '../lib/dates';
import { useT } from '../lib/i18n';

const REASONS: FocusReason[] = ['interrupted', 'ranLong', 'energy', 'changed'];

/**
 * What actually happened: each planned block of the day with the focus logged on it, and a quick way to add time
 * worked away from the timer (stored as a focus session marked "manual", so every focus total counts it) with an
 * optional reason the plan changed.
 */
export function WorkLedger({ day, update }: { day: DayDoc; update: (fn: (d: DayDoc) => DayDoc) => void }) {
  const T = useT(), W = T.ledger;
  const [reason, setReason] = useState<Record<string, FocusReason | undefined>>({});
  const [editing, setEditing] = useState<{ id: string; minutes: string } | null>(null);
  const blocks = activeColumn(day).blocks.filter((b) => b.end > b.start);
  if (!blocks.length) return null;
  const sessions = day.focus?.sessions ?? [];
  const logged = (id: string) => sessions.filter((s) => s.blockId === id).reduce((n, s) => n + s.minutes, 0);
  const manualFor = (id: string) => sessions.filter((s) => s.blockId === id && s.source === 'manual');
  const add = (blockId: string, minutes: number) => update((d) => {
    const b = activeColumn(d).blocks.find((x) => x.id === blockId);
    if (!b || !(minutes > 0)) return d;
    const now = new Date().toISOString();
    const session = {
      id: uid(), blockId: b.id, label: b.label, kind: b.kind, ...(b.subject ? { subject: b.subject } : {}),
      start: now, end: now, minutes: Math.min(600, Math.round(minutes)), source: 'manual' as const,
      ...(reason[blockId] ? { reason: reason[blockId] } : {}),
    };
    return { ...d, focus: { active: d.focus?.active ?? null, ...d.focus, sessions: [...(d.focus?.sessions ?? []), session] } };
  });
  const editMinutes = (sessionId: string, minutes: number) => update((d) => {
    if (!(minutes > 0)) return d;
    const cur = d.focus?.sessions ?? [];
    if (!cur.some((s) => s.id === sessionId && s.source === 'manual')) return d;
    const clamped = Math.min(600, Math.max(1, Math.round(minutes)));
    return {
      ...d,
      focus: {
        active: d.focus?.active ?? null,
        ...d.focus,
        sessions: cur.map((s) => (s.id === sessionId && s.source === 'manual' ? { ...s, minutes: clamped } : s)),
      },
    };
  });
  const remove = (sessionId: string) => update((d) => {
    const cur = d.focus?.sessions ?? [];
    if (!cur.some((s) => s.id === sessionId && s.source === 'manual')) return d;
    return {
      ...d,
      focus: {
        active: d.focus?.active ?? null,
        ...d.focus,
        sessions: cur.filter((s) => !(s.id === sessionId && s.source === 'manual')),
      },
    };
  });
  return (
    <div className="work-ledger">
      <h3 className="wl-title">{W.title}</h3>
      <p className="muted wl-about">{W.about}</p>
      <ul className="wl-list">
        {blocks.map((b) => {
          const blockLabel = b.label || T.untitledBlock;
          const entries = manualFor(b.id);
          return (
            <li key={b.id} className="wl-row">
              <span className="wl-name"><span>{blockLabel}</span><small className="muted num">{clock(b.start)}–{clock(b.end)} · {W.logged(duration(logged(b.id)))}</small></span>
              <span className="wl-acts">
                {[15, 30, 45].map((m) => (
                  <button key={m} type="button" className="btn ghost sm num" aria-label={W.addFor(m, blockLabel)} onClick={() => add(b.id, m)}>+{m}</button>
                ))}
                <select className="input sm" aria-label={W.reasonFor(blockLabel)} value={reason[b.id] ?? ''}
                  onChange={(e) => setReason((r) => ({ ...r, [b.id]: (e.target.value || undefined) as FocusReason | undefined }))}>
                  <option value="">{W.noReason}</option>
                  {REASONS.map((x) => <option key={x} value={x}>{W.reasons[x]}</option>)}
                </select>
              </span>
              {entries.length > 0 && (
                <ul className="wl-entries" data-manual-entries>
                  {entries.map((s) => (
                    <li key={s.id} className="wl-entry" data-manual-session={s.id}>
                      {editing?.id === s.id ? (
                        <form className="wl-entry-edit" onSubmit={(e) => {
                          e.preventDefault();
                          const val = Number(editing.minutes);
                          if (Number.isFinite(val) && val > 0) editMinutes(s.id, val);
                          setEditing(null);
                        }}>
                          <input
                            className="input sm num"
                            type="number"
                            min={1}
                            max={600}
                            aria-label={W.minutesLabel(blockLabel)}
                            value={editing.minutes}
                            onChange={(e) => setEditing({ id: s.id, minutes: e.target.value })}
                          />
                          <button type="submit" className="btn sm primary">{T.saveBlock}</button>
                          <button type="button" className="btn sm ghost" onClick={() => setEditing(null)}>{T.cancel}</button>
                        </form>
                      ) : (
                        <>
                          <span className="muted num">+{duration(s.minutes)}{s.reason ? ` · ${W.reasons[s.reason]}` : ''}</span>
                          <span className="wl-entry-acts">
                            <button type="button" className="btn ghost sm" data-edit-manual={s.id} aria-label={W.editEntry(s.minutes, blockLabel)}
                              onClick={() => setEditing({ id: s.id, minutes: String(s.minutes) })}>{W.edit}</button>
                            <button type="button" className="btn ghost sm" data-remove-manual={s.id} aria-label={W.removeEntry(s.minutes, blockLabel)}
                              onClick={() => remove(s.id)}>{W.remove}</button>
                          </span>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
