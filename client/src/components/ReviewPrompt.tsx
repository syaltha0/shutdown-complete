import { useState } from 'react';
import { useSettings } from '../App';
import { addDays, displayWeekOf, today } from '../lib/dates';
import { reviewDayOf } from '../lib/model';
import { onLinkClick } from '../lib/router';
import { useT } from '../lib/i18n';

/** On the weekly review day (Settings → Weekly review day): a line that leads to the week in review, for today only. */
export function ReviewPrompt() {
  const T = useT(), { settings } = useSettings();
  const t = today(), key = `sc-review-${t}`;
  const [off, setOff] = useState(() => { try { return localStorage.getItem(key) === 'later'; } catch { return false; } });
  // who has only just set the planner up has no week to look back at yet
  if (settings.setupAt && t < addDays(settings.setupAt, 3)) return null;
  if (off || new Date(`${t}T12:00:00`).getDay() !== reviewDayOf(settings)) return null;
  return (
    <div className="week-nudge" role="note" data-testid="review-prompt">
      <span>{T.review.prompt}</span>
      <a className="btn primary" href={`/review/${displayWeekOf(t)}`} onClick={onLinkClick}>{T.review.open}</a>
      <button type="button" className="btn ghost" onClick={() => { try { localStorage.setItem(key, 'later'); } catch { /* private mode */ } setOff(true); }}>{T.weekPlan.later}</button>
    </div>
  );
}
