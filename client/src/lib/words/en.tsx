// The planner's words in English (the shape every other language follows).
// Add new strings to the matching area files in words/en/ and words/tr/.
import { account } from './en/account';
import { bills } from './en/bills';
import { boards } from './en/boards';
import { calendars } from './en/calendars';
import { countdown } from './en/countdown';
import { day } from './en/day';
import { exams } from './en/exams';
import { firstUse } from './en/firstUse';
import { focus } from './en/focus';
import { grades } from './en/grades';
import { habits } from './en/habits';
import { homeCards } from './en/homeCards';
import { homeEdit } from './en/homeEdit';
import { homeOptions } from './en/homeOptions';
import { metrics } from './en/metrics';
import { month } from './en/month';
import { overview } from './en/overview';
import { personalize } from './en/personalize';
import { planFlow } from './en/planFlow';
import { quarter } from './en/quarter';
import { routines } from './en/routines';
import { settings } from './en/settings';
import { shared } from './en/shared';
import { shutdown } from './en/shutdown';
import { values } from './en/values';
import { tasks } from './en/tasks';
import { timeReport } from './en/timeReport';
import { week } from './en/week';
import { welcome } from './en/welcome';
import { year } from './en/year';

export const en = {
  ...account,
  ...bills,
  ...boards,
  ...calendars,
  ...countdown,
  ...day,
  ...exams,
  ...firstUse,
  ...focus,
  ...grades,
  ...habits,
  ...homeCards,
  ...homeEdit,
  ...homeOptions,
  ...metrics,
  ...month,
  ...overview,
  ...personalize,
  ...planFlow,
  ...quarter,
  ...routines,
  ...values,
  ...settings,
  ...shared,
  ...shutdown,
  ...tasks,
  ...timeReport,
  ...week,
  ...welcome,
  ...year,
};

export type Words = typeof en;
export const url = import.meta.url;
