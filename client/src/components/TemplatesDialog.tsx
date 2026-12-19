import { useEffect, useState } from 'react';
import { OverlayDialog } from './OverlayDialog';
import { addDays, clock, weekdayLong } from '../lib/dates';
import { useT } from '../lib/i18n';
import { effectivePlan, emptyDay, type Column, type DayDoc, type DayTemplate } from '../lib/model';
import { onLinkClick } from '../lib/router';
import { useDoc } from '../lib/useDoc';
import { planTemplate, templateFromBlocks, weekdayNames, type TemplateBlockStatus } from '../lib/templates';

export function DayChips({ days, onChange, label }: { days: number[]; onChange: (d: number[]) => void; label: string }) {
  const names = weekdayNames();
  return (
    <div className="day-chips" role="group" aria-label={label}>
      {names.map((n, i) => (
        <button key={i} type="button" aria-pressed={days.includes(i)}
          onClick={() => onChange(days.includes(i) ? days.filter((x) => x !== i) : [...days, i].sort())}>{n}</button>
      ))}
    </div>
  );
}

/** A past day's plan as it was carried out (revisions included), offered like a template. Calendar events are left
 * out: they come back by themselves when the calendar has them. */
function dayAsTemplate(id: string, name: string, day: DayDoc): DayTemplate {
  return { ...templateFromBlocks(name, [], effectivePlan(day).filter((b) => !b.source && b.end > b.start)), id };
}

/** Reads yesterday and the same day last week only while the dialog is open, and hands them up as templates. */
function PastDays({ date, onChange }: { date: string; onChange: (t: DayTemplate[]) => void }) {
  const T = useT();
  const y = addDays(date, -1), w = addDays(date, -7);
  const { value: yd } = useDoc<DayDoc>(`day:${y}`, emptyDay);
  const { value: wd } = useDoc<DayDoc>(`day:${w}`, emptyDay);
  useEffect(() => {
    onChange([
      ...(yd ? [dayAsTemplate(`day:${y}`, T.tplFromYesterday, yd)] : []),
      ...(wd ? [dayAsTemplate(`day:${w}`, T.tplFromLastWeek(weekdayLong(w)), wd)] : []),
    ].filter((t) => t.blocks.length > 0));
  }, [yd, wd, y, w, T, onChange]);
  return null;
}

/** Apply a template to the day (with a per-block preview before writing), copy another day's blocks, or save the day
 * as a new template. */
export function TemplatesDialog({
  open, date, templates, column, floor, canSave, weekday, isOff, onApply, onSave, onClose,
}: {
  open: boolean;
  /** the day being planned: yesterday and the same day last week are offered to copy */
  date?: string;
  /** the template is switched off for this date (a day-off exception): applying it does nothing */
  isOff?: (t: DayTemplate) => boolean;
  templates: DayTemplate[];
  column: Column;
  floor: number;
  canSave: boolean;
  weekday: number;
  onApply: (t: DayTemplate) => void;
  onSave: (name: string, days: number[]) => void;
  onClose: () => void;
}) {
  const T = useT();
  const [name, setName] = useState('');
  const [days, setDays] = useState<number[]>([weekday]);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [past, setPast] = useState<DayTemplate[]>([]);
  const names = weekdayNames();
  useEffect(() => { if (open) { setName(''); setDays([weekday]); setPreviewId(null); } }, [open, weekday]);

  const previewTpl = previewId ? [...templates, ...past].find((t) => t.id === previewId) ?? null : null;
  const plan = previewTpl ? planTemplate(column, previewTpl, floor) : null;
  const hasRevision = column.from != null;
  const outcomeText = (status: TemplateBlockStatus) => {
    if (status === 'add') return T.tplOutcomeAdd;
    if (status === 'before-floor') return hasRevision ? T.tplOutcomeBeforeRevision : T.tplOutcomeBeforeStart;
    return T.tplOutcomeOverlap;
  };

  if (previewTpl && plan) {
    return (
      <OverlayDialog open={open} className="sheet" labelledBy="tp-preview-title" focusTitle title={T.tplApplyNamed(previewTpl.name)} onClose={onClose} footer={<>
        <button type="button" className="btn" onClick={onClose}>{T.cancel}</button>
        <div className="right">
          <button type="button" className="btn primary" disabled={plan.toAdd.length === 0 || !!isOff?.(previewTpl)}
            onClick={() => { onApply(previewTpl); setPreviewId(null); }}>
            {T.tplConfirmApply(plan.toAdd.length)}
          </button>
        </div>
      </>}>
        <p className="muted" data-testid="tpl-preview-summary">{isOff?.(previewTpl) ? T.tplOffToday : T.tplPreviewSummary(plan.toAdd.length, plan.outcomes.length - plan.toAdd.length)}</p>
        <div className="tpl-list" data-testid="tpl-preview-list">
          {plan.outcomes.map((o, i) => (
            <div className="tpl-row" key={`${o.block.start}-${o.block.end}-${i}`} data-outcome={o.status}>
              <span>
                <b>{o.block.label || T.untitledBlock}</b>
                <small className="muted num">{clock(o.block.start)}–{clock(o.block.end)}</small>
              </span>
              <small className={o.status === 'add' ? '' : 'muted'}>{outcomeText(o.status)}</small>
            </div>
          ))}
        </div>
      </OverlayDialog>
    );
  }

  return (
    <OverlayDialog open={open} className="sheet" labelledBy="tp-title" focusTitle={!canSave} title={T.tplTitle} onClose={onClose}
      form={{ onSubmit: (e) => { e.preventDefault(); if (name.trim()) onSave(name.trim(), days); } }} footer={<>
        <button type="button" className="btn" onClick={onClose}>{T.cancel}</button>
          <div className="right"><button type="submit" className="btn primary" disabled={!canSave || !name.trim()}>{T.tplSave}</button></div>
      </>}>
<a className="btn" href="/templates" onClick={onLinkClick}>{T.editTemplates}</a>
        {templates.length === 0 ? <p className="muted">{T.tplNone}</p> : (
          <div className="tpl-list">
            {templates.map((t) => (
              <div className="tpl-row" key={t.id}>
                <span>
                  <b>{t.name}</b>
                  <small className="muted">{T.tplBlocks(t.blocks.length)}{t.days.length ? ` · ${t.days.map((d) => names[d]).join(', ')}` : ''}</small>
                </span>
                <button type="button" className="btn" onClick={() => setPreviewId(t.id)}>{T.tplApply}</button>
              </div>
            ))}
          </div>
        )}
        {date && open && <PastDays date={date} onChange={setPast} />}
        {date && (
          <div className="tpl-from-day">
            <b>{T.tplFromDayTitle}</b>
            {past.length === 0 ? <p className="muted">{T.tplFromDayEmpty}</p> : (
              <div className="tpl-list">
                {past.map((t) => (
                  <div className="tpl-row" key={t.id}>
                    <span>
                      <b>{t.name}</b>
                      <small className="muted">{T.tplBlocks(t.blocks.length)}</small>
                    </span>
                    <button type="button" className="btn" onClick={() => setPreviewId(t.id)}>{T.tplApply}</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="tpl-save">
          <b>{T.tplSaveTitle}</b>
          {canSave ? (
            <>
              <div className="field">
                <label htmlFor="tp-name">{T.tplName}</label>
                <input id="tp-name" className="input" data-overlay-focus value={name} placeholder={T.tplNamePh} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="field">
                <span className="label">{T.tplDays}</span>
                <DayChips days={days} onChange={setDays} label={T.tplDays} />
              </div>
            </>
          ) : <p className="muted">{T.tplNothingToSave}</p>}
        </div>
    </OverlayDialog>
  );
}
