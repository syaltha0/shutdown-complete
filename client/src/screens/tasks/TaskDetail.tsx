// One task in full: dates, repeat, reminder, priority, tags, notes, links, subtasks and actions.
import { foldSearch } from '../../../../server/src/search-text.mjs';
import { focusOverlay, OverlayDialog } from '../../components/OverlayDialog';
import { ProseArea } from '../../components/ProseArea';
import { PlannedBlocks } from '../../components/TaskBlockLink';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { TimeSelect } from '../../components/TimeSelect';
import { Checklist } from '../../components/Checklist';
import { IconBell, IconBlocked, IconBranch, IconEnds, IconExternal, IconEye, IconFocus, IconHourglass, IconLink, IconMapPin, IconPin, IconProgress, IconRepeat, IconSomeday, IconStar, IconStarts, IconStopwatch, IconTag, IconX } from '../../components/Icons';
import { Switch } from '../../components/SettingRow';
import { Segmented } from '../../components/Segmented';
import { EstimateOptions } from '../../components/TaskMeta';
import { addDays, duration, longDate, shortDate, today } from '../../lib/dates';
import { useT } from '../../lib/i18n';
import {  emptyInbox, type DayDoc, type InboxDoc, type Item, type Recur, type TaskList } from '../../lib/model';
import { navigate } from '../../lib/router';
import { useSettings } from '../../App';
import { settingsFocus, startFocus } from '../../lib/focus';
import {
  DEFAULT_LIST, PRESETS, cyclicPrerequisites, isOpen, listOf, listsOf, onRuleDay, presetOf, recurWords, tickOf,
} from '../../lib/tasks';
import { DayChips } from '../../components/TemplatesDialog';
import {  useDoc, useRange } from '../../lib/useDoc';
import { calibrateEstimates, calibrationStart, estimateCalibration } from '../../lib/calibration';

import {  REMINDS, safeUrl, planOn } from './shared';

/** What a row of the panel is about: its icon and its name. */
const Name = ({ icon, children, id }: { icon: ReactNode; children: ReactNode; id?: string }) => <span className="tk-prop-name" id={id}>{icon}{children}</span>;
/** A row that is only on or off. */
const Toggle = ({ icon, name, on, set }: { icon: ReactNode; name: string; on: boolean; set: (on: boolean) => void }) => (
  <label className="tk-prop toggle"><Name icon={icon}>{name}</Name><Switch checked={on} onChange={(e) => set(e.target.checked)} /></label>
);

export function Detail({ t, lists, tags, allItems, set, tick, remove, close }: {
  t: Item; lists: TaskList[]; tags: string[]; allItems?: Item[]; set: (p: Partial<Item>) => void; tick: () => void; remove: () => void; close: () => void;
}) {
  const T = useT();
  const { settings } = useSettings();
  const estimateId = useId();
  const date = today();
  const { value: inbox } = useDoc<InboxDoc>('inbox', emptyInbox);
  const { docs } = useRange<DayDoc>(`day:${calibrationStart(date)}`, `day:${date}`);
  const calibration = useMemo(() => inbox && docs && calibrateEstimates(inbox.items, docs, date), [inbox, docs, date]);
  const sample = calibration && estimateCalibration(calibration, t.tags?.[0], lists.length ? listOf(t) : t.list);
  let estimateHint: string | undefined;
  if (inbox && sample) {
    const ratio = new Intl.NumberFormat(T.locale, { maximumFractionDigits: 1 }).format(sample.ratio);
    const count = new Intl.NumberFormat(T.locale).format(sample.count);
    if (sample.source === 'tag') estimateHint = T.tkEstimateTag(sample.key, ratio, count);
    else {
      const list = (lists.length ? lists : listsOf(inbox, T)).find((l) => l.id === sample.key);
      if (list) estimateHint = T.tkEstimateList(list.name, ratio, count);
    }
  }
  const [tag, setTag] = useState('');
  const [depQ, setDepQ] = useState('');
  const [depOpen, setDepOpen] = useState(false);
  const depPool = allItems ?? inbox?.items ?? [];
  const selectedDeps = useMemo(() => {
    if (!t.after?.length) return [];
    const byId = new Map<string, Item>();
    for (const item of depPool) if (!byId.has(item.id)) byId.set(item.id, item);
    return t.after.map(id => byId.get(id)).filter((x): x is Item => !!x);
  }, [t.after, depPool]);
  const depQuery = foldSearch(depQ.trim());
  const showDeps = depOpen || depQuery.length > 0;
  const excluded = useMemo(() => {
    if (!showDeps) return null;
    const ids = cyclicPrerequisites(t.id, depPool);
    for (const id of t.after ?? []) ids.add(id);
    return ids;
  }, [showDeps, t.id, t.after, depPool]);
  const depCandidates = useMemo(() => {
    const matches: Item[] = [];
    if (!excluded) return matches;
    for (const candidate of depPool) {
      if (!isOpen(candidate) || excluded.has(candidate.id)) continue;
      if (depQuery && !foldSearch(candidate.text).includes(depQuery)) continue;
      matches.push(candidate);
      if (matches.length === 8) break;
    }
    return matches;
  }, [depPool, excluded, depQuery]);
  const addDep = (id: string) => {
    if (!excluded || excluded.has(id)) return;
    set({ after: [...(t.after ?? []), id] });
    setDepQ('');
    setDepOpen(false);
  };
  const removeDep = (id: string) => {
    const next = (t.after ?? []).filter((x) => x !== id);
    set({ after: next.length ? next : undefined });
  };
  const preset = presetOf(t.repeat);
  const [custom, setCustom] = useState(preset === 'custom');
  const ref = useRef<HTMLElement>(null);
  const [modal, setModal] = useState(() => matchMedia('(max-width: 1180px)').matches);
  useEffect(() => {
    const media = matchMedia('(max-width: 1180px)');
    const change = () => setModal(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  useLayoutEffect(() => {
    const detail = ref.current;
    if (!detail || modal) return;
    const trigger = document.activeElement;
    // from the lists beside it: the panel itself is still sliding in when it is first measured
    const measure = () => detail.style.setProperty('--task-detail-height',
      `${Math.max(0, innerHeight - Math.max(20, detail.parentElement!.getBoundingClientRect().top) - 32)}px`);
    measure();
    focusOverlay(detail);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [modal]);
  // a rule needs a date to count from (today, when the task has none), on one of its weekdays when it names them
  const setRepeat = (r: Recur | undefined) => {
    const from = t.due ?? (t.start ? undefined : today());
    set({ repeat: r, ...(r && from ? { due: onRuleDay(r, from) } : {}) });
  };
  const addTag = () => {
    const g = tag.trim().replace(/,$/, '');
    if (g && !t.tags?.includes(g)) set({ tags: [...(t.tags ?? []), g] });
    setTag('');
  };
  const r = t.repeat;
  const head = (
      <div className="tk-d-head">
        <input type="checkbox" {...tickOf(T, t)} checked={!!t.done} disabled={t.cancelled} aria-label={T.doneLabel(t.text)} onChange={tick} />
        <textarea className="tk-d-title" rows={1} value={t.text} aria-label={T.tkTaskLabel} maxLength={300}
          onChange={(e) => set({ text: e.target.value.replace(/\n/g, ' ') })} />
      </div>
  );
  const body = <>
      {modal && head}
      <PlannedBlocks task={t} />
      <div className="tk-fields">
        <div className="tk-props">
        <label className="tk-prop"><Name icon={<i className={`tk-dot c-${lists.find((l) => l.id === listOf(t))?.color ?? 'none'}`} />}>{T.tkList}</Name>
          <select className="input" value={listOf(t)} onChange={(e) => set({ list: e.target.value === DEFAULT_LIST ? undefined : e.target.value })}>
            {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        <label className="tk-prop"><Name icon={<IconStarts />}>{T.tkStart}</Name>
          <input type="date" className={`input num${t.start ? '' : ' unset'}`} value={t.start ?? ''} max={t.due} onChange={(e) => set({ start: e.target.value || undefined })} />
        </label>
        {/* the day it is due and, once it has one, the hour */}
        <div className="tk-prop">
          <label htmlFor={`${estimateId}-due`}><Name icon={<IconEnds />}>{T.tkDue}</Name></label>
          <span className="tk-prop-two">
            <input id={`${estimateId}-due`} type="date" className={`input num${t.due ? '' : ' unset'}`} value={t.due ?? ''} min={t.start} onChange={(e) => set({ due: e.target.value || undefined, ...(t.repeat?.monthDay ? { repeat: { ...t.repeat, monthDay: undefined } } : {}) })} />
            {t.due && <TimeSelect aria-label={T.tkDueTime} minuteStep={1} allowEmpty empty={T.tkDueTime} className={t.dueTime ? '' : 'unset'} value={t.dueTime ?? ''} onChange={(value) => {
              const remind = value ? t.remind ?? (t.dueTime ? undefined : settings.defaultTaskReminder ?? undefined) : undefined;
              set({ dueTime: value || undefined, remind });
            }} />}
          </span>
        </div>
        {t.due && t.dueTime && <label className="tk-prop"><Name icon={<IconBell />}>{T.tkRemind}</Name>
          <select className={`input${t.remind == null ? ' unset' : ''}`} aria-label={T.tkRemind} value={t.remind ?? ''} onChange={(e) => set({ remind: e.target.value === '' ? undefined : Number(e.target.value) })}>
            <option value="">{T.tkRemindNone}</option>
            {/* one from another app can be any time before */}
            {[...new Set([...REMINDS, ...(t.remind != null ? [t.remind] : [])])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{m === 0 ? T.tkRemindAt : T.tkRemindBefore(m % 1440 ? duration(m) : T.tkDaysN(m / 1440))}</option>)}
          </select>
        </label>}
        {/* coming back: the usual rules in one list, or any "every N days / weeks / months / years" */}
        <div className="tk-prop">
          <label htmlFor="tk-rep"><Name icon={<IconRepeat />}>{T.tkRepeat}</Name></label>
          <select id="tk-rep" className="input" value={custom ? 'custom' : preset} onChange={(e) => {
            const v = e.target.value;
            if (v === 'custom') { setCustom(true); if (!r) setRepeat({ every: 1, unit: 'week' }); return; }
            setCustom(false);
            setRepeat(v === 'none' ? undefined : { ...PRESETS.find((p) => p.id === v)!.rule, after: r?.after, count: r?.count, until: r?.until });
          }}>
            <option value="none">{T.tkRepeats.none}</option>
            {PRESETS.map((p) => <option key={p.id} value={p.id}>{T.tkRepeats[p.id as keyof typeof T.tkRepeats]}</option>)}
            <option value="custom">{T.tkRepeats.custom}</option>
          </select>
        </div>
        {r && <div className="tk-repeat">
          {(custom || r.unit === 'week') && (
            <div className="tk-rule">
              {custom && (
                <span className="tk-every">
                  {T.tkEveryLead && <span>{T.tkEveryLead}</span>}
                  <input type="number" className="input num" min={1} max={365} value={r.every} aria-label={T.tkEveryWord}
                    onChange={(e) => setRepeat({ ...r, every: Math.max(1, Math.min(365, Number(e.target.value) || 1)) })} />
                  <select className="input" value={r.unit} aria-label={T.tkUnitLabel} onChange={(e) => setRepeat({ ...r, unit: e.target.value as Recur['unit'], days: e.target.value === 'week' ? r.days : undefined })}>
                    {(['day', 'week', 'month', 'year'] as const).map((u) => <option key={u} value={u}>{T.tkEveryUnits[u](r.every)}</option>)}
                  </select>
                </span>
              )}
              {r.unit === 'week' && (
                <DayChips days={r.days ?? []} label={T.tkOnDays} onChange={(days) => setRepeat({ ...r, days: days.length ? days : undefined })} />
              )}
            </div>
          )}
            <>
              {/* when it ends: never, after a number of times, or after a day */}
              <div className="tk-ends">
                <label htmlFor="tk-end">{T.tkEnds}</label>
                <select id="tk-end" className="input" value={r.count ? 'count' : r.until ? 'until' : 'never'} onChange={(e) => {
                  const v = e.target.value;
                  setRepeat({ ...r, count: v === 'count' ? Math.max(2, (t.doneCount ?? 0) + 5) : undefined, until: v === 'until' ? addDays(t.due ?? today(), 90) : undefined });
                }}>
                  <option value="never">{T.tkEndNever}</option>
                  <option value="count">{T.tkEndCount}</option>
                  <option value="until">{T.tkEndUntil}</option>
                </select>
                {r.count != null && (
                  <input type="number" className="input num" min={1} max={999} value={r.count} aria-label={T.tkEndCount}
                    onChange={(e) => setRepeat({ ...r, count: Math.max(1, Math.min(999, Number(e.target.value) || 1)) })} />
                )}
                {r.until != null && (
                  <input type="date" className="input num" min={t.due ?? today()} value={r.until} aria-label={T.tkEndUntil}
                    onChange={(e) => setRepeat({ ...r, until: e.target.value || undefined })} />
                )}
              </div>
              <label className="tk-check-row"><input type="checkbox" className="check" checked={!!r.after} onChange={(e) => setRepeat({ ...r, after: e.target.checked || undefined })} />{T.tkAfter}</label>
              <p className="tk-note num">{recurWords(T, r)}{t.due ? ` · ${T.tkNextOn(longDate(t.due))}` : ''}{t.doneCount ? ` · ${T.tkDoneTimes(t.doneCount)}` : ''}</p>
            </>
        </div>}
        <div className={`tk-prop${t.priority ? ` p${t.priority}` : ''}`}>
          <Name icon={<IconStar />} id="tk-prio">{T.tkPriority}</Name>
          <Segmented className="sm tk-prios" role="group" aria-labelledby="tk-prio">
            {([undefined, 9, 5, 1] as const).map((p) => (
              <button key={p ?? 0} type="button" aria-pressed={t.priority === p} onClick={() => set({ priority: p })}>{T.tkPrios[p ?? 0]}</button>
            ))}
          </Segmented>
        </div>
        <div className="tk-prop top">
          <label htmlFor="tk-tag"><Name icon={<IconTag />}>{T.tkTags}</Name></label>
          <div className="tk-tags">
            {t.tags?.map((g) => (
              <span key={g} className="lbl lb-grey tk-tag">{g}
                <button type="button" aria-label={T.tkRemoveTag(g)} onClick={() => set({ tags: t.tags!.filter((x) => x !== g).length ? t.tags!.filter((x) => x !== g) : undefined })}><IconX /></button>
              </span>
            ))}
            <input id="tk-tag" className="input" list="tk-tag-list" placeholder={T.tkTagPh} value={tag} onChange={(e) => (e.target.value.endsWith(',') ? (setTag(e.target.value), setTimeout(addTag)) : setTag(e.target.value))}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }} onBlur={addTag} />
            <datalist id="tk-tag-list">{tags.filter((g) => !t.tags?.includes(g)).map((g) => <option key={g} value={g} />)}</datalist>
          </div>
        </div>
        </div>
        <label className="field"><span>{T.tkNotes}</span>
          <ProseArea className="input tk-notes" rows={3} placeholder={T.tkNotesPh} value={t.notes ?? ''} onChange={(e) => set({ notes: e.target.value || undefined })} />
        </label>

        <div className="field">
          <span>{T.tkSubtasks}</span>
          <Checklist label={T.tkSubtasks} items={t.steps ?? []} placeholder={T.tkSubPh} onChange={(steps) => set({ steps: steps.length ? steps : undefined })} />
        </div>

        <details className="tk-advanced"><summary>{T.uiux.advanced}</summary>
        <div className="tk-props">
        <label className="tk-prop"><Name icon={<IconProgress />}>{T.tkProgress}</Name>
          <span className="tk-prop-two"><input type="range" className="tk-range" min={0} max={100} step={5} value={t.percent ?? 0}
            style={{ '--v': `${t.percent ?? 0}%` } as React.CSSProperties} onChange={(e) => set({ percent: Number(e.target.value) || undefined })} />
          <span className="num tk-percent">{t.percent ?? 0}%</span></span>
        </label>
        <div>
          <label className="tk-prop" htmlFor={estimateId}><Name icon={<IconStopwatch />}>{T.tkEstimate}</Name>
            <select id={estimateId} aria-describedby={estimateHint ? `${estimateId}-hint` : undefined} className="input num" value={t.estimate ?? ''} onChange={(e) => set({ estimate: e.target.value ? Number(e.target.value) : undefined })}>
              <option value="">{T.estimateNone}</option>
              <EstimateOptions value={t.estimate} />
            </select>
          </label>
          {!!t.spent && <small className="tk-note num">{T.tkFocusedFor(duration(t.spent))}</small>}
          {estimateHint && <small id={`${estimateId}-hint`} className="tk-note num">{estimateHint}</small>}
        </div>
        <label className="tk-prop"><Name icon={<IconMapPin />}>{T.tkLocation}</Name>
          <input type="text" className="input" placeholder={T.tkLocationPh} value={t.location ?? ''} onChange={(e) => set({ location: e.target.value || undefined })} />
        </label>
        <div className="tk-prop">
          <label htmlFor="tk-url"><Name icon={<IconLink />}>{T.tkUrl}</Name></label>
          <div className="tk-url-row">
            <input id="tk-url" type="url" className="input" placeholder={T.tkUrlPh} value={t.url ?? ''} onChange={(e) => set({ url: e.target.value || undefined })} />
            {safeUrl(t.url) && (
              <a className="tk-url-open" href={safeUrl(t.url)} target="_blank" rel="noopener noreferrer" aria-label={T.tkUrlOpen} title={safeUrl(t.url)}>
                <IconExternal />
              </a>
            )}
          </div>
        </div>
        {lists.length > 0 && (
          <div className="tk-prop top">
            <label htmlFor="tk-deps-search"><Name icon={<IconBranch />}>{T.tkWaitsFor}</Name></label>
            <div className="tk-deps">
              {selectedDeps.length > 0 && (
                <div className="tk-deps-chips">
                  {selectedDeps.map((dep) => (
                    <span key={dep.id} className="lbl lb-grey tk-dep-chip">
                      <span>{dep.text}</span>
                      <button type="button" aria-label={T.tkWaitsForRemove(dep.text)} onClick={() => removeDep(dep.id)}>×</button>
                    </span>
                  ))}
                </div>
              )}
              <input
                id="tk-deps-search"
                type="search"
                className="input"
                placeholder={T.tkWaitsForPh}
                value={depQ}
                onFocus={() => setDepOpen(true)}
                onBlur={() => setTimeout(() => setDepOpen(false), 150)}
                onChange={(e) => { setDepQ(e.target.value); setDepOpen(true); }}
              />
              {showDeps && (
                <div className="tk-deps-list" role="listbox" aria-label={T.tkWaitsFor}>
                  {depCandidates.length > 0 ? depCandidates.map((cand) => (
                    <button key={cand.id} type="button" role="option" className="tk-deps-opt" onMouseDown={(e) => e.preventDefault()} onClick={() => addDep(cand.id)}>
                      {cand.text}
                    </button>
                  )) : <span className="tk-deps-empty">{T.tkWaitsForEmpty}</span>}
                </div>
              )}
            </div>
          </div>
        )}
        <div className="tk-prop">
          <Name icon={<IconEye />} id="tk-privacy">{T.tkPrivacy}</Name>
          <Segmented className="sm" role="group" aria-labelledby="tk-privacy">
            {(['PUBLIC', 'PRIVATE', 'CONFIDENTIAL'] as const).map((c) => (
              <button key={c} type="button" aria-pressed={(t.privacy ?? 'PUBLIC') === c} onClick={() => set({ privacy: c === 'PUBLIC' ? undefined : c })}>{T.tkPrivacies[c]}</button>
            ))}
          </Segmented>
        </div>
        <Toggle icon={<IconPin />} name={T.tkPin} on={!!t.pinned} set={(on) => set({ pinned: on || undefined })} />
        {lists.length > 0 && <Toggle icon={<IconSomeday />} name={T.tkViews.someday} on={!!t.someday} set={(on) => set({ someday: on || undefined })} />}
        <Toggle icon={<IconHourglass />} name={T.tkWaiting} on={!!t.waiting} set={(on) => set({ waiting: on })} />
        {t.waiting && <>
          <label className="tk-prop sub"><span className="tk-prop-name">{T.tkWaitingNote}</span><input className="input" value={t.waitingNote ?? ''} onChange={e => set({ waitingNote: e.target.value })} /></label>
          <label className="tk-prop sub"><span className="tk-prop-name">{T.tkReview}</span><input className={`input num${t.review ? '' : ' unset'}`} type="date" value={t.review ?? ''} onChange={e => set({ review: e.target.value || undefined })} /></label>
        </>}
        {lists.length > 0 && <Toggle icon={<IconBlocked />} name={T.tkCancelled} on={!!t.cancelled} set={(on) => set({ cancelled: on || undefined, done: false, doneAt: undefined })} />}
        </div>
        </details>

        {isOpen(t) && (<>
          <button type="button" className="btn tk-focus" onClick={() => { startFocus({ blockId: null, label: t.text, minutes: settingsFocus(settings).focusMin, task: { id: t.id, text: t.text } }).then(() => navigate('/focus')); }}><IconFocus />{T.tkFocusOn}</button>
          <div className="field">
            <span>{T.tkPlan}</span>
            <div className="tk-plan">
              <button type="button" className="btn" onClick={() => planOn(t, today(), T.tkPlanned(longDate(today())), T)}>{T.todayBtn}</button>
              <button type="button" className="btn" onClick={() => planOn(t, addDays(today(), 1), T.tkPlanned(longDate(addDays(today(), 1))), T)}>{T.tomorrow}</button>
              <input type="date" required className="input num" min={today()} value="" aria-label={T.toDayLabel(t.text)} onChange={(e) => { if (e.target.value) planOn(t, e.target.value, T.tkPlanned(longDate(e.target.value)), T); }} />
            </div>
            <p className="tk-note">{t.repeat ? T.tkPlanRepeat : T.tkPlanMoves}</p>
          </div>
        </>)}
      </div>

  </>;
  const footer = (
      <div className="tk-d-foot">
        <span className="tk-note num">{t.created ? T.tkCreated(shortDate(t.created.slice(0, 10))) : ''}{t.doneAt ? ` · ${T.tkDoneOn(shortDate(t.doneAt))}` : ''}</span>
        <button type="button" className="btn ghost danger" onClick={remove}>{T.tkDeleteTask}</button>
      </div>
  );
  if (modal) return <OverlayDialog className="tk-detail" title={T.tkTaskLabel} onClose={close} footer={footer}>{body}</OverlayDialog>;
  return <aside className="panel tk-detail overlay-surface" ref={ref} aria-label={t.text}
    onKeyDown={event => {
      if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); close(); }
    }}>
    <div className="tk-detail-header overlay-header">
      {head}
      <button type="button" className="btn ghost icon overlay-close" aria-label={T.tkClose} onClick={close}><IconX /></button>
    </div>
    <div className="overlay-body">{body}</div>
    {footer}
  </aside>;
}

