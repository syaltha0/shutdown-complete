import { SkCard, SkRows, SkStats } from '../components/Skeleton';
import { useEffect, useRef, useState } from 'react';
import { useSettings } from '../App';
import { FirstUse } from '../components/FirstUse';
import { GradesSample } from '../components/firstUseSamples';
import { confirmAction } from '../components/ConfirmDialog';
import { Segmented } from '../components/Segmented';
import { shortDate, today } from '../lib/dates';
import {
  changeGradeScale, courseFromExam, emptyGrades, gradeCourseHref, gradeTotals, linkedAssessments,
  overallGrade, parseGradeNumber, projectedGrade, requiredGrade,
  type Course, type GradesDoc, type Part, type Scale,
} from '../lib/grades';
import { useT } from '../lib/i18n';
import { useDoc } from '../lib/useDoc';
import { useListMotion } from '../lib/motion';
import { featureOn, uid } from '../lib/model';
import type { Exam } from '../lib/exam';
import '../styles/grades.css';

const DISPLAY_PRECISION = 100;
const numberLimit = Number.MAX_SAFE_INTEGER;

function DecimalInput({ value, label, max, min = 0, autoFocus, onCommit }: {
  value?: number;
  label: string;
  max: number;
  min?: number;
  autoFocus?: boolean;
  onCommit: (value: number | undefined) => void;
}) {
  const { locale } = useT();
  const [draft, setDraft] = useState<string | null>(null);
  return <input
    className="input"
    type="text"
    inputMode="decimal"
    aria-label={label}
    autoFocus={autoFocus}
    value={draft ?? (value == null ? '' : new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 12 }).format(value))}
    onChange={event => setDraft(event.target.value)}
    onBlur={() => {
      if (draft !== null) {
        const parsed = parseGradeNumber(draft, max, min);
        if (!draft.trim() || parsed != null) onCommit(parsed);
      }
      setDraft(null);
    }}
    onKeyDown={event => {
      if (event.key === 'Enter') event.currentTarget.blur();
      if (event.key === 'Escape') setDraft(null);
    }}
  />;
}

function Projection({ totals, max, format }: {
  totals: ReturnType<typeof gradeTotals>;
  max: number;
  format: (value?: number) => string;
}) {
  const W = useT().grades;
  const [score, setScore] = useState<number>();
  return <div className="grades-projection">
    <label className="grades-field">
      <span>{W.assumedScore}</span>
      <DecimalInput label={W.assumedScore} value={score} max={max} onCommit={setScore} />
    </label>
    {score != null && <p aria-live="polite">{W.projected(format(projectedGrade(totals, score)))}</p>}
  </div>;
}

function GradeCard({ course, scale, open, focusName, focusPart, linked, toggle, onEdit, onArchive, onDelete, format }: {
  course: Course;
  scale: Scale;
  open: boolean;
  focusName: boolean;
  focusPart?: string;
  linked: boolean;
  toggle: () => void;
  onEdit: (edit: (item: Course) => Course) => void;
  onArchive: () => void;
  onDelete: () => void;
  format: (value?: number) => string;
}) {
  const W = useT().grades;
  const [newPart, setNewPart] = useState<string>();
  const parts = useRef<HTMLDivElement>(null);
  const animateParts = useListMotion(parts, open ? course.parts.map(part => part.id) : undefined);
  const totals = gradeTotals(course.parts);
  const { average, scored, remaining, total } = totals;
  const weight = Math.min(100, scored);
  const need = course.target == null ? null : requiredGrade(totals, course.target, scale.max);
  const targetNote = need?.status === 'needed'
    ? W.needed(format(Math.min(scale.max, Math.ceil((need.score - 1e-10) * DISPLAY_PRECISION) / DISPLAY_PRECISION)))
    : need && W[need.status];
  const patchCourse = (patch: Partial<Course>) => onEdit(item => ({ ...item, ...patch }));
  const patchPart = (id: string, patch: Partial<Part>) => onEdit(item => ({
    ...item, parts: item.parts.map(part => part.id === id ? { ...part, ...patch } : part),
  }));
  const addPart = () => {
    const id = uid();
    setNewPart(id);
    onEdit(item => ({ ...item, parts: [...item.parts, { id, name: '', weight: 0 }] }));
  };
  const detailId = `grade-course-${course.id}`;
  const cardRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!linked || focusPart) return;
    const frame = requestAnimationFrame(() => cardRef.current?.scrollIntoView({ block: 'nearest' }));
    return () => cancelAnimationFrame(frame);
  }, [linked, focusPart]);

  return <article ref={cardRef} className="panel grades-course">
    <h2>
      <button className="grades-disclosure" type="button" onClick={toggle} aria-expanded={open} aria-controls={detailId}>
        <span className="grades-course-name">{course.name.trim() || W.untitled}</span>
        <span className="grades-course-result"><small>{W.current}</small><strong>{format(average)}</strong></span>
        <span className="grades-chevron" aria-hidden="true" />
      </button>
    </h2>
    <div className="grades-course-meta">
      <div className="grades-progress">
        <progress className="sr-only" value={weight} max={100} aria-label={W.completedWeight} />
        <i aria-hidden="true" style={{ width: `${weight}%` }} />
      </div>
      <p className="grades-progress-label">{W.completed(format(scored))}</p>
      {course.target != null && <p className="grades-target">
        <strong>{W.targetValue(format(course.target))}</strong><span>{targetNote}</span>
      </p>}
      {course.parts.length > 0 && Math.abs(total - 100) > 1e-7 && <p className="grades-weight-warning">{W.weightWarning(format(total))}</p>}
    </div>
    <div id={detailId} hidden={!open}>
      {open && <div className="grades-editor m-list" ref={parts}>
        <div className="grades-fields">
          <label className="grades-field">
            <span>{W.courseName}</span>
            <input className="input" value={course.name} autoFocus={focusName}
              onChange={event => patchCourse({ name: event.target.value })} />
          </label>
          <label className="grades-field">
            <span>{W.target}</span>
            <DecimalInput label={W.target} value={course.target} max={scale.max} onCommit={target => patchCourse({ target })} />
          </label>
          <label className="grades-field">
            <span>{W.credits}</span>
            <DecimalInput label={W.credits} value={course.credits} max={numberLimit} onCommit={credits => patchCourse({ credits })} />
          </label>
        </div>

        {course.parts.length > 0 && <div className="grades-parts">
          <div className="grades-part grades-part-head" aria-hidden="true">
            <span>{W.partName}</span><span>{W.weight}</span><span>{W.score}</span><span>{W.date}</span>
          </div>
          {course.parts.map((part, index) => {
            const label = (field: string) => W.partField(field, index + 1);
            return <div className="grades-part" key={part.id} data-motion-row={part.id} role="group" aria-label={W.partGroup(index + 1)}>
              <label className="grades-field grades-part-name">
                <span>{W.partName}</span>
                <input className="input" aria-label={label(W.partName)} value={part.name}
                  autoFocus={part.id === newPart} onChange={event => patchPart(part.id, { name: event.target.value })} />
              </label>
              <label className="grades-field">
                <span>{W.weight}</span>
                <DecimalInput label={label(W.weight)} value={part.weight} max={100}
                  onCommit={weight => patchPart(part.id, { weight: weight ?? 0 })} />
              </label>
              <label className="grades-field">
                <span>{W.score}</span>
                <DecimalInput label={label(W.score)} value={part.score} max={scale.max}
                  autoFocus={part.id === focusPart}
                  onCommit={score => patchPart(part.id, { score })} />
              </label>
              <label className="grades-field grades-part-date">
                <span>{W.date}</span>
                <input className="input" type="date" aria-label={label(W.date)} value={part.date ?? ''}
                  onChange={event => patchPart(part.id, { date: event.target.value || undefined })} />
              </label>
              <button className="btn ghost sm grades-remove" type="button" aria-label={label(W.removePart)}
                onClick={() => {
                  animateParts(part.id);
                  onEdit(item => ({ ...item, parts: item.parts.filter(p => p.id !== part.id) }));
                }}>
                <span aria-hidden="true">×</span>
              </button>
            </div>;
          })}
        </div>}
        <button className="btn sm grades-add-part" type="button" onClick={addPart}>{W.addPart}</button>
        {remaining > 0 && <Projection key={scale.max} totals={totals} max={scale.max} format={format} />}
        <div className="grades-actions">
          <button className="btn ghost sm" type="button" onClick={onArchive}>{course.archived ? W.unarchive : W.archive}</button>
          <button className="btn ghost sm" type="button" onClick={onDelete}>{W.delete}</button>
        </div>
      </div>}
    </div>
  </article>;
}

export function Grades() {
  const T = useT(), W = T.grades;
  const { settings } = useSettings();
  const { value, update, status, retry } = useDoc<GradesDoc>('courses', emptyGrades);
  const [target] = useState(() => new URLSearchParams(location.search));
  const linkedCourse = target.get('course');
  const [open, setOpen] = useState(linkedCourse ?? undefined);
  const [newCourse, setNewCourse] = useState<string>();
  const addButton = useRef<HTMLButtonElement>(null);
  // one decimal on a 0-100 scale, two on a 4.0 one, the same everywhere on the page
  const formatter = new Intl.NumberFormat(T.locale, { maximumFractionDigits: value?.scale?.kind === 'gpa4' ? 2 : 1 });
  const format = (number?: number) => number == null ? W.noGrade : formatter.format(number);

  const percent = new Intl.NumberFormat(T.locale, { style: 'percent' });

  const active = value?.courses.filter(course => !course.archived) ?? [];
  const archived = value?.courses.filter(course => course.archived) ?? [];
  const date = today();
  const next = active.flatMap(course => course.parts)
    .map(part => part.score == null && part.date && part.date >= date ? part.date : '')
    .filter(Boolean).sort()[0];
  const subjects = [...new Set([...(settings.exams ?? []).map(exam => exam.subject), ...(settings.subjects ?? [])]
    .map(name => name.trim()).filter(Boolean))];
  const exams = featureOn(settings, 'exams') ? settings.exams ?? [] : [];
  const examLinks = linkedAssessments(value?.courses ?? []);

  const makeCourse = (name: string): Course => ({ id: uid(), name, parts: [] });
  const add = (parts: Course['parts'] = []) => {
    const course = { ...makeCourse(''), parts };
    setOpen(course.id);
    setNewCourse(course.id);
    void update(doc => ({ ...doc, courses: [...doc.courses, course] }));
  };
  const addExam = (exam: Exam) => {
    const course = courseFromExam(exam, uid(), uid());
    setOpen(course.id);
    setNewCourse(undefined);
    void update(doc => linkedAssessments(doc.courses).has(exam.id) ? doc : {
      ...doc, courses: [...doc.courses, course],
    });
  };
  const edit = (id: string, change: (course: Course) => Course) => {
    void update(doc => ({ ...doc, courses: doc.courses.map(course => course.id === id ? change(course) : course) }));
  };
  const scale = value?.scale;
  const card = (course: Course) => scale && <GradeCard
    key={course.id} course={course} scale={scale} open={open === course.id} focusName={newCourse === course.id}
    linked={linkedCourse === course.id} focusPart={linkedCourse === course.id ? target.get('part') ?? undefined : undefined}
    toggle={() => { setOpen(open === course.id ? undefined : course.id); setNewCourse(undefined); }}
    onEdit={change => edit(course.id, change)} format={format}
    onArchive={() => {
      setOpen(undefined);
      edit(course.id, item => ({ ...item, archived: !item.archived }));
      addButton.current?.focus();
    }}
    onDelete={async () => {
      if (await confirmAction(W.deleteQuestion, W.deleteMessage(course.name.trim() || W.untitled), W.deleteConfirm, T.cancel, true)) {
        await update(doc => ({ ...doc, courses: doc.courses.filter(item => item.id !== course.id) }));
        addButton.current?.focus();
      }
    }}
  />;

  return <div className="grades-page">
    <div className="title-row grades-title">
      <h1>{W.title}</h1>
      {value && <button ref={addButton} className="btn sm" type="button" onClick={() => add()}>{W.addCourse}</button>}
    </div>
    {status === 'error' && <div className="notice error" role="status">
      {value ? T.save.error : W.loadError} <button className="btn ghost sm" type="button" onClick={retry}>{T.retry}</button>
    </div>}
    {status === 'loading' && <div className="sk-page"><span className="sr-only" role="status">{T.save.loading}</span><div className="panel"><SkStats n={3} /></div><SkCard><SkRows n={5} two end /></SkCard></div>}
    {value && scale && <>
      {value.courses.length > 0 && <dl className="panel grades-summary">
        <div className="grades-overall"><dt>{W.overall}</dt><dd>{format(overallGrade(active))}</dd></div>
        <div><dt>{W.courses}</dt><dd>{format(active.length)}</dd></div>
        {next && <div><dt>{W.next}</dt><dd><time dateTime={next}>{shortDate(next)}</time></dd></div>}
      </dl>}
      <div className="grades-scale">
        <span>{W.scale}</span>
        <Segmented className="sm" role="group" aria-label={W.scale}>
          {(['percent', 'gpa4', 'custom'] as const).map(kind => <button type="button" key={kind}
            aria-pressed={scale.kind === kind} onClick={() => {
              const max = kind === 'percent' ? 100 : kind === 'gpa4' ? 4 : scale.max;
              void update(doc => changeGradeScale(doc, kind, max));
            }}>{W[kind]}</button>)}
        </Segmented>
        {scale.kind === 'custom' && <label className="grades-scale-max">
          <span>{W.scaleMax}</span>
          <DecimalInput label={W.scaleMax} value={scale.max} min={0.01} max={numberLimit}
            onCommit={max => { if (max != null) void update(doc => changeGradeScale(doc, 'custom', max)); }} />
        </label>}
      </div>
      {exams.length > 0 && <details className="grades-exams">
        <summary className="btn ghost sm">{W.addFromExams}</summary>
        <ul>
          {exams.map(exam => {
            const link = examLinks.get(exam.id);
            return <li key={exam.id}>
              <span>{exam.name}<small><time dateTime={exam.date}>{shortDate(exam.date)}</time></small></span>
              {link
                ? <a className="btn ghost sm" href={gradeCourseHref(link.course.id)} aria-label={W.linkedExam(exam.name)}>
                    {link.course.name.trim() || W.untitled}<span aria-hidden="true"> ›</span>
                  </a>
                : <button className="btn ghost sm" type="button" aria-label={W.importExam(exam.name)}
                    onClick={() => addExam(exam)}>{W.addCourse}</button>}
            </li>;
          })}
        </ul>
      </details>}
      {active.length > 0 ? <div className="grades-list">{active.map(card)}</div> : archived.length > 0 ? <div className="empty grades-empty">
        <p>{W.empty}</p>
        <div><button className="btn sm" type="button" onClick={() => add()}>{W.addCourse}</button></div>
      </div> : <FirstUse title={T.firstUse.grades.title} text={W.empty}
        starters={T.firstUse.grades.starters.map(({ name, parts }) => ({
          label: name, detail: parts.map(([part, weight]) => `${part} ${percent.format(weight / 100)}`).join(' · '),
          onPick: () => add(parts.map(([part, weight]) => ({ id: uid(), name: part, weight }))),
        }))}
        actions={<>
          <button className="btn primary" type="button" onClick={() => add()}>{W.addFirst}</button>
          {subjects.length > 0 && <button className="btn" type="button"
            onClick={() => { void update(doc => doc.courses.length ? doc : { ...doc, courses: subjects.map(makeCourse) }); }}>
            {W.useSubjects}
          </button>}
        </>}
        sample={<GradesSample />} />}
      {archived.length > 0 && <section className="grades-list grades-archived" aria-label={W.archived}>
        <h2>{W.archived}</h2>
        {archived.map(card)}
      </section>}
    </>}
  </div>;
}
