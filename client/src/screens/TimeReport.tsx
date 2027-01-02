import { SkBars, SkCard, SkRows, SkStats } from '../components/Skeleton';
import { useEffect, useState } from 'react';
import { useSettings } from '../App';
import { FirstUse } from '../components/FirstUse';
import { TimeSample } from '../components/firstUseSamples';
import { Chart, themeColor } from '../components/Chart';
import { Segmented } from '../components/Segmented';
import { addDays, addMonths, duration, monthOf, monthRange, nowMinutes, rangeLabel, shortDate, today, weekOf, weekStart } from '../lib/dates';
import { downloadText } from '../lib/export';
import { useT } from '../lib/i18n';
import type { DayDoc } from '../lib/model';
import { onLinkClick } from '../lib/router';
import { aggregate, csv, groupLabels, type ReportNow, type ReportRange } from '../lib/timeReport';
import { useRange } from '../lib/useDoc';
import '../styles/time-report.css';

const periods = ['thisWeek', 'lastWeek', 'thisMonth', 'lastMonth', 'custom'] as const;
type Period = typeof periods[number];

const readNow = () => ({ day: today(), minutes: nowMinutes() });
const exportTime = (m: number) => [Math.floor(m / 60), m % 60].map((n) => String(n).padStart(2, '0')).join(':');

function queryRange(): ReportRange | null {
  const params = new URLSearchParams(location.search);
  const from = params.get('from'), to = params.get('to');
  const isoDay = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value ? +date : NaN;
  };
  if (!from || !to) return null;
  const span = (isoDay(to) - isoDay(from)) / 86_400_000;
  return span >= 0 && span <= 400 ? { from, to } : null;
}

export function TimeReport() {
  const T = useT();
  const W = T.timeReport;
  const { settings } = useSettings();
  const [initialRange] = useState(queryRange);
  const [period, setPeriod] = useState<Period>(initialRange ? 'custom' : 'thisWeek');
  const [now, setNow] = useState(readNow);
  const start = weekStart(weekOf(now.day, settings.weekStart), settings.weekStart);
  const [custom, setCustom] = useState<ReportRange>(initialRange ?? { from: start, to: now.day });

  useEffect(() => {
    const update = () => setNow((old) => {
      const value = readNow();
      return old.day === value.day && old.minutes === value.minutes ? old : value;
    });
    const id = window.setInterval(update, 5_000);
    window.addEventListener('focus', update);
    return () => { window.clearInterval(id); window.removeEventListener('focus', update); };
  }, []);

  const month = monthOf(now.day);
  const [monthFrom, monthTo] = monthRange(period === 'lastMonth' ? addMonths(month, -1) : month);
  const weekStartDate = period === 'lastWeek' ? addDays(start, -7) : start;
  const range = period === 'custom' ? custom : period === 'thisWeek' || period === 'lastWeek'
    ? { from: weekStartDate, to: addDays(weekStartDate, 6) }
    : { from: monthFrom, to: monthTo };
  const valid = Boolean(range.from && range.to && range.from <= range.to);

  return (
    <div className="time-report">
      <div className="title-row">
        <div>
          <h1>{W.title}</h1>
          {valid && <p className="sub">{rangeLabel(range.from, range.to)}</p>}
        </div>
      </div>
      <div className="tr-controls">
        <Segmented className="sm tr-segments" role="group" aria-label={T.period}>
          {periods.map((id) => (
            <button type="button" key={id} aria-pressed={id === period} onClick={() => setPeriod(id)}>{W[id]}</button>
          ))}
        </Segmented>
        <select className="input tr-period-select" aria-label={T.period} value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
          {periods.map((id) => <option key={id} value={id}>{W[id]}</option>)}
        </select>
        {period === 'custom' && <div className="tr-dates">
          <label>{W.from}<input className="input" type="date" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} /></label>
          <label>{W.to}<input className="input" type="date" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} /></label>
        </div>}
      </div>
      {valid ? <Report key={`${range.from}/${range.to}`} range={range} now={now} /> : <p className="empty" role="status">{W.invalidRange}</p>}
    </div>
  );
}

function Report({ range, now }: { range: ReportRange; now: ReportNow }) {
  const T = useT();
  const { docs, error, retry } = useRange<DayDoc>(`day:${range.from}`, `day:${range.to}`);
  if (error) return <div className="notice error">{T.couldntLoadDays} <button type="button" className="btn ghost sm" onClick={retry}>{T.retry}</button></div>;
  if (!docs) return <div className="sk-page"><span className="sr-only" role="status">{T.save.loading}</span><div className="panel"><SkStats n={3} /></div><div className="sk-pair">
    <SkCard><SkRows n={4} end /></SkCard><SkCard><SkRows n={4} end /></SkCard><SkCard><SkBars n={7} height={220} /></SkCard><SkCard><SkRows n={6} end /></SkCard></div></div>;
  return <ReportBody report={aggregate(docs, range, now)} range={range} day={now.day} />;
}

function ReportBody({ report, range, day }: { report: ReturnType<typeof aggregate>; range: ReportRange; day: string }) {
  const T = useT();
  const W = T.timeReport;
  const [project, setProject] = useState<string | null>(null);
  const percent = new Intl.NumberFormat(T.locale, { style: 'percent', maximumFractionDigits: 1 });
  // the same "3 h 30 m" the rest of the planner shows; decimal hours stay in the CSV for spreadsheets
  const fmt = (minutes: number) => duration(Math.round(minutes));
  const projectName = (subject: string) => subject || W.noProject;
  const projects = [...report.bySubject].sort(([, a], [, b]) => b.minutes - a.minutes);
  const selected = project !== null && report.bySubject.has(project) ? project : null;
  const labels = selected === null ? report.byLabel : groupLabels(report.rows.filter((row) => row.subject === selected));
  const labelTotal = selected === null ? report.total : report.bySubject.get(selected)!.minutes;
  const exportReport = () => {
    const rows = report.rows.map((r) => [r.date, exportTime(r.start), exportTime(r.end), r.minutes,
      (r.minutes / 60).toFixed(2), T.kinds[r.kind].name, projectName(r.subject), r.label, r.focusMinutes]);
    downloadText(`time-report-${range.from}-${range.to}.csv`, csv([W.csvColumns, ...rows]), 'text/csv;charset=utf-8');
  };
  return (
    <div className="tr-report">
      {(report.total > 0 || report.focusMinutes > 0) && <div className="panel tr-summary">
        <dl>
          <div><dt>{W.total}</dt><dd className="tr-total num" data-minutes={report.total}>{fmt(report.total)}</dd></div>
          <div><dt>{W.focus}</dt><dd className="num">{fmt(report.focusMinutes)}</dd></div>
          {report.plan && <div><dt>{W.plan}</dt>
            <dd className="num">{report.plan.difference === 0 ? duration(0) : (report.plan.difference > 0 ? '+' : '−') + duration(Math.round(Math.abs(report.plan.difference)))}</dd>
            <dd className="tr-plan-detail">{W.planDetail(fmt(report.plan.planned), fmt(report.plan.actual))}</dd>
          </div>}
        </dl>
        {report.total > 0 && <button type="button" className="btn sm" onClick={exportReport}>{W.export}</button>}
      </div>}
      {report.total === 0 ? <EmptyReport day={day} /> : <>
        <div className="tr-breakdowns">
          <section className="panel" aria-labelledby="tr-projects">
            <h2 id="tr-projects">{W.byProject}</h2>
            <ul className="tr-list">
              {projects.map(([name, entry]) => <li key={name}>
                <button type="button" aria-pressed={selected === name} aria-controls="tr-label-table" onClick={() => setProject(selected === name ? null : name)}>
                  <span>{projectName(name)}</span><span className="num">{fmt(entry.minutes)}</span>
                  <span className="tr-track" aria-hidden="true"><i style={{ width: `${entry.minutes / projects[0][1].minutes * 100}%` }} /></span>
                </button>
              </li>)}
            </ul>
          </section>
          <section className="panel" aria-labelledby="tr-kinds">
            <h2 id="tr-kinds">{W.byKind}</h2>
            <dl className="tr-kinds">
              {[...report.byKind].filter(([kind, minutes]) => kind !== 'overflow' || minutes > 0).map(([kind, minutes]) => (
                <div key={kind}><dt>{T.kinds[kind].name}</dt><dd className="num">{fmt(minutes)}</dd></div>
              ))}
            </dl>
          </section>
        </div>
        <DailyChart byDay={report.byDay} range={range} day={day} />
        <section className="panel" aria-labelledby="tr-labels">
          <header className="tr-label-heading">
            <h2 id="tr-labels">{W.byLabel}</h2>
            {selected !== null && <button type="button" className="btn ghost sm" onClick={() => setProject(null)}>{W.clearProject(projectName(selected))}</button>}
          </header>
          <table id="tr-label-table" className="tr-label-table" aria-labelledby="tr-labels" role="table">
            <thead role="rowgroup"><tr role="row">
              <th scope="col" role="columnheader">{W.label}</th><th scope="col" role="columnheader">{W.project}</th>
              <th scope="col" role="columnheader">{W.hours}</th><th scope="col" role="columnheader">{W.share}</th>
            </tr></thead>
            <tbody role="rowgroup">
              {labels.top.map((r) => <tr key={JSON.stringify([r.subject, r.label])} role="row">
                <td role="cell">{r.label.trim() ? r.label : W.noLabel}</td><td role="cell">{projectName(r.subject)}</td>
                <td role="cell" className="num">{fmt(r.minutes)}</td><td role="cell" className="num">{percent.format(r.minutes / labelTotal)}</td>
              </tr>)}
              {labels.other && <tr role="row">
                <td role="cell">{W.other}</td><td role="cell">{selected === null ? '—' : projectName(selected)}</td>
                <td role="cell" className="num">{fmt(labels.other.minutes)}</td><td role="cell" className="num">{percent.format(labels.other.minutes / labelTotal)}</td>
              </tr>}
            </tbody>
          </table>
        </section>
      </>}
    </div>
  );
}

/** A period without blocks: one line for someone who plans, the first-use page for someone who has not begun. */
function EmptyReport({ day }: { day: string }) {
  const T = useT(), W = T.timeReport;
  const { docs, error } = useRange<DayDoc>(`day:${addDays(day, -1100)}`, `day:${day}`);
  if (!docs && !error) return null;
  const begun = error || [...docs!.values()].some((doc) => doc?.columns?.some((column) => column.blocks.length));
  const plan = (className: string, label: string) => <a className={className} href={`/day/${day}`} onClick={onLinkClick}>{label}</a>;
  if (begun) return <div className="empty tr-empty"><p>{W.empty}</p>{plan('btn ghost sm', T.nav.today)}</div>;
  return <FirstUse title={T.firstUse.time.title} text={T.firstUse.time.text} sample={<TimeSample />}
    actions={plan('btn primary', T.firstUse.time.plan)} />;
}

function DailyChart({ byDay, range, day }: { byDay: ReadonlyMap<string, number>; range: ReportRange; day: string }) {
  const T = useT();
  const W = T.timeReport;
  const to = range.to < day ? range.to : day;
  const compact = addDays(range.from, 61) < to;
  const dates = compact ? [...byDay.keys()] : [];
  if (!compact) for (let date = range.from; date <= to; date = addDays(date, 1)) dates.push(date);
  const values = dates.map((date) => (byDay.get(date) ?? 0) / 60);
  const nf = new Intl.NumberFormat(T.locale, { maximumFractionDigits: 2 });
  return <section className="panel tr-days" aria-labelledby="tr-days">
    <h2 id="tr-days">{W.byDay}</h2>
    {compact && <p className="meta">{W.activeDays}</p>}
    <Chart label={W.byDay} deps={[dates.join(), values.join()]} draw={(el, C) => {
      const step = Math.ceil(dates.length / Math.max(1, Math.floor(el.clientWidth / 68)));
      C.bars(el, {
        labels: dates.map(shortDate), values, height: Math.max(164, el.clientHeight), colour: themeColor('--chart-1'),
        format: (value: number) => W.hoursValue(nf.format(value)),
        axisFormat: (value: number) => nf.format(value),
        xAt: dates.flatMap((_, i) => i % step === 0 ? [i] : []),
      });
    }} />
  </section>;
}
