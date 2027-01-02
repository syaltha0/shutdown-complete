import { Sk, SkText } from '../components/Skeleton';
import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { ProseArea } from '../components/ProseArea';
import { DocNotice, SaveStamp } from '../components/Common';
import { IconLeft, IconPlus, IconRight } from '../components/Icons';
import { useT } from '../lib/i18n';
import { updateKey, useDoc, useRange } from '../lib/useDoc';
import { onLinkClick } from '../lib/router';
import { emptyQuarter, YEAR_INTENTION, type DayDoc, type QuarterDoc, type Settings, type YearDoc } from '../lib/model';
import { dayFocus } from '../lib/focus';
import { useSettings } from '../App';
import { duration, today } from '../lib/dates';
import { yearDays, heatLevel, longestStreak } from '../lib/year';
import { useWholeRows } from './useWholeRows';
import { CarryForward, CheckinDialog, IntentionDialog, SeasonSelect, nextReview } from './yearPlanning';
import { unsettled } from '../lib/quarter';
import './Year.css';

const emptyYear = (): YearDoc => ({ good: '', change: '', less: '' });
const utcDate = (day: string) => new Date(day + 'T12:00:00Z');

function activity(docs: Map<string, DayDoc> | null, settings: Settings) {
  let minutes = 0, days = 0, shutdowns = 0;
  for (const doc of docs?.values() ?? []) {
    const amount = dayFocus(doc, settings).minutes;
    minutes += amount;
    days += Number(amount > 0);
    shutdowns += Number(!!doc.shutdown?.done);
  }
  return { minutes, days, shutdowns };
}

export function Year({ id }: { id: string }) {
  const T = useT(), Y = T.year;
  const { settings } = useSettings();
  const { value, update, status, error, retry } = useDoc<YearDoc>(`year:${id}`, emptyYear);
  const date = today();
  const start = `${id}-01-01`;
  const end = date.startsWith(id) ? date : `${id}-12-31`;
  const priorYear = Number(id) - 1;
  const priorEnd = Date.UTC(priorYear, Number(end.slice(5, 7)), 0);
  const priorDay = Math.min(Number(end.slice(8)), new Date(priorEnd).getUTCDate());
  const daily = useRange<DayDoc>(`day:${start}`, `day:${end}`);
  const previous = useRange<DayDoc>(`day:${priorYear}-01-01`, `day:${priorYear}${end.slice(4, 8)}${String(priorDay).padStart(2, '0')}`);
  const quarters = useRange<QuarterDoc>(`quarter:${id}-Q1`, `quarter:${id}-Q4`);
  const [activeDay, setActiveDay] = useState(date < start ? start : date > end ? end : date);
  const [hoverDay, setHoverDay] = useState<string>();
  const [intentionOpen, setIntentionOpen] = useState(false);
  const [checkin, setCheckin] = useState<string | null>(null);
  const [activeMonth, setActiveMonth] = useState(date < start ? 0 : Number(end.slice(5, 7)) - 1);
  const heatmap = useRef<HTMLDivElement>(null);
  const reviewPanel = useRef<HTMLElement>(null);
  const quartersPanel = useRef<HTMLDivElement>(null);
  useWholeRows(reviewPanel, '.field');
  useWholeRows(quartersPanel, '.year-quarter-strip, .year-quarter-head, li');
  // on a short window the quarters scroll inside their card: it opens at the one under way, not at January
  const quartersReady = !!quarters.docs;
  useLayoutEffect(() => {
    const panel = quartersPanel.current, now = panel?.querySelector('[aria-current="date"]')?.closest('section');
    if (!quartersReady || !panel || !now) return;
    const below = now.getBoundingClientRect().bottom - panel.getBoundingClientRect().bottom;
    if (below > 0) panel.scrollTop += Math.min(below + 1, now.getBoundingClientRect().top - panel.querySelector('.year-quarter-strip')!.getBoundingClientRect().bottom);
  }, [quartersReady, id]);
  const weekStart = settings.weekStart ?? 1;
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(T.locale, { ...options, timeZone: 'UTC' });
  const longMonth = format({ month: 'long', year: 'numeric' });
  const fullDate = format({ dateStyle: 'long' });
  const shortDate = format({ day: 'numeric', month: 'short' });
  const monthName = format({ month: 'long' });
  const shortWeekday = format({ weekday: 'short' });
  const narrowWeekday = format({ weekday: 'narrow' });
  const weekdays = Array.from({ length: 7 }, (_, index) =>
    new Date(Date.UTC(2024, 0, 7 + (weekStart + index) % 7)));
  const months = Array.from({ length: 12 }, (_, index) => ({
    key: `${id}-${String(index + 1).padStart(2, '0')}`,
    label: Y.months[index],
    minutes: 0,
    days: [] as { date: string; minutes: number }[],
  }));
  const days = yearDays(Number(id));
  const minutes = days.map(day => {
    const amount = day <= date ? dayFocus(daily.docs?.get(`day:${day}`), settings).minutes : 0;
    const month = months[Number(day.slice(5, 7)) - 1];
    month.days.push({ date: day, minutes: amount });
    month.minutes += amount;
    return amount;
  });
  const calendar = months.map(month => {
    const first = utcDate(month.key + '-01');
    const offset = (first.getUTCDay() - weekStart + 7) % 7;
    const state = month.key > date.slice(0, 7) ? 'future' : month.key === date.slice(0, 7) ? 'partial' : 'complete';
    return { ...month, first, offset, state, focused: month.days.filter(day => day.minutes > 0).length,
      weeks: Math.ceil((offset + month.days.length) / 7) };
  });
  const weekColumns = calendar.reduce((count, month) => count + month.weeks, 0);
  const peak = Math.max(1, ...calendar.map(month => month.minutes / 60));
  const magnitude = 10 ** Math.floor(Math.log10(peak / 2));
  const step = [1, 2, 2.5, 4, 5, 8, 10].map(n => n * magnitude).find(n => n >= peak / 2) ?? peak;
  const tick = Math.max(1, Math.ceil(step));

  const topics = new Map<string, number>();
  daily.docs?.forEach(doc => doc.focus?.sessions?.forEach(session => {
    const name = (session.subject || session.label).trim();
    if (name && session.minutes > 0) topics.set(name, (topics.get(name) ?? 0) + session.minutes);
  }));
  const top = [...topics].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const totals = activity(daily.docs, settings);
  const prior = activity(previous.docs, settings);
  const busiest = calendar.reduce((best, month) => month.minutes > best.minutes ? month : best);
  const headline = date >= start && totals.days > 1 && Y.headline(monthName.format(busiest.first), top[0]?.[0]);
  const reportingWindow = `${shortDate.format(utcDate(start))} – ${shortDate.format(utcDate(end))}`;
  const stats = [
    [Y.heat, duration(totals.minutes)],
    [Y.days, totals.days],
    [Y.streak, Y.dayCount(longestStreak(minutes))],
    [Y.shutdowns, totals.shutdowns],
  ];
  const daysLoading = !daily.docs && !daily.error, quartersLoading = !quarters.docs && !quarters.error;
  const quarterRows = [1, 2, 3, 4].map(number => {
    const key = `${id}-Q${number}`;
    const goals = quarters.docs?.get(`quarter:${key}`)?.goals ?? [];
    const doc = quarters.docs?.get(`quarter:${key}`);
    return { key, number, goals, done: goals.filter(goal => goal.done).length, season: doc?.season, checked: !!doc?.checkin };
  });
  const goals = quarterRows.reduce((count, row) => count + row.goals.length, 0);
  const done = quarterRows.reduce((count, row) => count + row.done, 0);
  const currentQuarter = `${date.slice(0, 4)}-Q${Math.ceil(Number(date.slice(5, 7)) / 3)}`;
  const linked = quarterRows.reduce((count, row) => count + row.goals.filter(goal =>
    goal.up?.key === `year:${id}` && goal.up.id === YEAR_INTENTION).length, 0);
  const review = id >= date.slice(0, 4) ? nextReview(id, quarters.docs) : undefined;
  const intention = value?.intention?.trim() ?? '';
  const toggleGoal = (quarter: string, goalId: string, done: boolean) =>
    void updateKey<QuarterDoc>(`quarter:${quarter}`, emptyQuarter, doc => ({ ...doc,
      goals: doc.goals.map(goal => goal.id === goalId ? { ...goal, done } : goal) }));
  const nextQuarterOfYear = id === date.slice(0, 4) ? currentQuarter : `${id}-Q1`;
  const cellState = (day: string, amount: number) =>
    `heat-${heatLevel(amount)}${day > date ? ' year-future' : ''}${day === date ? ' year-today' : ''}`;
  const describeDay = (day: string, amount: number) =>
    `${fullDate.format(utcDate(day))} · ${duration(amount)}${day > date ? ` · ${Y.future}` : ''}`;
  const describeMonth = (month: typeof calendar[number]) => month.state === 'future' ? `— · ${Y.future}` :
    `${duration(month.minutes)} · ${Y.focusedCount(month.focused)}${month.state === 'partial' ? ` · ${Y.through(shortDate.format(utcDate(date)))}` : ''}`;
  const selectedMonth = calendar[activeMonth];
  const readoutDay = hoverDay ?? activeDay;
  const sections = [
    ['year-heatmap', Y.heatmap], ['year-statistics', Y.statistics],
    ['year-quarters', Y.quarters], ['year-review', Y.review],
  ];
  const moveDay = (event: KeyboardEvent, day: string) => {
    const index = days.indexOf(day);
    const offsets: Record<string, number> = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 };
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? days.length - 1 : index + (offsets[event.key] ?? 0);
    if (next === index && !(event.key in offsets) && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    setHoverDay(undefined);
    heatmap.current?.querySelector<HTMLAnchorElement>(`[data-date="${days[next] ?? day}"]`)?.focus();
  };

  return <div className="year-screen">
    <div className="title-row">
      <div>
        <h1>{Y.title} {id}</h1>
        {headline ? <p className="sub year-headline">{headline}</p> : daysLoading && date >= start && <p className="sub"><SkText w={320} /></p>}
      </div>
      <div className="title-actions">
        <div className="title-meta year-plan">
          <button type="button" className="year-link year-intention" onClick={() => setIntentionOpen(true)}
            title={intention || undefined} aria-label={intention ? `${Y.intention}: ${intention}` : Y.addIntention}>
            {intention ? <><span className="meta">{Y.intention}:</span> <span className="year-intention-text">{intention}</span></> : <><IconPlus />{Y.addIntention}</>}
          </button>
          {intention && <span className="year-linked">{Y.linkedGoals(linked)}</span>}
          {review && <a className="year-link year-review-date card-link" href={`/quarter/${review.key}`} onClick={onLinkClick}>
            {Y.nextReview(shortDate.format(utcDate(review.date)))}</a>}
        </div>
        <SaveStamp status={status}/>
        {id >= date.slice(0, 4) && <a className={`btn${value && !value.plannedAt ? ' primary' : ''}`} href={`/plan/${id}`} onClick={onLinkClick}>{value?.plannedAt ? T.weekPlan.replan : T.planFlow.year.start}</a>}
        <div className="stepper">
          <a className="btn icon" aria-label={Y.prev} href={`/year/${Number(id) - 1}`} onClick={onLinkClick}><IconLeft/></a>
          <a className="btn" href={`/year/${date.slice(0, 4)}`} onClick={onLinkClick}>{Y.current}</a>
          <a className="btn icon" aria-label={Y.next} href={`/year/${Number(id) + 1}`} onClick={onLinkClick}><IconRight/></a>
        </div>
      </div>
    </div>
    <DocNotice status={status} error={error} retry={retry}/>
    <nav className="year-section-links" aria-label={Y.sections}>
      {sections.map(([target, label]) => <a className="card-link" href={`#${target}`} key={target}
        onClick={() => document.getElementById(target)?.focus({ preventScroll: true })}>{label}</a>)}
    </nav>
    <DocNotice status={daily.error || quarters.error || previous.error ? 'error' : 'saved'} error={daily.error || quarters.error || previous.error}
      retry={() => { daily.retry(); quarters.retry(); previous.retry(); }}/>
    <div className="grid year-view">
      <section className="panel span-12 year-calendar">
        <h2 id="year-heatmap" tabIndex={-1}>{Y.heat}</h2>
        <div className="year-scroll" ref={heatmap} style={{ '--year-weeks': weekColumns } as CSSProperties}>
          <div className="year-heat">
            <div className="year-weekdays" aria-hidden="true">
              {weekdays.map((day, index) => <span key={index}>{index % 2 === 0 && index < 6 ? shortWeekday.format(day) : ''}</span>)}
            </div>
            {calendar.map(month => <div className="year-heat-month" key={month.key} data-month={month.key}>
              <span className="year-month-label">{month.label}</span>
              <div className="year-heat-days" style={{ gridTemplateColumns: `repeat(${month.weeks}, var(--year-cell))` }}>
                {month.days.map((day, index) => {
                  const label = describeDay(day.date, day.minutes);
                  return <a key={day.date} className={`year-cell ${cellState(day.date, day.minutes)}`}
                    style={index === 0 ? { gridRowStart: month.offset + 1 } : undefined}
                    href={`/day/${day.date}`} onClick={onLinkClick} aria-label={label}
                    tabIndex={day.date === activeDay ? 0 : -1} aria-describedby="year-heat-keys"
                    onFocus={() => { setActiveDay(day.date); setHoverDay(undefined); }}
                    onPointerEnter={() => setHoverDay(day.date)} onPointerLeave={() => setHoverDay(undefined)}
                    onKeyDown={event => moveDay(event, day.date)}
                    aria-current={day.date === date ? 'date' : undefined} data-date={day.date} data-minutes={day.minutes}/>;
                })}
              </div>
            </div>)}
          </div>
        </div>
        <div className="year-mobile-months">
          {calendar.map(month => <a className="year-mobile-month" key={month.key} href={`/month/${month.key}`} onClick={onLinkClick}>
            <strong>{longMonth.format(month.first)}</strong>
            <span className="year-month-detail">{daysLoading && month.state !== 'future' ? <SkText w="70%" /> : describeMonth(month)}</span>
            <span className="year-mobile-days" aria-hidden="true">
              {weekdays.map((day, index) => <span className="year-mini-weekday" key={index}>{narrowWeekday.format(day)}</span>)}
              {month.days.map((day, index) => <span key={day.date}
                style={index === 0 ? { gridColumnStart: month.offset + 1 } : undefined}
                data-focused={day.minutes > 0 || undefined}
                className={`year-mini ${cellState(day.date, day.minutes)}`}>{index + 1}</span>)}
            </span>
          </a>)}
        </div>
        <div className="year-legend">
          {Y.legend.map((label, index) => <span key={label}><i className={`year-swatch heat-${index}`} aria-hidden="true"/>{label}</span>)}
          <span><i className="year-swatch year-future" aria-hidden="true"/>{Y.future}</span>
          <span><i className="year-swatch year-today" aria-hidden="true"/>{T.todayBtn}</span>
          <p className="year-date-readout" role="status">{daysLoading ? fullDate.format(utcDate(readoutDay)) : describeDay(readoutDay, minutes[days.indexOf(readoutDay)])}</p>
        </div>
        <span id="year-heat-keys" hidden>{Y.keys}</span>
      </section>
      <section className="panel year-summary" aria-labelledby="year-statistics">
        <h2 className="year-period" id="year-statistics" tabIndex={-1}>{date < start ? Y.planning : reportingWindow}</h2>
        {date >= start && (daily.docs || daysLoading ? <dl className="year-stats">
          {stats.map(([label, amount]) => <div key={label}><dt className="meta">{label}</dt><dd className="num">{daysLoading ? <SkText w={72} /> : amount}</dd></div>)}
        </dl> : <p className="meta">{T.couldntLoadDays}</p>)}
        {date >= start && previous.docs && (prior.days > 0 || prior.shutdowns > 0) &&
          <p className="year-baseline meta">{Y.baseline(priorYear, duration(prior.minutes), prior.days, prior.shutdowns)}</p>}
        <div className="year-chart">
          <h2>{Y.monthly}</h2>
          <div className="year-plot-scroll">
            <div className="year-bars" data-scale={tick * 120}>
              <div className="year-axis" aria-hidden="true">{[tick * 2, tick, 0].map(hours =>
                <span key={hours}>{hours} {T.hUnit}</span>)}</div>
              {calendar.map((month, index) => {
                // the name starts with the abbreviation on the bar, so "click Jan" works for voice control (WCAG 2.5.3)
                const label = `${month.label}, ${longMonth.format(month.first)} · ${describeMonth(month)}`;
                return <button type="button" key={month.key} className="year-bar" aria-label={label}
                  data-state={month.state} data-minutes={month.minutes} data-days={month.focused}
                  onFocus={() => setActiveMonth(index)} onPointerEnter={() => setActiveMonth(index)} onClick={() => setActiveMonth(index)}>
                  <span aria-hidden="true">{daysLoading ? <Sk className="sk-year-bar" h={`${30 + (index * 23) % 50}%`} i={index / 2} /> : <i style={{ height: `${month.minutes / (tick * 120) * 100}%` }}/>}</span>
                  {month.label}
                </button>;
              })}
            </div>
          </div>
          <div className="year-chart-detail meta">
            <span aria-live="polite">{daysLoading ? <>{selectedMonth.label} · <SkText w={110} /></> : `${selectedMonth.label} · ${describeMonth(selectedMonth)}`}</span>{' '}
            <a className="card-link" href={`/month/${selectedMonth.key}`} onClick={onLinkClick}>{Y.openMonth}</a>
          </div>
        </div>
        {date >= start && top.length > 0 && <div className="year-top">
          <h2>{Y.top} <small className="meta">{Y.topScope}</small></h2>
          <ul>{top.map(([name, amount]) => <li key={name}>
            <span>{name}</span><span className="meta num">{duration(amount)}</span>
          </li>)}</ul>
        </div>}
        {daily.docs && date >= start && !top.length && <div className="year-top">
          <h2>{Y.top}</h2><a className="meta card-link" href="/focus" onClick={onLinkClick}>{Y.focusHistory}</a>
        </div>}
      </section>
      <div className="year-quarters" ref={quartersPanel}>
        <div className="year-quarter-strip">
          <div className="year-quarter-title">
            <h2 id="year-quarters" tabIndex={-1}>{Y.quarters} <small className="meta">{quartersLoading ? <SkText w={110} /> : goals ? Y.progress(done, goals) : Y.noGoalsYet}</small></h2>
            <CarryForward year={Number(id)} defaultQuarter={nextQuarterOfYear}/>
          </div>
          <div>{quarterRows.map(row => <a key={row.key} href={`/quarter/${row.key}`} onClick={onLinkClick}
            aria-label={`${T.quarterShort(row.key).split(' ').at(-1)} ${row.done}/${row.goals.length} · ${T.quarterTitle(String(row.number), id)} · ${Y.progress(row.done, row.goals.length)}`}>
            {T.quarterShort(row.key).split(' ').at(-1)} <span className="num">{quartersLoading ? <SkText w={18} /> : <>{row.done}/{row.goals.length}</>}</span>
          </a>)}</div>
        </div>
        {quarterRows.map(({ key, number, goals, done, season, checked }) => <section className="year-quarter" key={key}>
          <div className="year-quarter-head">
            <h2><a href={`/quarter/${key}`} onClick={onLinkClick} aria-current={key === currentQuarter ? 'date' : undefined}>
              {T.quarterTitle(String(number), id)}
            </a>{key === currentQuarter && <small className="meta"> {T.thisQuarter}</small>}</h2>
            <p className="meta">{goals.length ? <>{Y.progress(done, goals.length)}{' '}
              <a className="year-quarter-plan card-link" href={`/quarter/${key}`} onClick={onLinkClick}>{Y.openQuarter}</a>
            </> : <>{quartersLoading ? <SkText w={64} i={number} /> : Y.noGoals}{' '}{key > currentQuarter && <small>{Y.future} </small>}
              <a className="year-quarter-plan card-link" href={`/quarter/${key}`} onClick={onLinkClick}>{Y.plan}</a>
            </>}
              {goals.length > 0 && !checked && key < currentQuarter &&
                <button type="button" className="year-link year-checkin-open" onClick={() => setCheckin(key)}>{Y.checkin}</button>}
              <SeasonSelect quarter={key} value={season}/>
            </p>
          </div>
          <ul>{goals.map(goal => <li key={goal.id}>
            <input type="checkbox" className="check year-goal-mark" checked={goal.done} aria-label={T.doneLabel(goal.text || T.untitled)}
              onChange={event => toggleGoal(key, goal.id, event.target.checked)}/>
            <span>{goal.text}</span>
          </li>)}</ul>
        </section>)}
      </div>
      <section className="panel year-notes" ref={reviewPanel}>
        <h2 id="year-review" tabIndex={-1}>{Y.review}</h2>
        {!value && status === 'loading' && (['good', 'change', 'less'] as const).map((field, i) => <div className="field" key={field}>
          <span className="label">{Y[field]}</span><Sk h="100%" i={i} className="sk-soft" style={{ minHeight: 72 }} />
        </div>)}
        {value && (['good', 'change', 'less'] as const).map(field => <div className="field" key={field}>
          <label htmlFor={`year-${field}`}>{Y[field]}</label>
          <ProseArea className="input" id={`year-${field}`} rows={2} value={value[field] ?? ''} placeholder={Y.cues[field]}
            onChange={event => update(doc => ({ ...doc, [field]: event.target.value }))}/>
        </div>)}
      </section>
    </div>
    {intentionOpen && value && <IntentionDialog value={value.intention ?? ''} onClose={() => setIntentionOpen(false)}
      onSave={text => update(doc => ({ ...doc, intention: text || undefined }))}/>}
    {checkin && <CheckinDialog quarter={checkin} goals={unsettled(quarters.docs?.get(`quarter:${checkin}`) ?? emptyQuarter())}
      onClose={() => setCheckin(null)}/>}
  </div>;
}
