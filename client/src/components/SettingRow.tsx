import { useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { useT } from '../lib/i18n';

type RowProps = {
  id: string; title: ReactNode; about: ReactNode; children?: ReactNode; className?: string;
  /** A short current value shown before the control, e.g. "2 exceptions". */
  summary?: ReactNode;
  /** Content under the row, across its full width (lists, editors). */
  body?: ReactNode;
  /** Keep the control beside the text on a phone too (switches, one short button). */
  inline?: boolean;
};

/**
 * One setting in a settings list: the label and a one-sentence description on the left, the control at the row's
 * right edge, and optionally a body below that spans the row.
 */
export function SettingRow({ id, title, about, children, className, summary, body, inline }: RowProps) {
  return (
    <section className={['set-row', inline && 'inline', className].filter(Boolean).join(' ')} aria-labelledby={id}>
      <div className="about"><h3 id={id} tabIndex={-1}>{title}</h3><p>{about}</p></div>
      {(summary != null || children != null) && (
        <div className="set-control">
          {summary != null && <span className="set-summary">{summary}</span>}
          {children}
        </div>
      )}
      {body != null && body !== false && <div className="set-body">{body}</div>}
    </section>
  );
}

/**
 * A setting that is edited in place: the row shows its current value and an action; the editor opens below it, inside
 * the same list item. `list` stays visible while the editor is closed (e.g. existing exceptions).
 */
export function SettingDisclosure({ id, title, about, summary, action, actions, list, children, className, open: controlled, onOpenChange }: Omit<RowProps, 'body' | 'inline'> & {
  action?: string; actions?: ReactNode; list?: ReactNode; open?: boolean; onOpenChange?: (open: boolean) => void;
}) {
  const W = useT().settingsUi;
  const [own, setOwn] = useState(false);
  const open = controlled ?? own;
  const set = (v: boolean) => { setOwn(v); onOpenChange?.(v); };
  const body = <>{list}{open && <div className="set-editor" id={id + '-editor'}>{children}</div>}</>;
  return (
    <SettingRow id={id} title={title} about={about} summary={summary} className={className} body={open || list ? body : null}>
      {actions}
      <button type="button" className="btn set-toggle" aria-expanded={open} aria-controls={open ? id + '-editor' : undefined} onClick={() => set(!open)}>
        {open ? W.close : action ?? W.edit}
      </button>
    </SettingRow>
  );
}

/** An on/off setting: an achromatic switch. Keeps the native checkbox, so forms and tests treat it as one. */
export function Switch({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input type="checkbox" role="switch" className={['switch', className].filter(Boolean).join(' ')} {...rest} />;
}

/** A row whose whole control is one switch. */
export function SwitchRow({ id, title, about, checked, onChange, disabled, className }: {
  id: string; title: ReactNode; about: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; className?: string;
}) {
  return (
    <SettingRow id={id} title={title} about={about} inline className={className}>
      <Switch aria-labelledby={id} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </SettingRow>
  );
}
