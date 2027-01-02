import { useState } from 'react';
import { useAccount, useSettings } from '../../App';
import { Checklist } from '../../components/Checklist';
import { CarryList, PlanFlow, SoFar, SpreadBoard, Stats, type Place } from '../../components/PlanFlow';
import { ProseArea } from '../../components/ProseArea';
import { duration, quarterOf, quarterRange, rangeLabel, today } from '../../lib/dates';
import { dayFocus } from '../../lib/focus';
import { useT } from '../../lib/i18n';
import { emptyQuarter, YEAR_INTENTION, type DayDoc, type Item, type QuarterDoc, type YearDoc } from '../../lib/model';
import { begin, carry, isCarried, sameWords, usePlanDraft, type Left } from '../../lib/planDraft';
import { navigate } from '../../lib/router';
import { updateKey, useDoc, useRange } from '../../lib/useDoc';
import { intoNext, SEASONS } from '../yearPlanning';

const emptyYear = (): YearDoc => ({ good: '', change: '' });
const NUMBERS = [1, 2, 3, 4];

/**
 * Planning a year: what the last one taught and left open, one intention, the goals that would make it true, and the
 * quarter each of them belongs to. The goals live in their quarters, as everywhere else in the planner.
 */
export function YearPlan({ id }: { id: string }) {
  const T = useT(), F = T.planFlow, W = F.year, Y = T.year;
  const { user } = useAccount(), { settings } = useSettings();
  const before = String(Number(id) - 1), key = `year:${id}`;
  const quarters = NUMBERS.map((n) => `${id}-Q${n}`);
  const { value: year } = useDoc<YearDoc>(key, emptyYear);
  const { value: last } = useDoc<YearDoc>(`year:${before}`, emptyYear);
  const { docs: now } = useRange<QuarterDoc>(`quarter:${id}-Q1`, `quarter:${id}-Q4`);
  const { docs: then } = useRange<QuarterDoc>(`quarter:${before}-Q1`, `quarter:${before}-Q4`);
  const { docs: days } = useRange<DayDoc>(`day:${before}-01-01`, `day:${before}-12-31`);
  const [saving, setSaving] = useState(false);

  const t = today(), current = quarterOf(t), first = quarters.includes(current) ? current : quarters[0];
  const held = quarters.flatMap((q) => now?.get(`quarter:${q}`)?.goals ?? []);
  const origin = new Map<string, string>();
  const left: Left[] = NUMBERS.flatMap((n) => {
    const q = `${before}-Q${n}`, doc = then?.get(`quarter:${q}`);
    return (doc?.goals ?? []).filter((g) => !g.done && !g.cancelled && g.text.trim() && !doc?.carried?.[g.id] && !doc?.checkin?.choices?.[g.id] && !held.some((x) => sameWords(x.text, g.text)))
      .map((item) => { origin.set(item.id, q); return { list: 'goals' as const, item }; });
  });
  const plan = usePlanDraft(user.id, key, year && now && then ? () => ({ ...begin('quarter:', {}), answers: { intention: year.intention ?? '', less: year.less ?? '' } }) : null);
  const { draft, change } = plan, step = draft?.step ?? 0;
  const goals = (draft?.lists.goals ?? []).filter((g) => g.text.trim());
  const answer = (name: string, value: string) => change((d) => ({ ...d, answers: { ...d.answers, [name]: value } }));
  const placeOf = (item: string) => draft?.assign[item]?.[0] ?? first;
  const assign = Object.fromEntries(goals.map((g) => [g.id, [placeOf(g.id)]]));
  const bring = (item: Item) => ({ ...intoNext(first, item), up: undefined });

  async function save() {
    if (!draft) return;
    setSaving(true);
    const intention = draft.answers.intention.trim(), less = draft.answers.less.trim();
    await updateKey<YearDoc>(key, emptyYear, (d) => ({ ...d, intention: intention || undefined, less: less || undefined, plannedAt: new Date().toISOString() }));
    for (const q of quarters) {
      const added = goals.filter((g) => placeOf(g.id) === q), season = draft.answers[`season-${q}`];
      if (!added.length && season === undefined) continue;
      await updateKey<QuarterDoc>(`quarter:${q}`, emptyQuarter, (d) => ({ ...d, ...(season === undefined ? {} : { season: (season || undefined) as QuarterDoc['season'] }),
        goals: [...d.goals, ...added.filter((g) => !d.goals.some((x) => x.id === g.id)).map((g) => ({ ...g, ...(intention ? { up: { key, id: YEAR_INTENTION } } : {}) }))] }));
    }
    const came = left.filter(({ item }) => isCarried(draft, item.id));
    for (const q of new Set(came.map(({ item }) => origin.get(item.id)!))) {
      await updateKey<QuarterDoc>(`quarter:${q}`, emptyQuarter, (d) => ({ ...d, carried: { ...d.carried, ...Object.fromEntries(came.filter(({ item }) => origin.get(item.id) === q).map(({ item }) => [item.id, placeOf(draft.carried[item.id])])) } }));
    }
    plan.forget();
    navigate(`/year/${id}`);
  }

  const past = then ? [...then.values()].flatMap((q) => q.goals).filter((g) => g.text.trim() && !g.cancelled) : [], done = past.filter((g) => g.done).length;
  const pastDays = days ? [...days.values()] : [];
  const places: Place[] = quarters.map((q) => {
    const doc = now?.get(`quarter:${q}`), season = draft?.answers[`season-${q}`] ?? doc?.season ?? '', [from, to] = quarterRange(q), name = T.quarterShort(q);
    return { id: q, name, full: name, chip: name.split(' ').at(-1), past: q < current, holds: doc?.goals, info: <>
      <span className="muted num">{rangeLabel(from, to)}</span>
      <select className="season-select" value={season} aria-label={Y.seasonFor(name)} onChange={(e) => answer(`season-${q}`, e.target.value)}>
        <option value="">{Y.season}</option>{SEASONS.map((s) => <option key={s} value={s}>{Y.seasons[s]}</option>)}
      </select>
    </> };
  });

  return (
    <PlanFlow title={W.title(id)} sub={T.nav.year} back={{ href: `/year/${id}`, label: W.back }}
      steps={[W.lookBack, W.lookUp, W.write, W.spread]} step={step} onStep={plan.go} ready={!!draft} saving={saving} onSave={() => void save()}
      resumed={plan.resumed} onRestart={plan.restart}
      beside={step === 0 && <SoFar lists={draft?.lists ?? { goals: [], priorities: [], todos: [] }} names={{ goals: W.goals }} />}>
      {step === 0 && draft && <>
        <p className="welcome-body">{W.lookBackBody}</p>
        <Stats rows={[
          [past.length ? `${done}/${past.length}` : '—', F.statPlan],
          [days ? pastDays.filter((d) => d.shutdown.done).length : '—', T.weekPlan.statShutdowns],
          [days ? duration(pastDays.reduce((n, d) => n + dayFocus(d, settings).minutes, 0)) : '—', T.weekPlan.statDeep],
        ]} />
        {(['good', 'change'] as const).map((k) => last?.[k]?.trim() && <div key={k}><span className="label">{Y[k]}</span><p className="pw-intention">{last[k]}</p></div>)}
        {left.length === 0 ? <p className="muted">{!past.length ? W.nothingBefore : done === past.length ? F.allDone : F.allHere}</p> : (
          <CarryList label={W.carry} left={left} draft={draft} tag={({ item }) => T.quarterShort(origin.get(item.id)!)}
            onCarry={(items, on) => change((d) => items.reduce((a, x) => carry(a, x, on, bring), d))} />
        )}
      </>}

      {step === 1 && draft && <>
        <p className="welcome-body">{W.lookUpBody}</p>
        <div className="field"><label htmlFor="yp-intention">{Y.intention}</label>
          <ProseArea id="yp-intention" className="input" rows={3} value={draft.answers.intention} placeholder={Y.intentionPh} onChange={(e) => answer('intention', e.target.value)} />
          <ul className="year-prompts meta">{Y.intentionHelp.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
        <div className="field"><label htmlFor="yp-less">{Y.less}</label>
          <ProseArea id="yp-less" className="input" rows={2} value={draft.answers.less} placeholder={Y.cues.less} onChange={(e) => answer('less', e.target.value)} />
        </div>
      </>}

      {step === 2 && draft && <>
        <p className="welcome-body">{W.writeBody}</p>
        {draft.answers.intention.trim() && <p className="pw-intention">{draft.answers.intention}</p>}
        <div>
          <span className="label">{W.goals}</span>
          <Checklist label={W.goals} items={draft.lists.goals} placeholder={T.addGoal} onChange={(next) => change((d) => ({ ...d, lists: { ...d.lists, goals: next } }))} />
        </div>
        {held.some((g) => g.text.trim()) && <div>
          <span className="label">{W.already}</span>
          <ul className="pw-goals">{quarters.flatMap((q) => (now?.get(`quarter:${q}`)?.goals ?? []).filter((g) => g.text.trim()).map((g) => <li key={`${q}/${g.id}`} className={g.done ? 'done' : ''}><span>{g.text} <small className="muted">{T.quarterShort(q)}</small></span></li>))}</ul>
        </div>}
      </>}

      {step === 3 && draft && <>
        <p className="welcome-body">{W.spreadBody} {goals.length > 0 && <span className="pw-drag-hint">{F.dragHint}</span>}</p>
        <SpreadBoard places={places} rows={goals.map((item) => ({ list: 'goals' as const, item }))} assign={assign} single columns={4} boardLabel={W.board} testId="plan-board" labelFor={W.placesFor} meta={false}
          onAssign={(item, next) => { if (next.length) change((d) => ({ ...d, assign: { ...d.assign, [item]: next } })); }} />
      </>}
    </PlanFlow>
  );
}
