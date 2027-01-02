// The planner's words in Turkish, in the shape of the English ones (words/en.tsx).
import type { Words } from './en';
import { account } from './tr/account';
import { bills } from './tr/bills';
import { boards } from './tr/boards';
import { calendars } from './tr/calendars';
import { countdown } from './tr/countdown';
import { day } from './tr/day';
import { exams } from './tr/exams';
import { firstUse } from './tr/firstUse';
import { focus } from './tr/focus';
import { grades } from './tr/grades';
import { habits } from './tr/habits';
import { homeCards } from './tr/homeCards';
import { homeEdit } from './tr/homeEdit';
import { homeOptions } from './tr/homeOptions';
import { metrics } from './tr/metrics';
import { month } from './tr/month';
import { overview } from './tr/overview';
import { personalize } from './tr/personalize';
import { planFlow } from './tr/planFlow';
import { quarter } from './tr/quarter';
import { routines } from './tr/routines';
import { settings } from './tr/settings';
import { shared } from './tr/shared';
import { shutdown } from './tr/shutdown';
import { values } from './tr/values';
import { tasks } from './tr/tasks';
import { timeReport } from './tr/timeReport';
import { week } from './tr/week';
import { welcome } from './tr/welcome';
import { year } from './tr/year';

export const tr: Words = {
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

export const url = import.meta.url;
