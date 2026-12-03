import { useRef, type CSSProperties } from 'react';
import { ProseArea } from '../components/ProseArea';
import { DocNotice, SaveStamp } from '../components/Common';
import { IconLeft, IconRight } from '../components/Icons';
import { useT } from '../lib/i18n';
import { useDoc, useRange } from '../lib/useDoc';
import { onLinkClick } from '../lib/router';
import type { DayDoc, QuarterDoc } from '../lib/model';
import { dayFocus } from '../lib/focus';
import { useSettings } from '../App';
import { duration, today } from '../lib/dates';
import { yearDays, heatLevel, longestStreak } from '../lib/year';
import { useWholeRows } from './useWholeRows';
import './Year.css';

interface YearDoc { good: string; change: string }

const emptyYear = (): YearDoc => ({ good: '', change: '' });
const utcDate = (day: string) => new Date(day + 'T12:00:00Z');

export function Year({ id }: { id: string }) {
  const T = useT(), Y = T.year;
  const { settings } = useSettings();
  const { value, update, status, error, retry } = useDoc<YearDoc>(`year:${id}`, emptyYear);
  const daily = useRange<DayDoc>(`day:${id}-01-01`, `day:${id}-12-31`);
  const quarters = useRange<QuarterDoc>(`quarter:${id}-Q1`, `quarter:${id}-Q4`);
  const reviewPanel = useRef<HTMLElement>(null);
  const quartersPanel = useRef<HTMLDivElement>(null);
  useWholeRows(reviewPanel, '.field');
  useWholeRows(quartersPanel, '.year-quarter-head, li');
  const date = today();
  const weekStart = settings.weekStart ?? 1;
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(T.locale, { ...options, timeZone: 'UTC' });
  const longMonth = format({ month: 'long', year: 'numeric' });
  const fullDate = format({ dateStyle: 'long' });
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
  const minutes = yearDays(Number(id)).map(day => {
    const doc = daily.docs?.get(`day:${day}`);
    const amount = doc ? dayFocus(doc, settings).minutes : 0;
    const month = months[Number(day.slice(5, 7)) - 1];
    month.days.push({ date: day, minutes: amount });
    month.minutes += amount;
    return amount;
  });
  const calendar = months.map(month => {
    const first = utcDate(month.key + '-01');
    const offset = (first.getUTCDay() - weekStart + 7) % 7;
    return { ...month, first, offset, weeks: Math.ceil((offset + month.days.length) / 7) };
  });
  const weekColumns = calendar.reduce((count, month) => count + month.weeks, 0);
  const peak = Math.max(1, ...calendar.map(month => month.minutes));

  const topics = new Map<string, number>();
  daily.docs?.forEach(doc => doc.focus?.sessions?.forEach(session => {
    const name = session.subject || session.label;
    if (name) topics.set(name, (topics.get(name) ?? 0) + session.minutes);
  }));
  const top = [...topics].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const deep = duration(minutes.reduce((total, amount) => total + amount, 0));
  const shutdowns = [...(daily.docs?.values() ?? [])].filter(doc => doc.shutdown?.done).length;
  const stats = [
    [Y.heat, deep],
    [Y.days, minutes.filter(amount => amount > 0).length],
    [Y.streak, longestStreak(minutes)],
    [Y.shutdowns, shutdowns],
  ];
  const quarterRows = [1, 2, 3, 4].map(number => {
    const key = `${id}-Q${number}`;
    const goals = quarters.docs?.get(`quarter:${key}`)?.goals ?? [];
    return { key, number, goals, done: goals.filter(goal => goal.done).length };
  });
  const goals = quarterRows.reduce((count, row) => count + row.goals.length, 0);
  const done = quarterRows.reduce((count, row) => count + row.done, 0);
  const currentQuarter = `${date.slice(0, 4)}-Q${Math.ceil(Number(date.slice(5, 7)) / 3)}`;
  const cellState = (day: string, amount: number) =>
    `heat-${heatLevel(amount)}${day > date ? ' year-future' : ''}${day === date ? ' year-today' : ''}`;

  return <div className="year-screen">
    <div className="title-row">
      <div>
        <h1>{Y.title} {id}</h1>
        <p className="sub">{daily.docs && quarters.docs ? T.monthFinding(done, goals, shutdowns, deep) : '\u00a0'}</p>
      </div>
      <div className="title-actions">
        <SaveStamp status={status}/>
        <div className="stepper">
          <a className="btn icon" aria-label={Y.prev} href={`/year/${Number(id) - 1}`} onClick={onLinkClick}><IconLeft/></a>
          <a className="btn" href={`/year/${date.slice(0, 4)}`} onClick={onLinkClick}>{Y.current}</a>
          <a className="btn icon" aria-label={Y.next} href={`/year/${Number(id) + 1}`} onClick={onLinkClick}><IconRight/></a>
        </div>
      </div>
    </div>
    <DocNotice status={status} error={error} retry={retry}/>
    <DocNotice status={daily.error || quarters.error ? 'error' : 'saved'} error={daily.error || quarters.error}
      retry={() => { daily.retry(); quarters.retry(); }}/>
    <div className="grid year-view">
      <section className="panel span-12 year-calendar">
        <h2>{Y.heat}</h2>
        <div className="year-scroll" style={{ '--year-weeks': weekColumns } as CSSProperties}>
          <div className="year-heat">
            <div className="year-weekdays" aria-hidden="true">
              {weekdays.map((day, index) => <span key={index}>{index % 2 === 0 && index < 6 ? shortWeekday.format(day) : ''}</span>)}
            </div>
            {calendar.map(month => <div className="year-heat-month" key={month.key} data-month={month.key}>
              <span className="year-month-label">{month.label}</span>
              <div className="year-heat-days" style={{ gridTemplateColumns: `repeat(${month.weeks}, var(--year-cell))` }}>
                {month.days.map((day, index) => {
                  const label = `${fullDate.format(utcDate(day.date))} · ${duration(day.minutes)}${day.date > date ? ` · ${Y.future}` : ''}`;
                  return <a key={day.date} className={`year-cell ${cellState(day.date, day.minutes)}`}
                    style={index === 0 ? { gridRowStart: month.offset + 1 } : undefined}
                    href={`/day/${day.date}`} onClick={onLinkClick} title={label} aria-label={label}
                    aria-current={day.date === date ? 'date' : undefined} data-date={day.date} data-minutes={day.minutes}/>;
                })}
              </div>
            </div>)}
          </div>
        </div>
        <div className="year-mobile-months">
          {calendar.map(month => <a className="year-mobile-month" key={month.key} href={`/month/${month.key}`} onClick={onLinkClick}>
            <strong>{longMonth.format(month.first)}</strong>
            <span className="year-mobile-days" aria-hidden="true">
              {weekdays.map((day, index) => <span className="year-mini-weekday" key={index}>{narrowWeekday.format(day)}</span>)}
              {month.days.map((day, index) => <span key={day.date}
                style={index === 0 ? { gridColumnStart: month.offset + 1 } : undefined}
                className={`year-mini ${cellState(day.date, day.minutes)}`}>{index + 1}</span>)}
            </span>
          </a>)}
        </div>
        <div className="year-legend">
          {Y.legend.map((label, index) => <span key={label}><i className={`year-swatch heat-${index}`} aria-hidden="true"/>{label}</span>)}
          <span><i className="year-swatch year-future" aria-hidden="true"/>{Y.future}</span>
        </div>
      </section>
      <section className="panel year-summary" aria-label={Y.heat}>
        <dl className="year-stats">
          {stats.map(([label, amount]) => <div key={label}><dt className="meta">{label}</dt><dd className="num">{amount}</dd></div>)}
        </dl>
        <div className="year-chart">
          <h2>{Y.monthly}</h2>
          <div className="year-bars">
            {calendar.map(month => {
              const label = `${longMonth.format(month.first)} · ${duration(month.minutes)}`;
              return <div key={month.key} className="year-bar" role="img" aria-label={label} title={label} data-minutes={month.minutes}>
                <span aria-hidden="true"><i style={{ height: `${month.minutes / peak * 100}%` }}/></span>
                {month.label}
              </div>;
            })}
          </div>
        </div>
        {top.length > 0 && <div className="year-top">
          <h2>{Y.top}</h2>
          <ul>{top.map(([name, amount]) => <li key={name}>
            <span>{name}</span><span className="meta num">{duration(amount)}</span>
          </li>)}</ul>
        </div>}
      </section>
      <div className="year-quarters" ref={quartersPanel}>
        {quarterRows.map(({ key, number, goals, done }) => <section className="year-quarter" key={key}>
          <div className="year-quarter-head">
            <h2><a href={`/quarter/${key}`} onClick={onLinkClick} aria-current={key === currentQuarter ? 'date' : undefined}>
              {T.quarterTitle(String(number), id)}
            </a></h2>
            <p className="meta">{goals.length ? Y.progress(done, goals.length) : <>{Y.noGoals}{' '}
              <a className="year-quarter-plan" href={`/quarter/${key}`} onClick={onLinkClick}>{Y.plan}</a>
            </>}</p>
          </div>
          <ul>{goals.map(goal => <li key={goal.id}>
            <span className="check year-goal-mark" data-done={goal.done || undefined} aria-hidden="true"/>
            <span>{goal.text}</span>
            <span className="sr-only">{Y.progress(Number(goal.done), 1)}</span>
          </li>)}</ul>
        </section>)}
      </div>
      <section className="panel year-notes" ref={reviewPanel}>
        <h2>{Y.review}</h2>
        {value && (['good', 'change'] as const).map(field => <div className="field" key={field}>
          <label htmlFor={`year-${field}`}>{Y[field]}</label>
          <ProseArea className="input" id={`year-${field}`} rows={2} value={value[field]}
            onChange={event => update(doc => ({ ...doc, [field]: event.target.value }))}/>
        </div>)}
      </section>
    </div>
  </div>;
}
