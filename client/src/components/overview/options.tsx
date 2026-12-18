// Small editors for a card's own options in the overview editor (shown in the card's menu), and the readers the
// cards use. Every option has a default that reproduces the stock card, so a layout without options looks as before.
import type { HomeOptions } from '../../lib/homeLayout';
import { useT } from '../../lib/i18n';
import { Segmented } from '../Segmented';
import { useSettings } from '../../App';
import { isHabit } from '../../lib/habits';

/** A number option that must be one of `choices`; anything else falls back to `fallback`. */
export function pick<N extends number>(options: HomeOptions | undefined, key: string, choices: readonly N[], fallback: N): N {
  const value = options?.[key];
  return choices.includes(value as N) ? value as N : fallback;
}

/** The sources a card hides (a list of names); unknown names are kept so a newer version's choices survive. */
export function hidden(options: HomeOptions | undefined): string[] {
  const value = options?.hide;
  return Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string').slice(0, 16) : [];
}

type Editor = { options: HomeOptions; update: (options: HomeOptions) => void };

function Choice<N extends number>({ label, value, choices, onPick }: { label: string; value: N; choices: readonly N[]; onPick: (n: N) => void }) {
  return <div className="home-option" role="group" aria-label={label}>
    <span className="home-option-label">{label}</span>
    <Segmented className="sm">{choices.map(n => <button key={n} type="button" className="num" aria-pressed={value === n} onClick={() => onPick(n)}>{n}</button>)}</Segmented>
  </div>;
}

export const AHEAD_DAYS = [7, 14, 28] as const;
export const AHEAD_SOURCES = ['grades', 'exams', 'dates', 'countdown', 'bills'] as const;
export function AheadOptions({ options, update }: Editor) {
  const T = useT(), O = T.homeOptions;
  const off = hidden(options);
  return <>
    <Choice label={O.days} value={pick(options, 'days', AHEAD_DAYS, 14)} choices={AHEAD_DAYS} onPick={days => update({ ...options, days })} />
    <fieldset className="home-option home-option-list">
      <legend className="home-option-label">{O.show}</legend>
      {AHEAD_SOURCES.map(source => <label key={source}>
        <input type="checkbox" className="check" checked={!off.includes(source)}
          onChange={e => update({ ...options, hide: e.target.checked ? off.filter(x => x !== source) : [...off, source] })} />
        {O.sources[source]}
      </label>)}
    </fieldset>
  </>;
}

export const RECENT_DAYS = [7, 14] as const;
export const RECENT_MEASURES = ['focus', 'tasks'] as const;
export const RECENT_LOOKS = ['bars', 'list'] as const;
export function RecentOptions({ options, update }: Editor) {
  const O = useT().homeOptions;
  return <>
    <Choice label={O.days} value={pick(options, 'days', RECENT_DAYS, 7)} choices={RECENT_DAYS} onPick={days => update({ ...options, days })} />
    <ViewChoice label={O.measure} value={pickView(options, 'measure', RECENT_MEASURES, 'focus')} choices={RECENT_MEASURES} names={O.recent} onPick={measure => update({ ...options, measure })} />
    <ViewChoice label={O.look} value={pickView(options, 'look', RECENT_LOOKS, 'bars')} choices={RECENT_LOOKS} names={O.recent} onPick={look => update({ ...options, look })} />
  </>;
}

export const WEEKS = [4, 8, 12] as const;
export const WEEKS_LOOKS = ['heat', 'bars'] as const;
export function WeeksOptions({ options, update }: Editor) {
  const O = useT().homeOptions;
  return <>
    <Choice label={O.weeks} value={pick(options, 'weeks', WEEKS, 12)} choices={WEEKS} onPick={weeks => update({ ...options, weeks })} />
    <ViewChoice label={O.look} value={pickView(options, 'look', WEEKS_LOOKS, 'heat')} choices={WEEKS_LOOKS} names={O.weeksLook} onPick={look => update({ ...options, look })} />
  </>;
}

/** The habits a card shows: a chosen subset, or all of them when nothing (or nothing that still exists) is chosen. */
export function chosen(options: HomeOptions | undefined): string[] {
  const value = options?.only;
  return Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string').slice(0, 64) : [];
}
export function HabitsOptions({ options, update }: Editor) {
  const T = useT(), O = T.homeOptions;
  const { settings } = useSettings();
  const habits = settings.metrics.filter((m) => isHabit(m) && !m.archived);
  const only = chosen(options).filter((id) => habits.some((h) => h.id === id));
  const all = !only.length;
  const flip = (id: string, on: boolean) => {
    const next = all ? habits.map((h) => h.id) : only;
    const list = on ? [...new Set([...next, id])] : next.filter((x) => x !== id);
    // all ticked again (or none left) means "every habit", so new habits show up without editing the card
    update({ ...options, only: list.length && list.length < habits.length ? list : [] });
  };
  return <fieldset className="home-option home-option-list">
    <legend className="home-option-label">{O.show}</legend>
    {habits.map((h) => <label key={h.id}>
      <input type="checkbox" className="check" checked={all || only.includes(h.id)} onChange={(e) => flip(h.id, e.target.checked)} />{h.name}
    </label>)}
  </fieldset>;
}

export const TODAY_PARTS = ['routines', 'grades', 'metrics', 'shutdown', 'inbox'] as const;
export function TodayOptions({ options, update }: Editor) {
  const O = useT().homeOptions;
  const off = hidden(options);
  return <fieldset className="home-option home-option-list">
    <legend className="home-option-label">{O.show}</legend>
    {TODAY_PARTS.map((part) => <label key={part}>
      <input type="checkbox" className="check" checked={!off.includes(part)}
        onChange={(e) => update({ ...options, hide: e.target.checked ? off.filter((x) => x !== part) : [...off, part] })} />
      {O.todayParts[part]}
    </label>)}
  </fieldset>;
}

export const STREAK_DAYS = [14, 28] as const;
export function StreakOptions({ options, update }: Editor) {
  const O = useT().homeOptions;
  return <>
    <Choice label={O.days} value={pick(options, 'days', STREAK_DAYS, 14)} choices={STREAK_DAYS} onPick={days => update({ ...options, days })} />
    <Parts parts={['days', 'stats', 'action']} names={O.streak} options={options} update={update} />
  </>;
}

/** A text option that must be one of `choices`; anything else falls back to `fallback`. */
export function pickView<V extends string>(options: HomeOptions | undefined, key: string, choices: readonly V[], fallback: V): V {
  const value = options?.[key];
  return choices.includes(value as V) ? value as V : fallback;
}
/** Whether a card shows one of its parts (parts are on unless listed under hide). */
export const shows = (options: HomeOptions | undefined, part: string) => !hidden(options).includes(part);

function ViewChoice<V extends string>({ label, value, choices, names, onPick }: { label: string; value: V; choices: readonly V[]; names: Record<V, string>; onPick: (v: V) => void }) {
  return <div className="home-option" role="group" aria-label={label}>
    <span className="home-option-label">{label}</span>
    <Segmented className="sm">{choices.map(v => <button key={v} type="button" aria-pressed={value === v} onClick={() => onPick(v)}>{names[v]}</button>)}</Segmented>
  </div>;
}

/** A card's parts that can be turned off, as a short checklist (stored as the names it hides). */
function Parts<P extends string>({ parts, names, options, update }: Editor & { parts: readonly P[]; names: Record<P, string> }) {
  const O = useT().homeOptions;
  const off = hidden(options);
  return <fieldset className="home-option home-option-list">
    <legend className="home-option-label">{O.show}</legend>
    {parts.map(part => <label key={part}>
      <input type="checkbox" className="check" checked={!off.includes(part)}
        onChange={e => update({ ...options, hide: e.target.checked ? off.filter(x => x !== part) : [...off, part] })} />
      {names[part]}
    </label>)}
  </fieldset>;
}

export function HelloOptions({ options, update }: Editor) {
  const O = useT().homeOptions;
  return <Parts parts={['next', 'week', 'summary'] as const} names={O.hello} options={options} update={update} />;
}

export const TIMELINE_RANGES = ['work', 'now', 'day'] as const;
export function TimelineOptions({ options, update }: Editor) {
  const O = useT().homeOptions;
  return <ViewChoice label={O.hours} value={pickView(options, 'range', TIMELINE_RANGES, 'work')} choices={TIMELINE_RANGES} names={O.timeline} onPick={range => update({ ...options, range })} />;
}

export const FOCUS_LOOKS = ['ring', 'number'] as const;
export function FocusOptions({ options, update }: Editor) {
  const O = useT().homeOptions;
  return <>
    <ViewChoice label={O.look} value={pickView(options, 'look', FOCUS_LOOKS, 'ring')} choices={FOCUS_LOOKS} names={O.focus} onPick={look => update({ ...options, look })} />
    <Parts parts={['next', 'sessions'] as const} names={O.focus} options={options} update={update} />
  </>;
}

/** The habits card beyond the chosen habits: the last seven days and the runs can be hidden, the list kept to today's. */
export function HabitsMoreOptions({ options, update }: Editor) {
  const O = useT().homeOptions;
  return <>
    <Parts parts={['week', 'run'] as const} names={O.habits} options={options} update={update} />
    <label className="home-option home-option-check">
      <input type="checkbox" className="check" checked={options.due === true} onChange={e => update({ ...options, due: e.target.checked || undefined })} />
      {O.habits.due}
    </label>
  </>;
}

export const BILLS_LOOKS = ['list', 'total'] as const;
export function BillsOptions({ options, update }: Editor) {
  const O = useT().homeOptions;
  return <ViewChoice label={O.look} value={pickView(options, 'look', BILLS_LOOKS, 'list')} choices={BILLS_LOOKS} names={O.bills} onPick={look => update({ ...options, look })} />;
}

export const GRADES_LOOKS = ['courses', 'upcoming'] as const;
export function GradesOptions({ options, update }: Editor) {
  const O = useT().homeOptions;
  return <ViewChoice label={O.look} value={pickView(options, 'look', GRADES_LOOKS, 'courses')} choices={GRADES_LOOKS} names={O.grades} onPick={look => update({ ...options, look })} />;
}

export const NEXT_DATE_COUNTS = [1, 3, 5] as const;
export function NextDateOptions({ options, update }: Editor) {
  const O = useT().homeOptions;
  return <Choice label={O.count} value={pick(options, 'count', NEXT_DATE_COUNTS, 3)} choices={NEXT_DATE_COUNTS} onPick={count => update({ ...options, count })} />;
}

/** How many rows a list card shows at its size: fewer when small, more when tall or wide. */
export const listLimit = (size: string | undefined, base: number) =>
  size === 'small' ? Math.min(2, base) : size === 'tall' ? base * 2 : size === 'wide' ? base + 2 : base;

/** The habits card's whole menu: which habits, then how they show. */
export const HabitsAllOptions = (props: Editor) => <><HabitsOptions {...props} /><HabitsMoreOptions {...props} /></>;
