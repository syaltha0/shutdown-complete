import { useEffect, useId, useRef, useState, type InputHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react';
import { useT } from '../lib/i18n';
import { IconCaret, IconExternal, IconRight } from './Icons';
import { Pop } from './Pop';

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
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    row.current?.querySelectorAll<HTMLElement>(':scope > .set-control input, :scope > .set-control select, :scope > .set-control textarea, :scope > .set-control [role="group"]').forEach(control => {
      if (!control.hasAttribute('aria-label') && !control.hasAttribute('aria-labelledby')) control.setAttribute('aria-labelledby', id);
      if (!control.hasAttribute('aria-describedby')) control.setAttribute('aria-describedby', id + '-about');
    });
  });
  return (
    <section ref={row} className={['set-row', inline && 'inline', className].filter(Boolean).join(' ')} aria-labelledby={id}>
      <div className="about"><h3 id={id} tabIndex={-1}>{title}</h3><p id={id + '-about'}>{about}</p></div>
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
export function SettingDisclosure({ id, title, about, summary, action, actions, list, children, className, disabled, open: controlled, onOpenChange }: Omit<RowProps, 'body' | 'inline'> & {
  action?: string; actions?: ReactNode; list?: ReactNode; disabled?: boolean; open?: boolean; onOpenChange?: (open: boolean) => void;
}) {
  const W = useT().settingsUi;
  const [own, setOwn] = useState(false);
  const open = !disabled && (controlled ?? own);
  const set = (v: boolean) => { setOwn(v); onOpenChange?.(v); };
  const body = <>{list}{open && <div className="set-editor" id={id + '-editor'}>{children}</div>}</>;
  return (
    <SettingRow id={id} title={title} about={about} summary={summary} className={className} body={open || list ? body : null}>
      {actions}
      <button type="button" className="btn set-toggle" aria-label={W.contextAction(open ? W.close : action ?? W.edit, typeof title === 'string' ? title : '')} aria-expanded={open} aria-controls={open ? id + '-editor' : undefined} aria-describedby={disabled ? id + '-about' : undefined} disabled={disabled} onClick={() => set(!open)}>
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
    <SettingRow id={id} title={<label htmlFor={id + '-switch'}>{title}</label>} about={about} inline className={className}>
      <Switch id={id + '-switch'} aria-labelledby={id} aria-describedby={id + '-about'} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </SettingRow>
  );
}

/**
 * A setting whose only content is one action: the whole row is the button (or the link), with a chevron at its right
 * edge, or an outward arrow for a link that opens another site. Its name is the row's title, its description the text
 * under it.
 */
export function ActionRow({ id, title, about, onClick, href, external, disabled, summary, body, className }: {
  id: string; title: ReactNode; about: ReactNode; onClick?: () => void; href?: string; external?: boolean; disabled?: boolean;
  summary?: ReactNode; body?: ReactNode; className?: string;
}) {
  const about_ = id + '-about';
  const target = href != null
    ? <a className="set-action" href={href} aria-describedby={about_} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{title}</a>
    : <button type="button" className="set-action" aria-describedby={about_} disabled={disabled} onClick={onClick}>{title}</button>;
  return (
    <section className={['set-row', 'inline', 'set-action-row', className].filter(Boolean).join(' ')} aria-labelledby={id}>
      <div className="about"><h3 id={id} tabIndex={-1}>{target}</h3><p id={about_}>{about}</p></div>
      <div className="set-control">
        {summary != null && <span className="set-summary">{summary}</span>}
        <span className="set-action-mark" aria-hidden="true">{external ? <IconExternal /> : <IconRight />}</span>
      </div>
      {body != null && body !== false && <div className="set-body">{body}</div>}
    </section>
  );
}

export type MenuItem = {
  key: string; label: ReactNode; hint?: ReactNode; onSelect?: () => void; disabled?: boolean; danger?: boolean; icon?: ReactNode; separator?: boolean;
  /** a link instead of a button, e.g. a file to download */
  href?: string; download?: boolean;
};

/**
 * One button that opens a short menu of peer actions (download formats, ways to import). Each choice has a label and
 * a one-line hint. The menu is the app's pop-over; arrow keys move between choices, Esc closes it and returns to the
 * button. `icon` makes the button a square icon button (e.g. ⋯ on a list item) named by `label`.
 */
export function MenuButton({ label, title, items, disabled, icon, className }: {
  label: string; title: string; items: MenuItem[]; disabled?: boolean; icon?: ReactNode; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const uid = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const choices = () => [...(wrap.current?.querySelectorAll<HTMLElement>('.set-menu-item:not(:disabled)') ?? [])];
  useEffect(() => { if (open) choices()[0]?.focus(); }, [open]);
  const close = () => setOpen(false);
  const back = () => { setOpen(false); button.current?.focus(); };
  const keys = (e: KeyboardEvent) => {
    if (!open) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); back(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const list = choices(), at = list.indexOf(document.activeElement as HTMLElement);
    list[(at + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus();
  };
  return (
    <div ref={wrap} className={['kb-pop-wrap', 'set-menu', className].filter(Boolean).join(' ')} onKeyDownCapture={keys}>
      <button ref={button} type="button" className={icon ? 'btn ghost icon' : 'btn'} aria-haspopup="dialog" aria-expanded={open} disabled={disabled}
        aria-label={icon ? label : undefined} title={icon ? label : undefined} onClick={() => setOpen(!open)}>
        {icon ?? <>{label}<IconCaret /></>}
      </button>
      <Pop open={open} onClose={close} title={title} align="right" className="set-menu-pop" floating compact>
        <div className="set-menu-list">
          {items.map((it) => {
            // named by the label alone; the hint is its description
            const id = `${uid}-${it.key}`;
            const inner = <>{it.icon && <span className="set-menu-icon" aria-hidden="true">{it.icon}</span>}<b id={id}>{it.label}</b>{it.hint && <small id={id + '-hint'}>{it.hint}</small>}</>;
            const a11y = { 'aria-labelledby': id, 'aria-describedby': it.hint ? id + '-hint' : undefined };
            const cls = ['set-menu-item', it.danger && 'danger', it.separator && 'has-separator', it.icon && 'has-icon'].filter(Boolean).join(' ');
            return it.href != null
              ? <a key={it.key} {...a11y} className={cls} href={it.href} download={it.download || undefined} onClick={() => { it.onSelect?.(); setTimeout(back); }}>{inner}</a>
              : <button key={it.key} {...a11y} type="button" className={cls} disabled={it.disabled} onClick={() => { back(); it.onSelect?.(); }}>{inner}</button>;
          })}
        </div>
      </Pop>
    </div>
  );
}
