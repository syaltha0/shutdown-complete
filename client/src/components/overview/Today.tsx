import { today, parseISODate, clockText } from "../../lib/dates";
import { IconGrip } from "../Icons";
import { useT } from "../../lib/i18n";
import { awaitingScore, emptyGrades, parseGradeNumber } from "../../lib/grades";
import { CardHead } from "./CardHead";
import { emptyInbox, featureOn, type Item, type InboxDoc } from "../../lib/model";
import { onLinkClick } from "../../lib/router";
import { useDoc } from "../../lib/useDoc";
import { emptyRoutines, routineMinutes, routineRunHref, routinesDueToday, type Routine } from "../../lib/routines";
import { inView, rollOn, listsOf, listOf, plannedAmong, tickOf } from "../../lib/tasks";
import { cardDone } from "../../lib/links";
import { offerUndo } from "../../lib/undo";
import { useLayoutEffect, useRef, useState } from "react";
import { AddTodayDialog, RoundAction } from "./RoundAction";
import type { OverviewData } from "./data";
import type { HomeOptions } from "../../lib/homeLayout";
import { hidden } from "./options";
import { IconInbox, IconMetrics, IconShutdown } from "../Icons";

export function Today(data: OverviewData) {
  return featureOn(data.settings, "grades") ? <TodayWithGrades {...data} /> : <TodayWithFeatures {...data} />;
}

type TodayData = OverviewData & { scoreRows?: React.ReactNode; scoreCount?: number };

function TodayWithGrades(data: OverviewData) {
  const { value, update } = useDoc("courses", emptyGrades);
  const W = data.T.grades;
  const awaiting = awaitingScore(value, data.t);
  const scoreRows = awaiting.length > 0 ? <ul className="b-today-grades" aria-label={W.pendingScores}>
    {awaiting.slice(0, 2).map(({ course, part }) => {
      const text = `${course.name.trim() || W.untitled} · ${part.name.trim() || W.partName}`;
      return <li key={`${course.id}:${part.id}`}>
        <label>
          <span className="b-open-text" title={text}>{text}</span>
          <input className="input" type="text" inputMode="decimal" placeholder={W.score}
            aria-label={W.enterScore(text)}
            onKeyDown={event => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") {
                event.currentTarget.value = "";
                event.currentTarget.blur();
              }
            }}
            onBlur={event => {
              const input = event.currentTarget;
              const draft = input.value;
              input.value = "";
              if (!value || parseGradeNumber(draft, value.scale.max) == null) return;
              void update(doc => ({
                ...doc,
                courses: doc.courses.map(item => item.id !== course.id || item.archived ? item : {
                  ...item,
                  parts: item.parts.map(p => p.id !== part.id || p.score != null ? p : {
                    ...p, score: parseGradeNumber(draft, doc.scale.max),
                  }),
                }),
              }));
            }} />
        </label>
      </li>;
    })}
    {awaiting.length > 2 && <li><a className="b-open-go" href="/grades" onClick={onLinkClick}>{W.moreScores(awaiting.length - 2)}</a></li>}
  </ul> : undefined;
  return <TodayWithFeatures {...data} scoreRows={scoreRows} scoreCount={awaiting.length} />;
}

function TodayWithFeatures(data: TodayData) {
  return featureOn(data.settings, "routines") ? <TodayWithRoutines {...data} /> : <TodayCard {...data} />;
}

function TodayWithRoutines(data: TodayData) {
  const { value } = useDoc("routines", emptyRoutines);
  return <TodayCard {...data} routines={routinesDueToday(value, data.t)} />;
}

function TodayCard({ T, settings, t, day, update, tasks: dayTasks, B, now, plan, routines: dueRoutines = [], scoreRows: gradeRows, scoreCount: gradeCount = 0, options }: TodayData & { routines?: Routine[]; options?: HomeOptions }) {
  // the card's option: parts it leaves out (tasks always stay)
  const off = hidden(options);
  const routines = off.includes('routines') ? [] : dueRoutines;
  const scoreRows = off.includes('grades') ? undefined : gradeRows, scoreCount = off.includes('grades') ? 0 : gradeCount;
  const { value: inbox, update: updateInbox } = useDoc<InboxDoc>("inbox", emptyInbox);
  const unified = !!settings.unifiedTasks && featureOn(settings, "inbox");
  const incoming = unified ? (inbox?.items ?? []).filter(x => inView(x, 'today') && !plannedAmong(day?.tasks, x)) : [];
  const tasks = [...dayTasks, ...incoming];
  const [adding, setAdding] = useState(false);
  const metrics = off.includes("metrics") ? [] : settings.metrics.filter(m => m.kind === "number" && !m.archived && featureOn(settings, "metrics") && day?.metrics[m.id] == null);
  const inboxCount = !unified && featureOn(settings, "inbox") && !off.includes("inbox") ? (inbox?.items.filter(x => inView(x, "today") && !plannedAmong(day?.tasks, x)).length ?? 0) : 0;
  const shutdown = !day?.shutdown.done && !off.includes('shutdown');
  const ended = now >= 1080 || (plan.length > 0 && plan.every(b => b.end <= now));
  const doneToday = day?.tasks.filter(x => x.done && x.text.trim()) ?? [];
  const total = (day?.tasks.filter(x => x.text.trim()).length ?? 0) + incoming.length;
  const done = doneToday.length;
  const remaining = tasks.length + metrics.length + Number(shutdown) + Number(inboxCount > 0) + routines.length + scoreCount;
  const row = (icon: React.ReactNode, text: string, href: string, action: string, due = false) => <li className={`b-open-row${due ? " due" : ""}`}>
    <span className="b-open-icon" aria-hidden="true">{icon}</span><span className="b-open-text">{text}</span>
    <a className="b-open-go" href={href} onClick={onLinkClick} aria-label={`${text} · ${action}`}>{action}<span aria-hidden="true"> ›</span></a>
  </li>;
  // one flat list of what is still open today: tasks to tick, then the measurements, the shutdown and the inbox as rows
  // of the same kind, each with its short action; what is done sits quietly under it (user, 2026-11-21)
  const empty = total === 0 && remaining === 0;
  // a light day keeps the big round add filling the room under the list; a long day shows the tasks that fit whole and
  // one "+n more" row instead of a half-cut task (user, 2026-11-21)
  const sparse = !scoreRows && !routines.length && remaining > 0 && tasks.length + Math.min(doneToday.length, 3) + Number(shutdown) + Number(metrics.length > 0) + Number(inboxCount > 0) <= 3;
  const content = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(tasks.length);
  useLayoutEffect(() => {
    const el = content.current;
    if (!el) return;
    const measure = () => {
      const rows = el.querySelectorAll<HTMLElement>('.b-open-row.task'), more = el.querySelector<HTMLElement>('.b-today-more');
      if (!rows.length) { setFit(tasks.length); return; }
      const h = rows[0].getBoundingClientRect().height || 30;
      // the content's natural height (scrollHeight never drops below the box), less the task rows shown now
      const kids = Array.from(el.children) as HTMLElement[];
      const natural = kids.length ? kids[kids.length - 1].getBoundingClientRect().bottom - kids[0].getBoundingClientRect().top : 0;
      const fixed = natural - rows.length * h - (more ? more.getBoundingClientRect().height : 0);
      setFit(fixed + tasks.length * h <= el.clientHeight + 1 ? tasks.length : Math.max(1, Math.floor((el.clientHeight - fixed - h) / h)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [tasks.length, remaining, doneToday.length]);
  return <section className={`panel b-open b-today${!remaining ? " is-settled" : ""}`}>
    <CardHead title={B.today} aside={total > 0 && <span className="num" aria-label={T.tasksDone(done, total)}>{done}/{total}</span>} />
    {total > 0 && <div className="b-today-hairline" role="progressbar" aria-label={B.today} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-valuetext={T.tasksDone(done, total)}><i style={{ width: `${done / total * 100}%` }} /></div>}
    {!empty && <div className="b-today-content" ref={content}>
    {scoreRows}
    {routines.length > 0 && <section className="b-today-routines" aria-label={T.routines.today}>
      <h3>{T.routines.today}</h3>
      <ul>
        {routines.map(routine => <li key={routine.id}>
          <span>
            <span className="b-today-routine-name">{routine.name}</span>
            <small>{T.routines.totalMinutes(routineMinutes(routine))}{routine.time && ` · ${clockText(routine.time)}`}</small>
          </span>
          <a className="b-open-go" href={routineRunHref(routine.id)} onClick={onLinkClick}
            aria-label={T.routines.startRoutine(routine.name)}>{T.routines.start}</a>
        </li>)}
      </ul>
    </section>}
    {!remaining ? <div className="b-done"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="27" fill="none" stroke="currentColor" strokeWidth="1" /><path d="m19 32 9 9 18-19" fill="none" stroke="currentColor" strokeWidth="2" /></svg><span>{B.allDone}</span></div> : <ul className="b-open-list" aria-label={B.today}>
      {[...tasks].sort((a, b) => Number(b.id === day?.keyTaskId) - Number(a.id === day?.keyTaskId)).slice(0, fit).map(x => <li key={x.id} className={`b-open-row task${x.id === day?.keyTaskId ? " key-task-selected" : ""}`}><label><input type="checkbox" {...tickOf(T, x)} aria-label={T.doneLabel(x.text)} checked={false} onChange={() => {
        if (incoming.includes(x)) { completeListed(x, updateInbox, B.openCompleted(x.text)); return; }
        if (x.card) cardDone(x.card).catch(() => {});
        update(d => ({ ...d, tasks: d.tasks.map(y => y.id === x.id ? { ...y, done: true } : y) }));
        offerUndo(B.openCompleted(x.text), () => update(d => ({ ...d, tasks: d.tasks.map(y => y.id === x.id ? { ...y, done: false } : y) })));
      }} /><span className="b-open-text" title={x.text}>{x.text}{incoming.includes(x) && <ListedMeta item={x} inbox={inbox ?? emptyInbox()} />}</span></label></li>)}
      {tasks.length > fit && <li className="b-open-row b-today-more"><a href={`/day/${t}`} onClick={onLinkClick}>{B.openMore(tasks.length - fit)}<span aria-hidden="true"> ›</span></a></li>}
      {shutdown && row(<IconShutdown />, ended ? B.openClose : T.runShutdown, `/shutdown/${t}`, B.openClosingGroup, ended)}
      {metrics.length > 0 && row(<IconMetrics />, B.openMetrics(metrics.length), `/day/${t}`, B.openLog)}
      {inboxCount > 0 && row(<IconInbox />, B.openInbox(inboxCount), "/tasks/today", B.openSort)}
    </ul>}
    {doneToday.length > 0 && <div className="b-open-done"><span className="num">{B.openDoneLine(doneToday.length)}</span><ul>{doneToday.slice(0, 3).map(x => <li key={x.id}><s title={x.text}>{x.text}</s></li>)}</ul></div>}
    </div>}
    {empty || sparse ? <RoundAction layout="stack" onClick={() => setAdding(true)} title={T.overviewTasksAdd} hint={B.roundOpen} /> : <button type="button" className="b-round-action b-today-add" onClick={() => setAdding(true)}><span aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M12 6v12M6 12h12" /></svg></span>{T.overviewTasksAdd}</button>}
    {adding && <AddTodayDialog onAdd={text => update(d => ({ ...d, tasks: [...d.tasks, { id: crypto.randomUUID(), text, done: false }] }))} onClose={() => setAdding(false)} />}
  </section>;
}

// Completion stays in the list document; repeating tasks use the same rule as Tasks.
function completeListed(item: Item, update: (fn: (doc: InboxDoc) => InboxDoc) => void, message: string) {
  const patch = item.repeat ? rollOn(item) : { done: true, doneAt: today() };
  update(doc => ({ ...doc, items: doc.items.map(x => x.id === item.id ? { ...x, ...patch } : x) }));
  offerUndo(message, () => update(doc => ({ ...doc, items: doc.items.map(x => {
    if (x.id !== item.id) return x;
    const restored = { ...x };
    for (const key of Object.keys(patch) as (keyof Item)[]) delete restored[key];
    return { ...restored, ...item };
  }) })));
}
function ListedMeta({ item, inbox }: { item: Item; inbox: InboxDoc }) {
  const T = useT();
  const list = listsOf(inbox, T).find(x => x.id === listOf(item));
  const late = item.due && item.due < today() ? Math.round((parseISODate(today()).getTime() - parseISODate(item.due).getTime()) / 86400000) : 0;
  return <small className="muted"> · {list?.name}{late > 0 && <> · {T.unifiedOverdue(late)}</>}</small>;
}
export function ListedRows({ items, inbox, update, onGrab, onSchedule }: {
  items: Item[]; inbox: InboxDoc; update: (fn: (doc: InboxDoc) => InboxDoc) => void;
  onGrab: (item: Item, e: React.PointerEvent) => void; onSchedule: (item: Item) => void;
}) {
  const T = useT();
  return <ul className="checklist unified-tasks">{items.map(item => <li key={item.id} className="row">
    <button type="button" className="btn ghost icon" style={{ minHeight: 44, minWidth: 44 }} aria-label={T.scheduleTask(item.text)} title={T.tkDragToDay(item.text)}
      onClick={e => { if (e.detail === 0) onSchedule(item); }}
      onPointerDown={e => { if (e.button === 0) { e.preventDefault(); onGrab(item, e); } }}><IconGrip /></button>
    <label style={{ minHeight: 44, display: 'flex', alignItems: 'center' }}><input type="checkbox" {...tickOf(T, item)} checked={false} aria-label={T.doneLabel(item.text)} onChange={() => completeListed(item, update, T.doneLabel(item.text))} /><span>{item.text}<ListedMeta item={item} inbox={inbox} /></span></label>
  </li>)}</ul>;
}
