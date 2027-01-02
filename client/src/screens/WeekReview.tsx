import { SkBars, SkCard, SkLines, SkRows, SkStats, SkText } from '../components/Skeleton';
import { useEffect, useState } from 'react';
import { WeekFocus } from '../components/WeekFocus';
import { useSettings } from '../App';
import { LoadFailed } from '../components/Common';
import { IconLeft, IconRight } from '../components/Icons';
import { api, type WeekReviewData } from '../lib/api';
import { addDays, addWeeks, duration, nowMinutes, rangeLabel, weekdayShort, weekNumber, weekStart, displayWeekOf as weekOf, today } from '../lib/dates';
import { dayFocus } from '../lib/focus';
import { displayWeekDays as weekDays } from '../lib/dates';
import { useRange } from '../lib/useDoc';
import type { DayDoc } from '../lib/model';
import { useT } from '../lib/i18n';
import { emptyWeek, featureOn, type WeekDoc } from '../lib/model';
import { useDoc } from '../lib/useDoc';
import { DocNotice, SaveStamp } from '../components/Common';
import { onLinkClick } from '../lib/router';
import { downloadText, weekReviewMarkdown } from '../lib/export';
import { aggregate, type ReportRange } from '../lib/timeReport';
import { valueKept, valueOfWeek } from '../lib/values';

/** A change against last week, as "+1 h 20 m" / "−2", in the hue when it went up. */
function Delta({ now, before, fmt }: { now: number; before: number; fmt: (n: number) => string }) {
  const d = now - before;
  if (!d || !before) return null;
  return <span className={`wr-delta${d > 0 ? ' up' : ''}`}>{d > 0 ? '+' : '−'}{fmt(Math.abs(d))}</span>;
}

function WeekTimeSummary({ docs, range }: { docs: ReadonlyMap<string, DayDoc>; range: ReportRange }) {
  const W = useT().timeReport;
  const hasBlocks = [...docs].some(([key, day]) => key >= `day:${range.from}` && key <= `day:${range.to}`
    && day.columns.some(column => column.blocks.length > 0));
  if (!hasBlocks) return null;

  const report = aggregate(docs, range, { day: today(), minutes: nowMinutes() });
  const projects = [...report.bySubject].filter(([name]) => name).sort(([, a], [, b]) => b.minutes - a.minutes).slice(0, 3);
  const fmt = (minutes: number) => duration(Math.round(minutes));
  return (
    <section className="panel span-12 wr-time" aria-labelledby="wr-time-title">
      <header>
        <h2 id="wr-time-title">{W.weekSummary}</h2>
        <a className="btn ghost sm" href={`/time?from=${range.from}&to=${range.to}`} onClick={onLinkClick}>{W.fullReport}</a>
      </header>
      <div className="wr-time-detail">
        <dl>
          <div><dt>{W.total}</dt><dd className="num">{fmt(report.total)}</dd></div>
          <div><dt>{W.focus}</dt><dd className="num">{fmt(report.focusMinutes)}</dd></div>
          {report.plan && <div><dt>{W.plan}</dt><dd className="num">{W.planDetail(fmt(report.plan.planned), fmt(report.plan.actual))}</dd></div>}
        </dl>
        {projects.length > 0 && <ul className="wr-list" aria-label={W.byProject}>
          {projects.map(([name, { minutes }]) => <li key={name}><span>{name}</span><b className="num">{fmt(minutes)}</b></li>)}
        </ul>}
      </div>
    </section>
  );
}

/**
 * The week in review: how much was focused against the deep focus planned, how many days were closed with the
 * shutdown, what got done (tasks, the weekly plan), where the focus went, the habits; each against the week before.
 * Also where the Sunday e-mail of it is turned on.
 */
export function WeekReview({ id }: { id: string }) {
  const T = useT(), W = T.review;
  const { settings, update } = useSettings();
  const { value: week, update: updateWeek, status, error, retry } = useDoc<WeekDoc>(`week:${id}`, emptyWeek);
  const [review, setR] = useState<WeekReviewData | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    setR(null); setFailed(false);
    api.review(id).then((d) => { if (live) setR(d); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [id, tries]);
  const previousDays = weekDays(addWeeks(id, -1)), currentDays = weekDays(id);
  const timeReportOn = featureOn(settings, 'timeReport');
  const lastDay = timeReportOn ? addDays(weekStart(id), 6) : currentDays[6];
  const daily = useRange<DayDoc>('day:' + previousDays[0], 'day:' + lastDay);
  const r = review && daily.docs ? {
    ...review,
    days: review.days.map(d => ({ ...d, focused: dayFocus(daily.docs!.get('day:' + d.date), settings).minutes })),
    totals: { ...review.totals, focused: currentDays.reduce((n, d) => n + dayFocus(daily.docs!.get('day:' + d), settings).minutes, 0) },
    prev: { ...review.prev, focused: previousDays.reduce((n, d) => n + dayFocus(daily.docs!.get('day:' + d), settings).minutes, 0) },
  } : null;
  const t = r?.totals;
  const peak = r ? Math.max(0, ...r.days.map((d) => Math.max(d.planned, d.focused))) : 0;
  // an even number of hours: the middle line is a whole hour too
  const max = Math.max(120, Math.ceil(peak / 120) * 120);
  const current = weekOf(today());
  const hours = (m: number) => duration(m);
  const valuesOn = featureOn(settings, 'values'), value = valuesOn ? valueOfWeek(settings, id) : undefined;
  const nextValue = valuesOn ? valueOfWeek(settings, addWeeks(id, 1)) : undefined;
  return (
    <div className="review-screen">
      <div className="title-row">
        <div>
          <h1>{W.title(weekNumber(id))}</h1>
          <p className="sub num">{r ? rangeLabel(r.from, r.to) : failed ? '\u00a0' : <SkText w={170} />}</p>
          {value && <a className="vl-line wr-value" href={`/values/${id}`} onClick={onLinkClick}><span>{T.values.thisWeek}: </span><b>{value.name}</b>
            {daily.docs && <span> · {T.values.keptDays(currentDays.filter((d) => valueKept(daily.docs!.get('day:' + d), value.id)).length)}</span>}
            {nextValue && <span> · {T.values.nextWeek(nextValue.name)}</span>}</a>}
        </div>
        <div className="title-actions">
          <button type="button" className="btn ghost" disabled={!r || !week} onClick={() => r && week && downloadText(W.file(id), weekReviewMarkdown(r, {
            title: W.title(weekNumber(id)), span: rangeLabel(r.from, r.to), experiment: week?.experiment, day: weekdayShort, hours,
            time: timeReportOn && daily.docs ? (() => {
              const rep = aggregate(daily.docs, { from: r.from, to: r.to }, { day: today(), minutes: nowMinutes() });
              return { total: rep.total, planned: rep.plan?.planned, projects: [...rep.bySubject].sort(([, a], [, b]) => b.minutes - a.minutes).slice(0, 5).map(([name, v]) => ({ name, minutes: v.minutes })) };
            })() : undefined,
          }, T))}>{W.download}</button>
          <a className="btn" href={`/week/${id}`} onClick={onLinkClick}>{W.toWeek}</a>
          <div className="stepper">
            <a className="btn icon" href={`/review/${addWeeks(id, -1)}`} onClick={onLinkClick} aria-label={W.prev}><IconLeft /></a>
            <a className="btn" href={`/review/${current}`} onClick={onLinkClick} aria-disabled={id === current}>{T.thisWeek}</a>
            {id < current ? <a className="btn icon" href={`/review/${addWeeks(id, 1)}`} onClick={onLinkClick} aria-label={W.next}><IconRight /></a>
              : <button type="button" className="btn icon" disabled aria-label={W.next}><IconRight /></button>}
          </div>
        </div>
      </div>
      {failed || daily.error ? <LoadFailed retry={() => { setTries((n) => n + 1); daily.retry(); }} /> : !r || !t ? <div className="grid wr" aria-busy="true">
        <span className="sr-only" role="status">{T.save.loading}</span>
        <div className="panel span-12"><SkStats /></div>
        <SkCard className="span-8"><SkBars n={7} height={200} /></SkCard>
        <SkCard className="span-4"><SkRows n={5} end /></SkCard>
        <SkCard className="span-12"><SkLines n={2} /></SkCard>
      </div> : (
        <div className="grid wr" data-anim>
          <section className="panel span-12 wr-stats" aria-label={W.title(weekNumber(id))}>
            <div><span className="wr-k">{W.focused}</span><b className="num">{hours(t.focused)}</b><span className="wr-s num">{W.ofDeep(hours(t.deep))} <Delta now={t.focused} before={r.prev.focused} fmt={hours} /></span></div>
            <div><span className="wr-k">{W.shutdowns}</span><b className="num">{t.shutdowns}/7</b><span className="wr-s num"><Delta now={t.shutdowns} before={r.prev.shutdowns} fmt={String} /></span></div>
            <div><span className="wr-k">{W.tasksDone}</span><b className="num">{t.tasksDone + t.listDone}</b><span className="wr-s num">{W.ofDayTasks(t.tasksDone, t.tasksAll)} <Delta now={t.tasksDone + t.listDone} before={r.prev.tasksDone} fmt={String} /></span></div>
            <div><span className="wr-k">{W.weekPlan}</span><b className="num">{r.plan.total ? `${r.plan.done}/${r.plan.total}` : '—'}</b><span className="wr-s">{r.plan.total ? '' : W.noPlan}</span></div>
          </section>

          <section className="panel span-8 wr-chart" aria-labelledby="wr-days">
            <header><h2 id="wr-days">{W.byDay}</h2><span className="meta wr-legend"><i className="pl" />{W.planned} <i className="fo" />{W.focusedShort}</span></header>
            <div className="wr-bars">
              <div className="wr-axis num" aria-hidden="true">
                {[max, max / 2, 0].map((tick) => <span key={tick}>{hours(tick)}</span>)}
              </div>
              {r.days.map((d) => (
                <a key={d.date} className={`wr-day${d.date === today() ? ' today' : ''}`} href={`/day/${d.date}`} onClick={onLinkClick} aria-label={W.dayLabel(weekdayShort(d.date), hours(d.planned), hours(d.focused))}>
                  <span className="wr-cols">
                    <i className="pl" hidden={d.planned === 0} style={{ height: `${(d.planned / max) * 100}%` }} />
                    <i className="fo" hidden={d.focused === 0} style={{ height: `${(d.focused / max) * 100}%` }} />
                  </span>
                  <span className="wr-name">{weekdayShort(d.date)}</span>
                  <span className={`wr-tick${d.shutdown ? ' on' : ''}`} aria-hidden="true" />
                </a>
              ))}
            </div>
            {t.revisions > 0 && <p className="muted wr-note">{W.revisions(t.revisions)}</p>}
            {Object.keys(r.reasons ?? {}).length > 0 && <p className="muted wr-note num">{T.ledger.weekReasons}: {Object.entries(r.reasons!).map(([k, n]) => `${T.ledger.reasons[k as keyof typeof T.ledger.reasons]} ×${n}`).join(', ')}</p>}
          </section>

          <section className="panel span-4 wr-breakdown" aria-labelledby="wr-where">
            <header><h2 id="wr-where">{W.where}</h2></header>
            {r.focusOn.length === 0 ? <p className="muted">{W.noFocus}</p> : (
              <ul className="wr-list">{r.focusOn.map((x) => <li key={x.name}><span>{x.name}</span><b className="num">{hours(x.minutes)}</b></li>)}</ul>
            )}
            {r.habits.length > 0 && (
              <>
                <h3 className="wr-h3">{W.habits}</h3>
                <ul className="wr-list">{r.habits.map((h) => <li key={h.name}><span>{h.name}</span><b className="num">{h.days}/7</b></li>)}</ul>
              </>
            )}
          </section>

          {timeReportOn && daily.docs && <WeekTimeSummary docs={daily.docs} range={r} />}

          <section className="panel span-12 field wr-experiment">
            <label htmlFor="week-experiment">{T.experiment.label}</label>
            <input id="week-experiment" className="input" value={week?.experiment ?? ''} disabled={!week}
              onChange={(e) => updateWeek((w) => ({ ...w, experiment: e.target.value }))} />
            <SaveStamp status={status} />
            <DocNotice status={status} error={error} retry={retry} />
            <div className="wr-mail">
              {r.mail ? (
                <label className="tk-check-row">
                  <input type="checkbox" className="check" checked={!!settings.weeklyMail} onChange={(e) => update((s) => ({ ...s, weeklyMail: e.target.checked }))} />
                  {W.mailMe}
                </label>
              ) : <p className="muted">{W.noMail}</p>}
            </div>
          </section>
          <div className="wr-focus"><WeekFocus id={id} /></div>

        </div>
      )}
    </div>
  );
}
