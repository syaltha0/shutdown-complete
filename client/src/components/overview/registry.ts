import type { ComponentType } from 'react';
import { homeSizes, type HomeCardId, type HomeEntry, type HomeOptions } from '../../lib/homeLayout';
import { featureOn, type Settings } from '../../lib/model';
import { useT } from '../../lib/i18n';
import type { OverviewData } from './data';
import { Hello } from './Hello';
import { Habits } from './Habits';
import { Timeline } from './Timeline';
import { Today } from './Today';
import { FocusToday } from './FocusToday';
import { Streak } from './Streak';
import { Ahead } from './Ahead';
import { LastDays } from './LastDays';
import { Weeks } from './Weeks';
import { AHEAD_DAYS, AheadOptions, BillsOptions, FocusOptions, GradesOptions, HabitsAllOptions, HelloOptions, NextDateOptions, pick, RECENT_DAYS, RecentOptions, StreakOptions, TimelineOptions, TodayOptions, WEEKS, WeeksOptions } from './options';
import { BillsCard, GradesCard, MetricChartCard, MetricChartOptions, NextDateCard, NoteCard, RoutinesCard, TimeWeekCard } from './extra';

type Words = ReturnType<typeof useT>;
type OptionEditorProps = { options: HomeOptions; update: (options: HomeOptions) => void };
interface CardDefinition<Id extends HomeCardId> {
  title: (words: Words, options?: HomeOptions) => string;
  description: (words: Words) => string;
  available: (settings: Settings) => boolean;
  className: string;
  sizes: (typeof homeSizes)[Id];
  defaultSize: (typeof homeSizes)[Id][0];
  normalizeOptions: (options: HomeOptions) => HomeOptions;
  OptionEditor?: ComponentType<OptionEditorProps>;
  /** size: the card's chosen size, so it can show less when small and more when tall or wide */
  Render: ComponentType<OverviewData & { options: HomeOptions; size?: string }>;
}

function card<Id extends HomeCardId>(id: Id, className: string, Render: CardDefinition<Id>['Render'],
  title: CardDefinition<Id>['title'], available: CardDefinition<Id>['available'] = () => true,
  OptionEditor?: CardDefinition<Id>['OptionEditor']): CardDefinition<Id> {
  return { className, Render, title, description: T => T.homeEdit.descriptions[id], available, sizes: homeSizes[id], defaultSize: homeSizes[id][0],
    normalizeOptions: options => options, OptionEditor };
}

export const homeRegistry = {
  hello: card('hello', 'b-hello', Hello, T => T.homeEdit.titles.hello, undefined, HelloOptions),
  habits: card('habits', 'b-habits', Habits, T => T.nav.habits, settings => featureOn(settings, 'habits'), HabitsAllOptions),
  timeline: card('timeline', 'b-timeline', Timeline, T => T.bento.timeline, undefined, TimelineOptions),
  today: card('today', 'b-today', Today, T => T.bento.today, undefined, TodayOptions),
  focus: card('focus', 'b-focus', FocusToday, T => T.bento.focus, undefined, FocusOptions),
  streak: card('streak', 'b-streak', Streak, T => T.streak, undefined, StreakOptions),
  // titles follow the range a card shows, so its menu and label match its heading
  ahead: card('ahead', 'b-ahead', Ahead, (T, o) => { const n = pick(o, 'days', AHEAD_DAYS, 14); return n === 14 ? T.bento.ahead : T.bento.aheadDays(n); }, undefined, AheadOptions),
  recent: card('recent', 'b-recent', LastDays, (T, o) => { const n = pick(o, 'days', RECENT_DAYS, 7); return n === 7 ? T.bento.recent : T.bento.recentDays(n); }, undefined, RecentOptions),
  weeks: card('weeks', 'b-heat', Weeks, (T, o) => { const n = pick(o, 'weeks', WEEKS, 12); return n === 12 ? T.bento.weeks : T.bento.weeksN(n); }, undefined, WeeksOptions),
  routines: card('routines', 'b-routines', RoutinesCard, T => T.nav.routines, settings => featureOn(settings, 'routines')),
  bills: card('bills', 'b-bills', BillsCard, T => T.nav.bills, settings => featureOn(settings, 'bills'), BillsOptions),
  grades: card('grades', 'b-grades', GradesCard, T => T.nav.grades, settings => featureOn(settings, 'grades'), GradesOptions),
  timeWeek: card('timeWeek', 'b-timeweek', TimeWeekCard, T => T.homeCards.timeWeek, settings => featureOn(settings, 'timeReport')),
  note: card('note', 'b-note', NoteCard, T => T.homeCards.note),
  nextDate: card('nextDate', 'b-nextdate', NextDateCard, T => T.homeCards.nextDate, settings => featureOn(settings, 'exams') || featureOn(settings, 'countdown'), NextDateOptions),
  metricChart: card('metricChart', 'b-metricchart', MetricChartCard, T => T.homeCards.metricChart, settings => featureOn(settings, 'metrics'), MetricChartOptions),
} satisfies { [Id in HomeCardId]: CardDefinition<Id> };

export function visibleHomeCard(entry: HomeEntry, settings: Settings): entry is HomeEntry & { id: HomeCardId } {
  return Object.hasOwn(homeRegistry, entry.id) && !entry.hidden && homeRegistry[entry.id as HomeCardId].available(settings);
}
