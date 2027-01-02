import { CardHead } from "./CardHead";
import { dueIn, emptyBillsDoc, type BillsDoc } from "../../lib/bills";
import { addDays, addMonths, clock, fmtDay, monthOf } from "../../lib/dates";
import { assessmentsBetween, emptyGrades, examsRepresentedByAssessments, gradeCourseHref, type GradesDoc } from "../../lib/grades";
import { activeColumn, emptyMonth, featureOn, type MonthDoc } from "../../lib/model";
import { onLinkClick } from "../../lib/router";
import { useDoc } from "../../lib/useDoc";
import { eventUid, useCalendar, type CalEvent } from "../../lib/calendar";
import { nextCountdownDate } from "../../lib/countdown";
import { RoundAction } from "./RoundAction";
import type { OverviewData } from "./data";
import type { HomeOptions } from "../../lib/homeLayout";
import { AHEAD_DAYS, hidden, pick } from "./options";
export function Ahead(data: OverviewData) {
  return featureOn(data.settings, "grades") ? <AheadWithGrades data={data} /> : <AheadWithFeatures {...data} />;
}

type AheadData = OverviewData & { grades?: GradesDoc | null; options?: HomeOptions };

function AheadWithGrades({ data }: { data: OverviewData }) {
  const { value } = useDoc("courses", emptyGrades);
  return <AheadWithFeatures {...data} grades={value} />;
}

function AheadWithFeatures(data: AheadData) {
  return featureOn(data.settings, "bills") ? <AheadWithBills data={data} /> : <AheadCalendar {...data} />;
}

function AheadWithBills({ data }: { data: AheadData }) {
  const { value } = useDoc<BillsDoc>("bills", () => emptyBillsDoc(data.T.locale));
  return <AheadCalendar {...data} bills={value} />;
}

function AheadCalendar({ settings, t, B, monday, upcoming, T, bills, grades, options }: AheadData & { bills?: BillsDoc | null }) {
  // the card's options: how far ahead (whole weeks) and which kinds of dates it shows
  const span = pick(options, 'days', AHEAD_DAYS, 14);
  const off = hidden(options);
  const shows = (source: string) => !off.includes(source);
  const link = (href: string, text: string) => (
    <a className="b-act" href={href} onClick={onLinkClick}><span>{text}</span><b aria-hidden="true">›</b></a>
  );
  const blocks = (d: string) => {
    const doc = upcoming?.get(`day:${d}`);
    return doc?.columns.length ? [...activeColumn(doc).blocks].sort((a, b) => a.start - b.start) : [];
  };
  const tomorrow = blocks(addDays(t, 1));
  const longTerm = featureOn(settings, 'longTerm');
  const { value: m0 } = useDoc<MonthDoc>(`month:${monthOf(t)}`, emptyMonth);
  const { value: m1 } = useDoc<MonthDoc>(
    `month:${addMonths(monthOf(t), 1)}`,
    emptyMonth,
  );
  const through = addDays(t, span);
  // whole-day events of the calendars (holidays, exam weeks), on every day they last; one still running today keeps
  // its days earlier this week too
  const linked = useCalendar(monday, through, shows("dates"));
  const wholeDay = (d: string) => (linked?.days[d] ?? []).filter((e) => e.allDay && !e.declined);
  const linkedId = (e: CalEvent) => `v${e.cal}:${eventUid(e)}`;
  const lasts = (e: CalEvent, d: string) => wholeDay(d).some((x) => linkedId(x) === linkedId(e));
  const running = (e: CalEvent, d: string) => {
    while (d < t) { d = addDays(d, 1); if (!lasts(e, d)) return false; }
    return true;
  };
  const format = bills && new Intl.NumberFormat(T.locale, { style: "currency", currency: bills.currency }).format;
  const exams = featureOn(settings, "exams") && shows("exams") ? settings.exams ?? [] : [];
  const assessments = shows("grades") ? assessmentsBetween(grades ?? null, t, through) : [];
  const represented = examsRepresentedByAssessments(assessments, exams);
  const alreadyRepresented = (date: string, name: string) => represented.some(exam => exam.date === date && exam.name === name);
  const entries: { id: string; date: string; text: string; href: string; hint?: string; assessment?: boolean; /** a later day of an event that began before */ continued?: boolean; running?: boolean }[] = [
    ...assessments.map(({ course, part, date }) => ({
      id: `grade:${course.id}:${part.id}`,
      date,
      text: `${course.name.trim() || T.grades.untitled} · ${part.name.trim() || T.grades.partName}`,
      href: gradeCourseHref(course.id),
      assessment: true,
    })),
    ...exams.filter(exam => !represented.includes(exam)).map((x) => ({
      id: `e${x.id}`,
      date: x.date,
      text: x.name,
      href: longTerm ? `/month/${monthOf(x.date)}` : `/day/${x.date}`,
    })),
    ...(shows("dates") ? [...(m0?.dates ?? []), ...(m1?.dates ?? [])] : []).filter(x => !alreadyRepresented(x.date, x.text)).map((x) => ({
      ...x,
      href: longTerm ? `/month/${monthOf(x.date)}` : `/day/${x.date}`,
    })),
    ...Object.keys(linked?.days ?? {}).flatMap((date) => wholeDay(date).filter((e) => running(e, date)).map((e) => ({
      id: `${linkedId(e)}:${date}`, date, text: e.title, href: `/day/${date}`, continued: lasts(e, addDays(date, -1)), running: true,
    }))).filter((x) => !alreadyRepresented(x.date, x.text)),
    ...(featureOn(settings, "countdown") && shows("countdown")
      ? (settings.countdowns ?? [])
      : []
    ).map((x) => ({
      id: `c${x.id}`,
      date: nextCountdownDate(x, t),
      text: x.name,
      href: "/countdown",
    })).filter(x => !alreadyRepresented(x.date, x.text)),
    ...(bills && shows("bills") ? dueIn(bills.items, t, through) : []).map(({ bill, date }) => ({
      id: `bill:${bill.id}:${date}`,
      date,
      text: bill.name,
      href: "/bills",
      hint: format ? `${bill.name} · ${format(bill.amount)}` : bill.name,
    })),
  ];
  const ahead = entries
    .filter(
      (x, i, all) =>
        x.assessment || all.findIndex((y) => y.date === x.date && y.text === x.text) === i,
    )
    .filter((x) => (x.date >= t || x.running) && x.date <= through)
    // what happens on the day itself comes before an event that only goes on
    .sort((a, b) => a.date.localeCompare(b.date) || Number(!!a.continued) - Number(!!b.continued));
  // empty only once both months have loaded, so the empty state does not flash while they arrive
  const empty = !ahead.length && m0 != null && m1 != null && bills !== null && grades !== null;
  const calendar = Array.from({ length: span }, (_, i) => addDays(monday, i));
  const outside = ahead.filter((x) => x.date > calendar[calendar.length - 1] && !x.continued);
  return (
    <section className={`panel b-ahead${empty && longTerm ? " is-empty" : ""}`}>
      <CardHead title={<>{span === 14 ? B.ahead : B.aheadDays(span)}</>} aside={longTerm && outside.length > 2 ? link(`/month/${monthOf(t)}`, B.aheadMore(outside.length - 2)) : undefined} />
      <div className="b-ahead-range">{fmtDay(monday, { month: "short", day: "numeric" })} – {fmtDay(addDays(monday, span - 1), { month: "short", day: "numeric" })}</div>
      <div className="b-ahead-cal">
      <div className="b-calendar" style={span === 14 ? undefined : { "--ahead-weeks": span / 7 } as React.CSSProperties}>
        {calendar.slice(0, 7).map((d) => (
          <small key={`h${d}`}>{fmtDay(d, { weekday: "narrow" })}</small>
        ))}
        {calendar.map((d) => {
          const events = ahead.filter((x) => x.date === d);
          const planned = blocks(d);
          const hint = [B.aheadBlocks(planned.length), ...events.map((x) => x.hint ?? x.text)].join(" · ");
          return (
            <a
              key={d}
              href={events[0]?.assessment ? events[0].href : `/day/${d}`}
              onClick={onLinkClick}
              // what the cell shows first (day number, first event), then the full date and the details (WCAG 2.5.3)
              aria-label={`${Number(d.slice(-2))}${events.length ? ` ${events[0].text}${events.length > 1 ? ` ${B.aheadExtra(events.length - 1)}` : ""}` : ""} · ${fmtDay(d, { weekday: "long", month: "long", day: "numeric" })} · ${hint}`}
              title={hint}
              className={[d === t ? "today" : d < t ? "past" : "", [0, 6].includes(new Date(`${d}T12:00:00`).getDay()) ? "weekend" : "", events[0]?.assessment ? "b-ahead-assessment" : ""].filter(Boolean).join(" ")}
            >
              <span className="b-ahead-day">{Number(d.slice(-2))}</span>{" "}
              {events.length > 0 && <>
                <i className="on" aria-hidden="true" />
                <div className="b-ahead-event" aria-hidden="true"><span>{events[0].text}</span>{events.length > 1 && <small>{B.aheadExtra(events.length - 1)}</small>}</div>
              </>}
              {planned.length > 0 && <em aria-hidden="true" style={{ width: `${Math.min(planned.length / 8, 1) * 70}%` }} />}
            </a>
          );
        })}
      </div>
      {/* nothing coming up: the calendar stays readable behind one round action */}
      {empty && longTerm && <div className="b-ahead-over"><RoundAction href={`/month/${monthOf(t)}`} layout="stack" title={B.aheadAddShort} hint={B.aheadHint} /></div>}
      </div>
      {tomorrow.length > 0 && <a className="b-ahead-tomorrow b-act" href={`/day/${addDays(t, 1)}`} onClick={onLinkClick}><span>{B.aheadTomorrow(clock(tomorrow[0].start), tomorrow.length)}</span><b aria-hidden="true">›</b></a>}
      {outside.length > 0 && <div className="b-events">
        {outside.slice(0, 2).map((x) => (
          <a key={x.id} href={x.href} onClick={onLinkClick} title={x.hint ?? x.text}>
            <time dateTime={x.date}>{fmtDay(x.date, { weekday: "short", day: "numeric" })}</time>
            <span>{x.text}</span>
            <small>{B.aheadWhen(Math.round((Date.parse(x.date) - Date.parse(t)) / 86400000))}</small>
          </a>
        ))}
      </div>}
    </section>
  );
}
