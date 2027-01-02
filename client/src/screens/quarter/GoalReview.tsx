// Looking the goals over before the quarter ends, on the day chosen for it: keep, reword or drop each one. What goes on
// into the next quarter is asked at the quarter's end (CheckinDialog).
import { useState } from 'react';
import { OverlayDialog } from '../../components/OverlayDialog';
import { today } from '../../lib/dates';
import { useT } from '../../lib/i18n';
import { emptyQuarter, type Item, type QuarterDoc } from '../../lib/model';
import { backInPlace, offerUndo } from '../../lib/undo';
import { updateKey } from '../../lib/useDoc';

const CHOICES = ['keep', 'change', 'drop'] as const;

export function GoalReview({ quarter, goals, onClose }: { quarter: string; goals: Item[]; onClose: () => void }) {
  const T = useT(), W = T.quarterCheck, Y = T.year, key = `quarter:${quarter}`;
  const rows = goals.filter((g) => g.text.trim() && !g.done && !g.cancelled);
  const [choices, setChoices] = useState<Record<string, typeof CHOICES[number]>>({});
  const [texts, setTexts] = useState<Record<string, string>>({});

  async function save() {
    const dropped = new Set(rows.filter((g) => choices[g.id] === 'drop').map((g) => g.id));
    const reworded = new Map(rows.flatMap((g) => (choices[g.id] === 'change' && texts[g.id]?.trim() ? [[g.id, texts[g.id].trim()] as const] : [])));
    let before: QuarterDoc | undefined;
    await updateKey<QuarterDoc>(key, emptyQuarter, (d) => {
      before = d;
      return { ...d, reviewed: today(), nextReview: undefined,
        goals: d.goals.filter((g) => !dropped.has(g.id)).map((g) => (reworded.has(g.id) ? { ...g, text: reworded.get(g.id)! } : g)) };
    });
    offerUndo(W.saved, () => {
      if (!before) return;
      const was = before;
      void updateKey<QuarterDoc>(key, emptyQuarter, (d) => ({ ...d, reviewed: was.reviewed, nextReview: was.nextReview,
        goals: backInPlace(d.goals, was.goals, dropped).map((g) => (reworded.get(g.id) === g.text ? { ...g, text: was.goals.find((x) => x.id === g.id)?.text ?? g.text } : g)) }));
    });
    onClose();
  }

  return <OverlayDialog variant="utility" className="year-dialog year-checkin" title={`${W.dialog} · ${T.quarterShort(quarter)}`} onClose={onClose}
    footer={<>
      <button type="button" className="btn" onClick={onClose}>{Y.skip}</button>
      <button type="button" className="btn primary" onClick={() => void save()}>{W.save}</button>
    </>}>
    <p className="meta">{W.help}</p>
    {rows.map((goal, index) => <fieldset className="year-choice" key={goal.id}>
      <legend>{goal.text}</legend>
      <div className="year-choice-row" role="radiogroup" aria-label={Y.goalChoice(goal.text)}>
        {CHOICES.map((choice) => <label key={choice}>
          <input type="radio" name={`review-${goal.id}`} value={choice} checked={(choices[goal.id] ?? 'keep') === choice}
            data-overlay-focus={index === 0 && choice === 'keep' ? true : undefined}
            onChange={() => setChoices((all) => ({ ...all, [goal.id]: choice }))} />
          {choice === 'keep' ? Y.keep : choice === 'change' ? Y.changeGoal : Y.drop}
        </label>)}
      </div>
      {choices[goal.id] === 'change' && <input className="input" value={texts[goal.id] ?? goal.text} aria-label={W.text(goal.text)}
        onChange={(event) => setTexts((all) => ({ ...all, [goal.id]: event.target.value }))} />}
    </fieldset>)}
  </OverlayDialog>;
}
