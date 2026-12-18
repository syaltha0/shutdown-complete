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
export function RecentOptions({ options, update }: Editor) {
  const O = useT().homeOptions;
  return <Choice label={O.days} value={pick(options, 'days', RECENT_DAYS, 7)} choices={RECENT_DAYS} onPick={days => update({ ...options, days })} />;
}

export const WEEKS = [4, 8, 12] as const;
export function WeeksOptions({ options, update }: Editor) {
  const O = useT().homeOptions;
  return <Choice label={O.weeks} value={pick(options, 'weeks', WEEKS, 12)} choices={WEEKS} onPick={weeks => update({ ...options, weeks })} />;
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
  return <Choice label={O.days} value={pick(options, 'days', STREAK_DAYS, 14)} choices={STREAK_DAYS} onPick={days => update({ ...options, days })} />;
}
