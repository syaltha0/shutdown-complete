// Daily values.
export const values = {
  values: {
    title: 'Values',
    about: 'At the end of the day, mark the values you were true to.',
    weekFocus: 'This week, look closest at',
    empty: 'Write down how you want to live, one short sentence each. Not sure? Begin with a set and change it as you like.',
    starters: ['I wasted nothing', 'I acted with integrity', 'I was patient', 'I kept my word'],
    useStarters: 'Start with these four',
    useFranklin: "Franklin's thirteen virtues",
    franklin: ['Temperance', 'Silence', 'Order', 'Resolution', 'Frugality', 'Industry', 'Sincerity', 'Justice', 'Moderation', 'Cleanliness', 'Tranquillity', 'Chastity', 'Humility'],
    name: 'Value',
    placeholder: 'For example: I listened before I spoke',
    add: 'Add',
    rename: 'Rename',
    remove: 'Delete',
    removed: (name: string) => `${name} deleted`,
    actions: (name: string) => `${name} / Actions`,
    keptDays: (n: number) => n === 1 ? '1 day marked' : `${n} days marked`,
    today: "Today's values",
    thatDay: "The day's values",
    open: 'All values',
  },
};
