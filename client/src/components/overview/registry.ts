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
import { AheadOptions, HabitsOptions, RecentOptions, StreakOptions, TodayOptions, WeeksOptions } from './options';
import { BillsCard, GradesCard, NoteCard, RoutinesCard, TimeWeekCard } from './extra';

type Words = ReturnType<typeof useT>;
type OptionEditorProps = { options: HomeOptions; update: (options: HomeOptions) => void };
interface CardDefinition<Id extends HomeCardId> {
  title: (words: Words) => string;
  description: (words: Words) => string;
  available: (settings: Settings) => boolean;
  className: string;
  sizes: (typeof homeSizes)[Id];
  defaultSize: (typeof homeSizes)[Id][0];
  normalizeOptions: (options: HomeOptions) => HomeOptions;
  OptionEditor?: ComponentType<OptionEditorProps>;
  Render: ComponentType<OverviewData & { options: HomeOptions }>;
}

function card<Id extends HomeCardId>(id: Id, className: string, Render: CardDefinition<Id>['Render'],
  title: CardDefinition<Id>['title'], available: CardDefinition<Id>['available'] = () => true,
  OptionEditor?: CardDefinition<Id>['OptionEditor']): CardDefinition<Id> {
  return { className, Render, title, description: T => T.homeEdit.descriptions[id], available, sizes: homeSizes[id], defaultSize: homeSizes[id][0],
    normalizeOptions: options => options, OptionEditor };
}

export const homeRegistry = {
  hello: card('hello', 'b-hello', Hello, T => T.homeEdit.titles.hello),
  habits: card('habits', 'b-habits', Habits, T => T.nav.habits, settings => featureOn(settings, 'habits'), HabitsOptions),
  timeline: card('timeline', 'b-timeline', Timeline, T => T.bento.timeline),
  today: card('today', 'b-today', Today, T => T.bento.today, undefined, TodayOptions),
  focus: card('focus', 'b-focus', FocusToday, T => T.bento.focus),
  streak: card('streak', 'b-streak', Streak, T => T.streak, undefined, StreakOptions),
  ahead: card('ahead', 'b-ahead', Ahead, T => T.bento.ahead, undefined, AheadOptions),
  recent: card('recent', 'b-recent', LastDays, T => T.bento.recent, undefined, RecentOptions),
  weeks: card('weeks', 'b-heat', Weeks, T => T.bento.weeks, undefined, WeeksOptions),
  routines: card('routines', 'b-routines', RoutinesCard, T => T.nav.routines, settings => featureOn(settings, 'routines')),
  bills: card('bills', 'b-bills', BillsCard, T => T.nav.bills, settings => featureOn(settings, 'bills')),
  grades: card('grades', 'b-grades', GradesCard, T => T.nav.grades, settings => featureOn(settings, 'grades')),
  timeWeek: card('timeWeek', 'b-timeweek', TimeWeekCard, T => T.homeCards.timeWeek, settings => featureOn(settings, 'timeReport')),
  note: card('note', 'b-note', NoteCard, T => T.homeCards.note),
} satisfies { [Id in HomeCardId]: CardDefinition<Id> };

export function visibleHomeCard(entry: HomeEntry, settings: Settings): entry is HomeEntry & { id: HomeCardId } {
  return Object.hasOwn(homeRegistry, entry.id) && !entry.hidden && homeRegistry[entry.id as HomeCardId].available(settings);
}
