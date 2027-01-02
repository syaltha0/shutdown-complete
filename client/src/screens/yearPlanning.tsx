// The long-horizon planning pieces shared by the Year and Quarter screens: the year intention editor, the quarter-end
// check-in, carrying unfinished goals into a new year, and the season marker. Nothing here runs by itself: every
// dialog changes data only when the person confirms it.
import { carriedInto } from '../lib/links';
import { useRef, useState } from 'react';
import './yearPlanning.css';
import { OverlayDialog } from '../components/OverlayDialog';
import { addQuarters, quarterRange, today } from '../lib/dates';
import { useT } from '../lib/i18n';
import { uid, emptyQuarter, type Item, type QuarterDoc } from '../lib/model';
import { useRange, updateKey } from '../lib/useDoc';

type Season = NonNullable<QuarterDoc['season']>;
type Choice = 'keep' | 'change' | 'drop';
export const SEASONS: Season[] = ['light', 'normal', 'heavy', 'rest'];

/** The season marker: a quiet label that can be set, changed or cleared. It never scores or warns. */
export function SeasonSelect({ quarter, value, className = '' }: { quarter: string; value?: Season; className?: string }) {
  const T = useT(), Y = T.year;
  return <select className={`season-select ${className}`} value={value ?? ''} aria-label={Y.seasonFor(T.quarterShort(quarter))}
    data-season={value ?? ''}
    onChange={event => {
      const season = (event.target.value || undefined) as Season | undefined;
      void updateKey<QuarterDoc>(`quarter:${quarter}`, emptyQuarter, doc => ({ ...doc, season }));
    }}>
    <option value="">{Y.season}</option>
    {SEASONS.map(key => <option key={key} value={key}>{Y.seasons[key]}</option>)}
  </select>;
}

export function IntentionDialog({ value, onSave, onClose }: {
  value: string; onSave: (text: string) => void; onClose: () => void;
}) {
  const T = useT(), Y = T.year;
  const [draft, setDraft] = useState(value);
  return <OverlayDialog variant="utility" className="year-dialog" title={Y.intention} onClose={onClose}
    form={{ onSubmit: event => { event.preventDefault(); onSave(draft.trim()); onClose(); } }}
    footer={<>
      <button type="button" className="btn" onClick={onClose}>{Y.cancel}</button>
      <button type="submit" className="btn primary">{Y.save}</button>
    </>}>
    <ul className="year-prompts meta">{Y.intentionHelp.map(text => <li key={text}>{text}</li>)}</ul>
    <textarea className="input" rows={4} data-overlay-focus value={draft} placeholder={Y.intentionPh} aria-label={Y.intention}
      onChange={event => setDraft(event.target.value)}/>
  </OverlayDialog>;
}

/** A goal as it goes on in a later quarter: with its if-then plan and open steps; the checkpoints were for the one that ends. */
export function intoNext(quarter: string, goal: Item): Item {
  const { checkpoints: _, ...kept } = carriedInto(`quarter:${quarter}`, goal);
  return { ...kept, ...(goal.up?.key === `year:${quarter.slice(0, 4)}` ? { up: goal.up } : {}) };
}

/** Quarter-end steering: keep / change / drop for each goal, with an optional next step; adds goals only on confirm. */
export function CheckinDialog({ quarter, goals, onClose }: { quarter: string; goals: Item[]; onClose: () => void }) {
  const T = useT(), Y = T.year;
  const next = addQuarters(quarter, 1);
  const rows = goals.filter(goal => goal.text.trim());
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [steps, setSteps] = useState<Record<string, string>>({});
  const made = (): Item[] => rows.flatMap(goal => {
    const choice = choices[goal.id], step = steps[goal.id]?.trim();
    if (choice === 'keep') {
      const kept = intoNext(next, goal);
      return [{ ...kept, ...(step ? { steps: [...(kept.steps ?? []), { id: uid(), text: step, done: false }] } : {}) }];
    }
    if (choice === 'change') return [{ id: uid(), text: step || goal.text, done: false }];
    return [];
  });
  const count = made().length;
  const confirm = async () => {
    const added = made();
    if (added.length) await updateKey<QuarterDoc>(`quarter:${next}`, emptyQuarter, doc => ({ ...doc, goals: [...doc.goals, ...added] }));
    await updateKey<QuarterDoc>(`quarter:${quarter}`, emptyQuarter, doc => ({ ...doc,
      checkin: { at: today(), choices: { ...choices }, added: added.length } }));
    onClose();
  };
  return <OverlayDialog variant="utility" className="year-dialog year-checkin" title={`${Y.checkinTitle} · ${T.quarterShort(quarter)}`} onClose={onClose}
    footer={<>
      <span className="meta year-dialog-note">{Y.checkinCount(count, T.quarterShort(next))}</span>
      <button type="button" className="btn" onClick={onClose}>{Y.skip}</button>
      <button type="button" className="btn primary" onClick={() => void confirm()}>{Y.confirm}</button>
    </>}>
    <p className="meta">{Y.checkinHelp}</p>
    {rows.map((goal, index) => <fieldset className="year-choice" key={goal.id}>
      <legend>{goal.text}</legend>
      <div className="year-choice-row" role="radiogroup" aria-label={Y.goalChoice(goal.text)}>
        {(['keep', 'change', 'drop'] as Choice[]).map(choice => <label key={choice}>
          <input type="radio" name={`checkin-${goal.id}`} value={choice} checked={choices[goal.id] === choice}
            data-overlay-focus={index === 0 && choice === 'keep' ? true : undefined}
            onChange={() => setChoices(all => ({ ...all, [goal.id]: choice }))}/>
          {choice === 'keep' ? Y.keep : choice === 'change' ? Y.changeGoal : Y.drop}
        </label>)}
      </div>
      {(choices[goal.id] === 'keep' || choices[goal.id] === 'change') &&
        <input className="input" value={steps[goal.id] ?? ''} placeholder={Y.nextStep} aria-label={`${Y.nextStep}: ${goal.text}`}
          onChange={event => setSteps(all => ({ ...all, [goal.id]: event.target.value }))}/>}
    </fieldset>)}
  </OverlayDialog>;
}

/**
 * A quiet entry (rendered only when there is something to carry) that lists the unfinished quarter goals of the year
 * before `year`, so they can be chosen, edited and added to a quarter of `year`. Nothing is copied before confirming.
 */
export function CarryForward({ year, defaultQuarter, className = '' }: { year: number; defaultQuarter: string; className?: string }) {
  const T = useT(), Y = T.year;
  const before = year - 1;
  const { docs } = useRange<QuarterDoc>(`quarter:${before}-Q1`, `quarter:${before}-Q4`);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  if (year < Number(today().slice(0, 4))) return null;
  const found = [1, 2, 3, 4].flatMap(number => {
    const key = `${before}-Q${number}`;
    const doc = docs?.get(`quarter:${key}`);
    // one settled at the quarter's check-in (kept, changed or dropped) is not asked about again
    return (doc?.goals ?? []).filter(goal => !goal.done && !goal.cancelled && goal.text.trim() && !doc?.carried?.[goal.id] && !doc?.checkin?.choices?.[goal.id])
      .map(goal => ({ key, goal }));
  });
  if (!found.length) return null;
  return <>
    <button type="button" ref={trigger} className={`year-link ${className}`} onClick={() => setOpen(true)}>{Y.carry}</button>
    {open && <CarryDialog year={year} defaultQuarter={defaultQuarter} found={found} triggerRef={trigger} onClose={() => setOpen(false)}/>}
  </>;
}

function CarryDialog({ year, defaultQuarter, found, triggerRef, onClose }: {
  year: number; defaultQuarter: string; found: { key: string; goal: Item }[];
  triggerRef: React.RefObject<HTMLElement | null>; onClose: () => void;
}) {
  const T = useT(), Y = T.year;
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [texts, setTexts] = useState<Record<string, string>>(() => Object.fromEntries(found.map(({ goal }) => [goal.id, goal.text])));
  const [target, setTarget] = useState(defaultQuarter);
  const chosen = found.filter(({ key, goal }) => picked[`${key}/${goal.id}`] && texts[goal.id].trim());
  const confirm = async () => {
    const added: Item[] = chosen.map(({ goal }) => intoNext(target, { ...goal, text: texts[goal.id] }));
    await updateKey<QuarterDoc>(`quarter:${target}`, emptyQuarter, doc => ({ ...doc, goals: [...doc.goals, ...added] }));
    for (const origin of new Set(chosen.map(({ key }) => key))) {
      await updateKey<QuarterDoc>(`quarter:${origin}`, emptyQuarter, doc => ({ ...doc, carried: {
        ...doc.carried, ...Object.fromEntries(chosen.filter(({ key }) => key === origin).map(({ goal }) => [goal.id, target])) } }));
    }
    onClose();
  };
  return <OverlayDialog variant="utility" className="year-dialog year-carry" title={Y.carryTitle} onClose={onClose} triggerRef={triggerRef}
    footer={<>
      <button type="button" className="btn" onClick={onClose}>{Y.cancel}</button>
      <button type="button" className="btn primary" disabled={!chosen.length} onClick={() => void confirm()}>{Y.carryConfirm(chosen.length)}</button>
    </>}>
    <p className="meta">{Y.carryHelp(year - 1)}</p>
    <label className="year-carry-target">{Y.carryTarget}{' '}
      <select value={target} onChange={event => setTarget(event.target.value)}>
        {[1, 2, 3, 4].map(number => <option key={number} value={`${year}-Q${number}`}>{T.quarterShort(`${year}-Q${number}`)}</option>)}
      </select>
    </label>
    <ul className="year-carry-list">
      {found.map(({ key, goal }, index) => {
        const id = `${key}/${goal.id}`;
        return <li key={id}>
          <input type="checkbox" className="check" checked={!!picked[id]} data-overlay-focus={index === 0 ? true : undefined}
            aria-label={Y.carryGoal(goal.text)} onChange={event => setPicked(all => ({ ...all, [id]: event.target.checked }))}/>
          <input className="input" value={texts[goal.id]} aria-label={Y.carryEdit(goal.text)}
            onChange={event => setTexts(all => ({ ...all, [goal.id]: event.target.value }))}/>
          <small className="meta">{Y.carryFrom(T.quarterShort(key))}</small>
        </li>;
      })}
    </ul>
  </OverlayDialog>;
}

/** The review date shown on Year: the earliest unchecked quarter's review (its own date, else the quarter's last day) from today on. */
export function nextReview(year: string, docs: Map<string, QuarterDoc> | null) {
  const dates = [1, 2, 3, 4].flatMap(number => {
    const key = `${year}-Q${number}`;
    const doc = docs?.get(`quarter:${key}`);
    return doc?.checkin ? [] : [{ key, date: doc?.nextReview || quarterRange(key)[1] }];
  }).filter(row => row.date >= today());
  return dates.sort((a, b) => a.date.localeCompare(b.date))[0];
}
