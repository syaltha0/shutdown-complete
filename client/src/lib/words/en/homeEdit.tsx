// Overview layout editing.

export const homeEdit = {
  homeEdit: {
    customize: 'Customize', toolbar: 'Customize Home', addCards: 'Add cards', done: 'Done', reset: 'Reset',
    show: 'Show', add: 'Add', hide: 'Hide card', shown: 'On Home', disabled: 'Enable Habits in Settings to show this card.', disabledFeature: (name: string) => `Enable ${name} in Personalize to show this card.`,
    future: 'This layout was saved by a newer version. Update the app to edit it.',
    empty: 'Choose cards to show on Home.', full: 'This layout has reached its card limit.',
    editCard: (title: string) => `Edit ${title}`, moveCard: (title: string) => `Move ${title}`,
    earlier: 'Move earlier', later: 'Move later', size: 'Card size', order: 'Order',
    editingTitle: 'Editing your overview', editingHint: 'Drag a card by the handle on its top edge, or open its menu for size and options.',
    sizes: { small: 'Small', medium: 'Medium', wide: 'Wide', tall: 'Tall' },
    position: (title: string, position: number, count: number, size: string) => `${title}, ${position} of ${count}, ${size}`,
    moveHelp: 'Press Space to pick up or drop. Use arrow keys to move and Escape to cancel.',
    pickedUp: 'Card picked up.', dropped: 'Card dropped.', moveCancelled: 'Move cancelled.',
    changed: 'Home changed while you were editing.', loadLatest: 'Load latest layout', replace: 'Save my layout',
    discard: 'Discard Home changes?', unsaved: 'Your changes to Home will be lost.', discardAction: 'Discard changes', keepEditing: 'Keep editing',
    restoreLayout: 'Restore Home layout', restoreNote: 'Restore Home note',
    restoreLayoutAsk: 'Replace the current Home layout with your saved draft?',
    restoreNoteAsk: 'Replace the current Home note with your saved draft?',
    titles: { hello: 'Greeting' },
    descriptions: {
      hello: 'Your day at a glance and what comes next.', habits: 'Habit check-ins and recent progress.',
      timeline: 'Scheduled blocks across the day.', today: 'Tasks and other items to take care of today.',
      focus: 'Recorded focus time and your next focus block.', streak: 'Recent shutdowns and your current streak.',
      ahead: 'Upcoming dates and plans for the next two weeks.', recent: 'Daily focus time and shutdown history.',
      weeks: 'Focus history across recent weeks.',
      routines: 'Routines planned for today, ready to start.', bills: 'What is still to pay this month and what is next.',
      grades: 'Your overall average and each course.', timeWeek: 'Where this week’s time went so far.', note: 'A note you keep in sight.',
      nextDate: 'Days left to your next exam or countdown.', metricChart: 'One metric over the last two weeks or month.',
    },
  },
};
