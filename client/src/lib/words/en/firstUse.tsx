// Screens with nothing in them yet: what they are for, ways to begin, and the words of the example beside them.
export const firstUse = {
  firstUse: {
    example: 'Example',
    bills: {
      title: 'Know what is due before it is',
      rent: 'Rent', power: 'Electricity', internet: 'Internet', music: 'Music subscription',
      starters: [
        { name: 'Rent', kind: 'bill' }, { name: 'Electricity', kind: 'bill' }, { name: 'Internet', kind: 'bill' },
        { name: 'Phone', kind: 'bill' }, { name: 'Music subscription', kind: 'subscription' },
      ] as { name: string; kind: 'bill' | 'subscription' }[],
    },
    routines: { title: 'The same steps, without thinking about them' },
    habits: { rows: ['Read 20 pages', 'Go for a walk', 'Drink water'] },
    values: { title: 'How do you want to live?' },
    grades: {
      title: 'See the grade you still need',
      course: 'Statistics', midterm: 'Midterm', project: 'Project', final: 'Final',
      starters: [
        { name: 'Midterm and final', parts: [['Midterm', 40], ['Final', 60]] },
        { name: 'Midterm, project, final', parts: [['Midterm', 30], ['Project', 20], ['Final', 50]] },
        { name: 'Homework and final', parts: [['Homework', 40], ['Final', 60]] },
      ] as { name: string; parts: [string, number][] }[],
    },
    time: {
      title: 'See where your hours go', text: 'The report adds up the time blocks in your days. Plan a day and it fills in by itself.',
      plan: 'Plan today', projects: ['Statistics', 'Thesis', 'Home'],
    },
    templates: {
      title: 'Plan a usual day once', text: 'Begin with one of these and change it, or plan a day of your own and save it under Time blocks → Templates.',
      days: [
        { name: 'School day', blocks: ['Classes', 'Study', 'Lunch', 'Classes', 'Homework'] },
        { name: 'Work day', blocks: ['Deep work', 'E-mail and small tasks', 'Lunch', 'Project', 'Meetings'] },
      ],
      plan: 'Plan today',
    },
    tasks: {
      title: 'Get it out of your head', hint: 'Pick one to see how it is written. The date, length and priority are read from the text.',
      starters: [['Report draft tomorrow 9', 'With a day and a time'], ['Read chapter 3 ~45m', 'With an estimate'], ['Call the dentist !1', 'With a priority']],
      report: 'Report draft', call: 'Call the dentist', shop: 'Weekly shopping', book: 'Return the library book',
    },
    countdown: { sample: 'Maths exam' },
    boards: { title: 'Break big work into cards', text: 'Each piece of work is a card. It moves from list to list until it is done.', project: 'Thesis', labels: ['Writing', 'Research', 'Figures'], people: ['Robin', 'Ada', 'Sam'], lists: [
      { name: 'To do', cards: ['Write the introduction', 'Draw the figures'] },
      { name: 'Doing', cards: ['Collect sources', 'Draft the second chapter'] },
      { name: 'Done', cards: ['Choose a topic', 'Meet the adviser'] },
    ] },
  },
};
