import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useSettings } from '../App';
import { FirstUse } from '../components/FirstUse';
import { ValuesSample } from '../components/firstUseSamples';
import { IconCheck, IconGripDots, IconLeft, IconPencil, IconRight } from '../components/Icons';
import { confirmAction } from '../components/ConfirmDialog';
import { OverlayDialog } from '../components/OverlayDialog';
import { addWeeks, displayWeekDays, displayWeekOf, fmtDay, longDate, rangeLabel, today } from '../lib/dates';
import { useT } from '../lib/i18n';
import { rove } from '../lib/roving';
import { emptyDay, uid, type DayDoc, type ValueDef } from '../lib/model';
import { onLinkClick } from '../lib/router';
import { offerUndo } from '../lib/undo';
import { updateKey, useRange } from '../lib/useDoc';
import { useSortRows } from '../lib/useSortRows';
import { activeValues, changeValues, noteOf, orderValues, setWeekValue, toggleValue, valueKept, valueOfWeek } from '../lib/values';
import '../styles/values.css';

const MAX_VALUES = 30, WEEKS = 12;
const NARROW = '(max-width: 760px)';

/** On a narrow screen the page marks one day at a time. */
function useNarrow() {
  const [narrow, set] = useState(() => matchMedia(NARROW).matches);
  useEffect(() => {
    const media = matchMedia(NARROW), read = () => set(media.matches);
    media.addEventListener('change', read);
    return () => media.removeEventListener('change', read);
  }, []);
  return narrow;
}

type GetDay = (date: string) => DayDoc | null | undefined;

/** Daily values: looking back in the evening, a mark for every value the day was true to. A day without a mark is only unmarked, never counted against anyone. */
export function Values({ week }: { week: string }) {
  const T = useT(), V = T.values, { settings, update } = useSettings();
  const all = settings.values ?? [], values = activeValues(settings), archived = all.filter((v) => v.archived), t = today(), days = displayWeekDays(week), narrow = useNarrow();
  const weeks = Array.from({ length: WEEKS }, (_, i) => displayWeekDays(addWeeks(week, i - WEEKS + 1)));
  const { docs, error, retry } = useRange<DayDoc>(`day:${weeks[0][0]}`, `day:${days[6]}`);
  const [name, setName] = useState(''), [openId, setOpenId] = useState<string | null>(null);
  const get: GetDay = (d) => docs?.get(`day:${d}`);
  const change = (f: (list: ValueDef[]) => ValueDef[]) => update((s) => changeValues(s, f));
  const patch = (id: string, p: Partial<ValueDef>) => change((list) => list.map((v) => v.id === id ? { ...v, ...p } : v));
  const add = (names: readonly string[]) => change((list) => [...list, ...names.slice(0, MAX_VALUES - list.filter((v) => !v.archived).length).map((n) => ({ id: uid(), name: n }))]);
  // undo also gives the week its value back
  const leave = (said: string, go: (list: ValueDef[]) => ValueDef[], back: (list: ValueDef[]) => ValueDef[]) => {
    const was = settings.valueWeeks;
    setOpenId(null); change(go);
    offerUndo(said, () => update((s) => ({ ...s, values: back(s.values ?? []), valueWeeks: was })), 6000);
  };
  const remove = (value: ValueDef) => {
    const at = all.indexOf(value);
    leave(V.removed(value.name), (list) => list.filter((v) => v.id !== value.id),
      (list) => list.some((v) => v.id === value.id) ? list : [...list.slice(0, at), value, ...list.slice(at)]);
  };
  const archive = (value: ValueDef) => leave(V.archivedNow(value.name), (list) => list.map((v) => v.id === value.id ? { ...v, archived: true } : v),
    (list) => list.map((v) => v.id === value.id ? { ...v, archived: undefined } : v));
  // the days of each week there have been: today counts once something is marked on it
  const lived = weeks.map((w) => w.filter((d) => d < t || (d === t && values.some((v) => valueKept(get(d), v.id)))).length);
  // Tab reaches the marks once, at today (or the week's last open day); arrows go on from there
  const stop = Math.max(0, days.findLastIndex((d) => d <= t));
  const [chosen, setPicked] = useState(stop), picked = Math.min(chosen, stop);
  const focus = valueOfWeek(settings, week), next = valueOfWeek(settings, addWeeks(week, 1)), current = displayWeekOf(t);
  const [picking, setPicking] = useState(false), rows = useRef<HTMLUListElement>(null);
  const setFocus = (id: string) => {
    const value = values.find((v) => v.id === id), was = settings.valueWeeks;
    if (!value || id === focus?.id) return;
    update((s) => setWeekValue(s, week, id));
    offerUndo(V.focusNow(value.name), () => update((s) => ({ ...s, valueWeeks: was })), 6000);
  };
  const sort = useSortRows(rows, values.map((v) => v.id), async (id, ids) => {
    const put = (s: typeof settings) => changeValues(s, (list) => orderValues(list, ids)), after = put(settings);
    const mine = valueOfWeek(after, current), then = valueOfWeek(after, addWeeks(current, 1)), at = ids.indexOf(id);
    if (!await confirmAction(V.ask(values.find((v) => v.id === id)?.name ?? '', at + 1), mine && then ? V.askText(mine.name, then.name) : '', V.move, T.cancel)) return false;
    update(put);
    return true;
  });
  const link = (id: string) => ({ href: `/values/${id}`, onClick: onLinkClick });
  const arrows = (e: React.KeyboardEvent<HTMLButtonElement>, row: number, col: number) => {
    const [dr, dc] = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[e.key] ?? [0, 0];
    if (!dr && !dc) return;
    e.preventDefault();
    const list = e.currentTarget.closest('.vl-list');
    // one day at a time: the arrows across go to the day beside it
    if (narrow && dc) { if (col + dc < 0 || col + dc > stop) return; flushSync(() => setPicked(col + dc)); }
    list?.querySelector<HTMLButtonElement>(`[data-cell="${row + dr}:${col + dc}"]:not(:disabled)`)?.focus();
  };
  const dayName = (d: string) => <><small>{fmtDay(d, { weekday: 'short' })}</small>{' '}<b className="num">{Number(d.slice(8))}</b></>;
  const opened = all.find((v) => v.id === openId);

  const addForm = values.length < MAX_VALUES && <form className="vl-add" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; add([name.trim()]); setName(''); }}>
      <input className="input" maxLength={80} aria-label={V.name} placeholder={V.placeholder} value={name} onChange={(e) => setName(e.target.value)} />
      <button className="btn" type="submit" disabled={!name.trim()}>{V.add}</button>
    </form>;
  return <div className="values-screen">
    <div className="title-row"><div><h1>{V.title}</h1><p className="sub">{V.about}</p></div>
      <div className="stepper">
        <a className="btn icon" {...link(addWeeks(week, -1))} aria-label={T.prevWeek}><IconLeft /></a>
        <a className="btn" {...link(current)}>{rangeLabel(days[0], days[6])}</a>
        <a className="btn icon" {...link(addWeeks(week, 1))} aria-label={T.nextWeek}><IconRight /></a>
      </div>
    </div>
    {error && <div className="notice error"><span role="alert">{T.couldntLoadDays}</span> <button className="btn" onClick={retry}>{T.retry}</button></div>}
    {focus && <section className="vl-focus" aria-label={V.weekFocus}>
      <span>{V.weekFocus}</span>
      <strong>{focus.name}</strong>
      {noteOf(focus, V) && <p>{noteOf(focus, V)}</p>}
      {next && <small>{V.nextWeek(next.name)}</small>}
      {week >= current && <button type="button" className="btn" aria-haspopup="dialog" onClick={() => setPicking(true)}>{V.changeFocus}</button>}
    </section>}
    {values.length > 0 ? <div className="vl-list" aria-busy={!docs && !error}>
      {narrow
        ? <div className="vl-days" role="group" aria-label={V.pickDay}>{days.map((d, col) => <button key={d} type="button" className="vl-day" aria-pressed={col === picked} disabled={d > t} data-today={d === t || undefined}
          data-marked={values.some((v) => valueKept(get(d), v.id)) || undefined} onClick={() => setPicked(col)}>{dayName(d)}</button>)}</div>
        : <div className="vl-row vl-head" aria-hidden="true"><span /><span className="vl-name" />{days.map((d) => <span key={d} className="vl-day" data-today={d === t || undefined}>{dayName(d)}</span>)}<span className="vl-weeks">{V.weeks(WEEKS)}</span></div>}
      <ul ref={rows} onFocus={rove} data-sorting={sort.moving ? '' : undefined}>{values.map((v, row) => {
        const counts = weeks.map((w) => w.filter((d) => valueKept(get(d), v.id)).length), kept = counts[WEEKS - 1], note = noteOf(v, V);
        return <li className="vl-row" key={v.id} data-focus={v.id === focus?.id || undefined} data-moving={sort.moving?.id === v.id ? (sort.moving.held ? 'held' : 'put') : undefined} style={sort.offset(v.id)}>
          {values.length > 1 ? <button type="button" className="vl-grip" aria-label={V.drag(v.name)} title={V.move} {...sort.handle(v.id)}><IconGripDots /></button> : <span />}
          <button type="button" className="vl-name" aria-haspopup="dialog" onClick={() => setOpenId(v.id)}><b>{v.name}<IconPencil /></b>{note && <span>{note}</span>}</button>
          {days.map((d, col) => {
            if (narrow && col !== picked) return null;
            const on = valueKept(get(d), v.id);
            return <button key={d} type="button" className="vl-cell" data-cell={`${row}:${col}`} data-roving tabIndex={row === 0 && col === (narrow ? picked : stop) ? 0 : -1} aria-pressed={on} disabled={!docs || d > t} aria-label={`${v.name}, ${longDate(d)}`}
              onKeyDown={(e) => arrows(e, row, col)} onClick={() => updateKey<DayDoc>(`day:${d}`, emptyDay, (x) => toggleValue(x, v.id))}><i /></button>;
          })}
          {!narrow && <span className="vl-trend" aria-hidden="true">{counts.map((n, i) => <i key={i} data-empty={!n || undefined} style={{ height: n ? `${n / lived[i] * 100}%` : undefined }} />)}</span>}
          {docs && <span className="sr-only">{V.keptDays(kept)}</span>}
        </li>;
      })}</ul>
      <span className="sr-only" role="status">{sort.moving && V.place(values.find((v) => v.id === sort.moving!.id)?.name ?? '', sort.moving.to + 1, values.length)}</span>
    </div> : <FirstUse className="vl-empty" title={T.firstUse.values.title} text={V.empty}
      starters={[
        { label: V.useStarters, detail: V.starters.join(' · '), onPick: () => add(V.starters) },
        { label: V.useFranklin, detail: V.franklin.join(' · '), onPick: () => add(V.franklin) },
      ]}
      sample={<ValuesSample />}>{addForm}</FirstUse>}
    {values.length > 0 && <div className="vl-foot">
      {addForm}
      <p className="muted">{V.editHint}</p>
    </div>}
    {archived.length > 0 && <details className="vl-archive"><summary>{V.archived(archived.length)}</summary>
      <ul>{archived.map((v) => <li key={v.id}>
        <button type="button" className="vl-name" aria-haspopup="dialog" onClick={() => setOpenId(v.id)}><b>{v.name}</b></button>
        <button type="button" className="btn" aria-label={`${V.restore}: ${v.name}`} disabled={values.length >= MAX_VALUES} onClick={() => patch(v.id, { archived: undefined })}>{V.restore}</button>
      </li>)}</ul>
    </details>}
    {opened && <ValueDialog key={openId} value={opened} weeks={weeks} get={get} onClose={() => setOpenId(null)}
      focus={opened.archived || week !== current || !focus ? undefined : opened.id === focus.id}
      onRemove={() => remove(opened)} onArchive={() => archive(opened)}
      onSave={(p, makeFocus) => { patch(opened.id, p); if (makeFocus) setFocus(opened.id); setOpenId(null); }} />}
    {picking && <OverlayDialog className="vl-pick" focusTitle title={V.pickFocus} onClose={() => setPicking(false)}>
      <p className="muted">{V.pickFocusText}</p>
      <ul>{values.map((v) => <li key={v.id}><button type="button" aria-current={v.id === focus?.id || undefined} onClick={() => { setFocus(v.id); setPicking(false); }}>
        <span><b>{v.name}</b>{noteOf(v, V) && <small>{noteOf(v, V)}</small>}</span>{v.id === focus?.id && <IconCheck />}
      </button></li>)}</ul>
    </OverlayDialog>}
  </div>;
}

/** One value: how the last weeks went, its name, what it means, and whether it is this week's. `focus` is missing where
 *  that cannot be chosen. */
function ValueDialog({ value, weeks, get, focus, onClose, onRemove, onArchive, onSave }: {
  value: ValueDef; weeks: string[][]; get: GetDay; focus?: boolean; onClose: () => void;
  onRemove: () => void; onArchive: () => void; onSave: (patch: Partial<ValueDef>, makeFocus: boolean) => void;
}) {
  const T = useT(), V = T.values, t = today(), given = noteOf(value, V);
  const [name, setName] = useState(value.name), [note, setNote] = useState(given), [makeFocus, setMakeFocus] = useState(false), first = useRef<HTMLInputElement>(null);
  const marked = weeks.flat().filter((d) => valueKept(get(d), value.id)), last = marked.at(-1);
  return <OverlayDialog className="vl-dialog" focusTitle title={value.name} onClose={onClose}
    form={{ onSubmit: (e) => {
      e.preventDefault();
      if (!name.trim()) { first.current?.focus(); return; }
      // words left as they came stay Franklin's, and follow the language
      onSave({ name: name.trim(), ...(note.trim() === given ? {} : { note: note.trim() }) }, makeFocus);
    } }}
    footer={<><div className="vl-leave">
      {!value.archived && <button type="button" className="btn ghost" onClick={onArchive}>{V.archive}</button>}
      <button type="button" className="btn ghost vl-remove" onClick={onRemove}>{V.remove}</button></div>
      <button type="button" className="btn" onClick={onClose}>{T.cancel}</button>
      <button type="submit" className="btn primary" disabled={!name.trim()}>{V.save}</button></>}>
    {/* the days only once there is one to see: an empty grid says nothing the line does not */}
    {last ? <div className="vl-history">
      <p><b className="num">{V.keptDays(marked.length)}</b><span>{V.lastWeeks(weeks.length)}</span><span>{V.lastMarked(fmtDay(last, { day: 'numeric', month: 'long' }))}</span></p>
      <div className="vl-history-map" aria-hidden="true">
        <div className="vl-history-days">{weeks[0].map((d, i) => <span key={d}>{i % 2 === 0 && fmtDay(d, { weekday: 'short' })}</span>)}</div>
        {weeks.map((w) => <div key={w[0]}>{w.map((d) => <i key={d} data-on={valueKept(get(d), value.id) || undefined} data-later={d > t || undefined} title={longDate(d)} />)}</div>)}
        <small>{fmtDay(weeks[0][0], { day: 'numeric', month: 'short' })}</small><small>{fmtDay(weeks.at(-1)![6], { day: 'numeric', month: 'short' })}</small>
      </div>
    </div> : <p className="vl-none muted">{V.noMarks(weeks.length)}</p>}
    <label className="vl-field"><span>{V.name}</span><input ref={first} className="input" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></label>
    <label className="vl-field"><span>{V.note}</span><textarea className="input" rows={2} maxLength={300} placeholder={V.notePlaceholder} value={note} onChange={(e) => setNote(e.target.value)} /></label>
    {focus === false && <label className="vl-make"><input type="checkbox" className="check" checked={makeFocus} onChange={(e) => setMakeFocus(e.target.checked)} /><span>{V.makeFocus}</span></label>}
    {focus && <p className="vl-make"><IconCheck />{V.isFocus}</p>}
  </OverlayDialog>;
}
