// Yearly planning and intentions.

export const year = {
  year: {
    heatmap: 'Heatmap', statistics: 'Stats', quarters: 'Quarters', sections: 'Year sections',
    dayCount: (count: number) => count === 1 ? '1 day' : `${count} days`,
    focusedCount: (count: number) => count === 1 ? '1 focused day' : `${count} focused days`,
    through: (date: string) => `Through ${date}`,
    openQuarter: 'Open quarter', openMonth: 'Open month', noGoalsYet: 'No quarter goals yet',
    cues: { good: 'A result you can point to and what helped', change: 'One change to try in the first quarter', less: 'One commitment or habit to let go of' },
    less: 'What will I do less of?',
    intention: 'Year intention', addIntention: 'Add a year intention', intentionHelp: ['What would make this year meaningful?', 'What would show progress?'],
    intentionPh: 'A sentence or two you can come back to', save: 'Save', cancel: 'Cancel',
    linkedGoals: (count: number) => count === 1 ? '1 quarter goal linked' : `${count} quarter goals linked`,
    nextReview: (date: string) => `Next review ${date}`, reviewDate: 'Next review', reviewDateFor: (quarter: string) => `Next review date, ${quarter}`,
    season: 'Season', seasons: { light: 'Light', normal: 'Normal', heavy: 'Heavy', rest: 'Rest' } as Record<string, string>,
    seasonFor: (quarter: string) => `Season intensity, ${quarter}`,
    checkin: 'Check in', checkinTitle: 'Quarter check-in', checkinDone: (date: string) => `Checked in ${date}`,
    checkinHelp: 'Mark each goal. Nothing is added to the next quarter until you confirm.',
    keep: 'Keep', changeGoal: 'Change', drop: 'Drop', nextStep: 'Next step (optional)', checkinCount: (count: number, quarter: string) =>
      count ? `Adds ${count} ${count === 1 ? 'goal' : 'goals'} to ${quarter}` : 'Nothing will be added',
    confirm: 'Confirm check-in', skip: 'Skip for now', goalChoice: (goal: string) => `What to do with ${goal}`,
    carry: 'Carry forward unfinished goals', carryTitle: 'Carry forward unfinished goals', carryHelp: (year: number) =>
      `Unfinished goals from ${year}. Choose what to bring along; nothing is copied until you confirm.`,
    carryTo: 'Add to', carryFrom: (quarter: string) => `from ${quarter}`, carryGoal: (goal: string) => `Carry forward ${goal}`, carryEdit: (goal: string) => `Edit ${goal}`,
    carryConfirm: (count: number) => count === 1 ? 'Carry forward 1 goal' : `Carry forward ${count} goals`,
    carryTarget: 'Target quarter',
    topScope: 'Named focus sessions', focusHistory: 'Focus history',
    keys: 'Use up and down for days, left and right for weeks, Home and End for the year boundaries, and Enter to open the day.',
    headline: (month: string, subject?: string) => subject
      ? `You focused most in ${month}, with ${subject} as your leading subject.`
      : `You focused most in ${month}.`,
    baseline: (year: number, amount: string, days: number, shutdowns: number) =>
      `Same period in ${year} · ${amount} deep work · ${days} focused · ${shutdowns} ${shutdowns === 1 ? 'shutdown' : 'shutdowns'}`,
    planning: 'Planning ahead',
    progress: (done: number, total: number) => `${done} of ${total} goals done`, noGoals: 'No goals', plan: 'Plan', monthly: 'Monthly deep work', months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], future: 'Not yet reached', noRecord: 'No record', legend: ['0', '<30 min', '30–60 min', '1–2 h', '2+ h'], title: 'Year', prev: 'Previous year', next: 'Next year', current: 'This year', heat: 'Deep work', days: 'Focused days', streak: 'Longest focus streak', shutdowns: 'Shutdown days', top: 'Top subjects', review: 'Year review', good: 'What did I do well this year?', change: 'What will I change next year?', go: 'Go to year', time: (n: number) => Math.floor(n / 60) + ' h ' + (n % 60) + ' m' },
};
