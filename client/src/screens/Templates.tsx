import { OverlayDialog } from '../components/OverlayDialog';
import { TemplatesEditor } from '../components/TemplatesEditor';
import { onLinkClick } from '../lib/router';
import { useEffect, useState } from 'react';
import { clock, fmtDay, weekDays, weekOf, today } from '../lib/dates';
import { useT } from '../lib/i18n';
import { uid, type Block, type Column, type DayTemplate } from '../lib/model';

/** Monday-first short weekday names in the current language. */
export function weekdayNames() {
  return weekDays(weekOf(today())).map((d) => fmtDay(d, { weekday: 'short' }));
}

/** Monday = 0 … Sunday = 6 */
export const weekdayIndex = (date: string) => (new Date(`${date}T12:00:00`).getDay() + 6) % 7;

export type TemplateBlockStatus = 'add' | 'before-floor' | 'overlap';

export interface TemplateBlockOutcome {
  block: DayTemplate['blocks'][number];
  status: TemplateBlockStatus;
}

export interface TemplatePlan {
  outcomes: TemplateBlockOutcome[];
  toAdd: DayTemplate['blocks'][number][];
}

/**
 * Pure evaluation of applying a template to a column at a given floor:
 * classifies each template block as added, before the revision point/floor, or overlapping.
 * Shared by both the preview and applyTemplate so they stay identical.
 */
export function planTemplate(col: Column, tpl: DayTemplate, floor: number): TemplatePlan {
  const occupied: { start: number; end: number }[] = col.blocks.map((b) => ({ start: b.start, end: b.end }));
  const outcomes: TemplateBlockOutcome[] = [];
  const toAdd: DayTemplate['blocks'][number][] = [];
  for (const t of tpl.blocks) {
    if (t.start < floor) {
      outcomes.push({ block: t, status: 'before-floor' });
      continue;
    }
    if (occupied.some((b) => b.start < t.end && b.end > t.start)) {
      outcomes.push({ block: t, status: 'overlap' });
      continue;
    }
    occupied.push({ start: t.start, end: t.end });
    outcomes.push({ block: t, status: 'add' });
    toAdd.push(t);
  }
  return { outcomes, toAdd };
}

/**
 * The template's blocks added to a column: only those after the column's revision point, and none on top of a block
 * that is already there. Returns the new list of blocks and how many were added.
 */
export function applyTemplate(col: Column, tpl: DayTemplate, floor: number): { blocks: Block[]; added: number } {
  const { toAdd } = planTemplate(col, tpl, floor);
  const blocks = [
    ...col.blocks,
    ...toAdd.map((t) => ({
      id: uid(),
      start: t.start,
      end: t.end,
      label: t.label,
      note: t.note,
      kind: t.kind,
      ...(t.subject ? { subject: t.subject } : {}),
    })),
  ];
  return { blocks: blocks.sort((a, z) => a.start - z.start), added: toAdd.length };
}

export const templateFromBlocks = (name: string, days: number[], blocks: Block[]): DayTemplate => ({
  id: uid(), name, days, blocks: blocks.map(({ start, end, label, note, kind, subject }) => ({ start, end, label, note, kind, subject })),
});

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

/** Apply a template to the day (with a per-block preview before writing), or save the day as a new one. */
export function TemplatesDialog({
  open, templates, column, floor, canSave, weekday, isOff, onApply, onSave, onClose,
}: {
  open: boolean;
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
  const names = weekdayNames();
  useEffect(() => { if (open) { setName(''); setDays([weekday]); setPreviewId(null); } }, [open, weekday]);

  const previewTpl = previewId ? templates.find((t) => t.id === previewId) ?? null : null;
  const plan = previewTpl ? planTemplate(column, previewTpl, floor) : null;
  const hasRevision = column.from != null;
  const outcomeText = (status: TemplateBlockStatus) => {
    if (status === 'add') return T.tplOutcomeAdd;
    if (status === 'before-floor') return hasRevision ? T.tplOutcomeBeforeRevision : T.tplOutcomeBeforeStart;
    return T.tplOutcomeOverlap;
  };

  if (previewTpl && plan) {
    return (
      <OverlayDialog open={open} className="sheet" labelledBy="tp-title" title={T.tplApplyNamed(previewTpl.name)} onClose={onClose} footer={<>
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
    <OverlayDialog open={open} className="sheet" labelledBy="tp-title" title={T.tplTitle} onClose={onClose}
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
        <div className="tpl-save">
          <b>{T.tplSaveTitle}</b>
          {canSave ? (
            <>
              <div className="field">
                <label htmlFor="tp-name">{T.tplName}</label>
                <input id="tp-name" className="input" value={name} placeholder={T.tplNamePh} onChange={(e) => setName(e.target.value)} />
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

export function Templates() {
  const T = useT();
  return <div className="tpl-page">
    <div className="title-row"><div><h1 id="s-tpl">{T.tplTitle}</h1><p className="sub">{T.tplSettingsAbout}</p></div></div>
    <TemplatesEditor />
  </div>;
}
