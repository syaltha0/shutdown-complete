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
  const blocks = activeColumn(day).blocks.filter((b) => b.end > b.start);
  if (!blocks.length) return null;
  const logged = (id: string) => (day.focus?.sessions ?? []).filter((s) => s.blockId === id).reduce((n, s) => n + s.minutes, 0);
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
  return (
    <div className="work-ledger">
      <h3 className="wl-title">{W.title}</h3>
      <p className="muted wl-about">{W.about}</p>
      <ul className="wl-list">
        {blocks.map((b) => (
          <li key={b.id} className="wl-row">
            <span className="wl-name"><span>{b.label || T.untitledBlock}</span><small className="muted num">{clock(b.start)}–{clock(b.end)} · {W.logged(duration(logged(b.id)))}</small></span>
            <span className="wl-acts">
              {[15, 30, 45].map((m) => (
                <button key={m} type="button" className="btn ghost sm num" aria-label={W.addFor(m, b.label || T.untitledBlock)} onClick={() => add(b.id, m)}>+{m}</button>
              ))}
              <select className="input sm" aria-label={W.reasonFor(b.label || T.untitledBlock)} value={reason[b.id] ?? ''}
                onChange={(e) => setReason((r) => ({ ...r, [b.id]: (e.target.value || undefined) as FocusReason | undefined }))}>
                <option value="">{W.noReason}</option>
                {REASONS.map((x) => <option key={x} value={x}>{W.reasons[x]}</option>)}
              </select>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
