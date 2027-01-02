# Changelog

All notable changes to Shutdown Complete are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- While a screen loads, quiet placeholders stand where its content will be, in the shape of that screen.
  Figures not known yet are no longer shown as zero or "none".
- Android: the same placeholders while an account's planner arrives for the first time and while older
  days, boards, search results and the server's pages are fetched, instead of screens that looked empty.
- Step-by-step planning for the day, month, quarter and year, next to the week's. Each looks
  back at the plan before, takes items in from the plan above, and puts them on free hours,
  weeks, months or quarters by dragging or with a press.
- The quarter shows its goals against its weeks: where each goal had work, how much is done, and
  which goals have been idle or are in no plan yet, with a press to put them into the month. The list
  of weeks is one press away.
- The quarter names its exams, days off, countdowns and kept dates, and shows the weeks it shares
  with the quarters beside it.
- On the quarter's review date you can keep, reword or drop each goal. Season and review date now
  sit in one menu.
- The Android app has all of this too, with the same rules.
- Every planning flow shows the plan as it grows, lets you jump between its steps, and keeps
  a plan you left half-way in that tab. The week can spread its items over the days with room.
- The bill form says what a bill comes to in a month and a year, suggests common names,
  explains autopay, warns when a past date makes payments overdue, names each problem
  beside its field, and can save one bill and go on to the next.
- Screens with nothing in them yet show ways to begin, each one click, beside an example of the screen in use,
  on the web and in the Android app. On the web the example plays a short scene and shows the way to begin you point at.
- The focus room shows the time of day.
- The focus settings can turn the focus sounds off, on the web and in the Android app.
- Android: reminders can be answered where they stand: done, in an hour, start focus,
  skip the break, with a way to take a tick back. They say more (the note, the streak,
  the day ahead in the morning and what is left in the evening), go away once the
  thing is done elsewhere, and each kind has a notification channel of its own.
- Android: eight buttons for the Quick Settings panel, widgets for habits and the
  focus timer, more shortcuts on the app's icon, tasks added by voice, and Do Not
  Disturb while a focus session runs.
- Quick add understands monthly dates and yearly repeats on the web and Android.
  Try "Rent every month on the 31st" or "Insurance every year on Jan 5".
  A short month uses its last day without changing the chosen day for later months.
- Importing from TickTick brings a task's repeat, start and reminder along, and from
  Todoist the dates and repeats written in words ("every monday at 9am"). What the
  planner has no words for stays in the notes.
- A repeat on several weekdays in quick add: "every monday and thursday gym", "her salı,
  perşembe 08.30 ders", "every weekday", "hafta içi her gün", "every weekend". In the
  app too.
- Quick add understands dates in words at the end of an entry, in English and Turkish:
  "Report Friday 5pm", "Rent 5 Jan", "Call in 3 days", "Ödev cumaya kadar", "Toplantı
  haftaya cuma", and times written with a dot ("yarın 14.30"). In the app too.
- "I started earlier" on a running focus timer, for one you forgot to start: the
  time gone by is counted and the session is logged from then, never into the one
  before it.
- Android: the Focus screen is laid out anew, with reset, five more minutes, pause,
  skip and stop in one row, the day against its goal, and the same controls in the
  focus room. The capsule bar floats over the page instead of a strip of its own.
- Android: the running timer stays in sight on every other screen, stopping a
  block's session asks where to pick up next time, a drafted schedule can split a
  long task and says when one ends after it is due, the calendar jumps to a date,
  and a test notification can be sent. Board templates are made and changed there too.
  The timer and the focus room have a layout for a phone lying on its side.
  The home screen widget shows the running timer, and ticking a task there that was
  made from a board's card moves the card too.
- A timetable file brings each class's room and first day along, and the last day of
  term when the file knows it.
- Week, month and quarter each have priorities and a to-do list beside their
  goals. Each list offers what the plan above still has open, down to the day; a
  to-do taken along is one to-do, ticked everywhere at once.
- Nextcloud calendars: the events of the calendars you choose show beside the
  plan, and time blocks sync both ways with a calendar of their own there.
- A native Android app (`android/`) with every screen the planner has on a
  phone, offline editing, a home screen widget, exact alarms and tasks added by
  sharing. Built from source for now.
- Draft a day's schedule: long tasks can split around appointments, linked tasks
  wait for the one before, and the draft shows the time left and late finishes
  before anything is saved.
- An opening in the day offers the tasks that fit it.
- A weekly block can start on every other week, shows its next dates before it
  is saved, and can end on a chosen last day; a timetable import can too.
- Quick add reads a duration (`~45m`) and an hour after a date, suggests lists
  after `#`, and gives long tasks the lines they need on a phone.
- Find tasks by the time you have, and save a search as a filter. A deleted
  filter can be brought back.
- The quarter summary compares weekdays by average focus and links to the days.
- Habits has a Chain view: a year of joined X marks as a wall calendar or
  as month columns, or your recent days as a vertical chain of links that
  breaks where you missed a day.
- Print a habit's year as an A4 wall poster from the Chain view: done days are
  crossed, the rest are boxes to cross by hand.
- The Markdown export includes the values each day was true to.
- Board cards work from the keyboard: arrows go from card to card, Alt with an
  arrow moves the card; every move can be undone.
- A month offers the goals the month before left open, once each, with their
  open steps.
- Ctrl+Z goes on after the note has gone: it steps back through the last twenty
  changes of the past ten minutes and says what it put back.
- Week shows all seven days beside the plan and the season's goals on a wide
  window; Shutdown gives the open tasks the room other panels do not need.
- Overview cards use the room they are given: a larger focus ring, five weeks of
  shutdowns, taller habit rows and plan bars, more rows in lists. Two small
  cards beside a tall one stand over each other.
- The focus-together card is on the Focus screen at once instead of appearing
  after the server has answered.
- Smoother movement: a screen is ready before the old one leaves, so nothing
  blinks empty and pops in; its cards settle into place in one motion;
  disclosures open to their height; marks are drawn as you make them.
- Ticking a habit, a task or a chain day answers two to four times faster on a
  slow device: date formats and motion timings are no longer worked out anew
  for every row.
- The first days of a new account offer an example day made from the setup's
  answers.
- Opening the address of a feature that is turned off says so and offers to
  turn it on.
- Values, an optional page: mark each evening the values the day was true to,
  on the page or in the shutdown. Start from your own or Franklin's thirteen.

### Changed

- Planning the week shows the goals, priorities and to-dos of the month (of both months,
  when the week lies in two) and lets you take them into the week with one press, as the
  week itself does. In the app too.
- A monthly repeat says which day of the month it comes on ("day 31 of every month"), so
  the last day of February is not taken for it. In the app too.
- Android: a row of choices begins where the chosen one can be seen.
- The reading shown under a task as you write it names the weekday of its date.
- Study for an exam is spread around the events of linked calendars too, not only around
  the day's blocks. In the app too.
- A block reminder on a subscribed device names the block and its hours. The device asks
  your own server for the name, so it still never goes through a push service.
- A linked Nextcloud is synced every 15 minutes in the background instead of every 5.
  A change made here is still sent within seconds.
- Task lists synced with other apps are sent to the browser and the phone without the
  form they have there, less than half the size, and may grow eight times as large
  before the planner refuses to save them.
- A task list renamed here is renamed in a linked Nextcloud too, and the other way
  round; a name with `&` arrives there whole.
- Task lists can be violet, their colours are easier to tell apart, and a list
  follows the colour its calendar is given in a linked Nextcloud.
- Shutdown scrolls as a page, and so do Metrics and the week in review in a window
  too short to show their cards whole.
- Week, month and quarter scroll as pages; their cards no longer scroll on their
  own. The month calendar shows calendar events and tasks due, and the separate
  list of dates to remember is gone (dates already kept stay and can be removed).
- A click anywhere in a date field opens its calendar.
- A task's details are one line each, with an icon, its name and the value; the
  dates, the repeat, the priority and the tags come first.
- A task's priority colours its tick box and star: red for high, amber for medium,
  blue for low. Lists in order of due date stand under their days, tasks that have
  not started yet are quieter, a wide list keeps the dates and the rest on the right, and the task views have icons.
- A repeating task shows the repeat arrows in place of its tick box, so it reads as
  "comes back" before you tick it.
- The opening screen shows the mark ticking itself off; its line of text comes
  only when opening takes a while.
- A fresh look on phones: white cards on a grey ground, round and filled controls,
  a larger title at the top of each page instead of the name of the app, and a tab
  bar where adding a task stands out. "More" shows its pages as tiles.

### Fixed

- "This quarter" on Metrics no longer stops the screen in the first days of a quarter.
- The shutdown tick in the day's planning flow is no longer drawn across its whole box.
- Every screen makes use of the window it is given. Week, month, quarter, shutdown, metrics
  and the time report reach its foot, with cards that start and end on the same lines; a
  short day has taller hours instead of an empty strip under them; in a wide window the
  week shows its lists, days and notes in four equal columns and the shutdown in three.
  The agenda and the day templates stand in the middle, and settings use the whole width.
- Android: the focus room stays in full screen; a swipe from the edge or the
  notification panel no longer leaves the status bar in it.
- What is written without a connection on a page this browser had never loaded shows at once
  and joins what the server has. It was hidden until a reload, then waited behind "Your
  changes were kept" as if two devices had clashed.
- Undoing a deleted list, or several tasks changed at once, puts the tasks back where they
  stood instead of at the end.
- In the Android app a shutdown streak longer than a month is counted whole on a phone that
  was just set up.
- A drafted schedule and the day's openings offer a repeating task that is on the day once,
  not a second time from the lists. In the app too.
- A name that is one long word, such as a pasted address, breaks into lines instead of
  pushing Metrics, the review, the year and other pages wider than the window.
- A repeating task planned twice for the same day is put there once. In the app too.
- A repeating task that was put on a day and is given back to the lists, laid aside, let go
  or put off at the shutdown or the next morning no longer leaves a second, plain task in
  the lists. Letting one go moves it to its next date without counting it as done. In the
  app too.
- Scrolling the page while a number field is selected no longer turns the number up or down.
- Looking at today's figure on Metrics no longer changes it: leaving the box turned 10,000
  steps into 10, and 1.25 into 1.3. Numbers may be typed with their thousands apart
  ("10.000" in Turkish, "10,000" in English), bills in either way. In the app too.
- A repeating task that is already on the day stands once in the Android widget and on the
  app's Overview, and is not counted again among what waits in the inbox.
- In the Android app a repeating task ticked on a day shows its next date in the lists at
  once, and the other plans that hold the same to-do follow a tick at once, not after up
  to a minute.
- On a short window the Year page opens its quarters at the one under way, with the
  summary of all four kept in sight. In December the fourth was out of view.
- Goals settled at a quarter's check-in are not offered once more to the new year, and
  goals carried into it keep their if-then plan and open steps. In the app too.
- A habit or metric that was put away no longer stands among the shutdown's figures, in
  the month's habit bars or in what is still open today.
- Importing from Todoist or TickTick puts the tasks of their Inbox into the inbox instead
  of a second list of that name, and steps in a list exported here come back as steps.
  In the app too.
- A move between lists that the connection cut off half way leaves no second copy of the
  task in Nextcloud.
- The published calendar shows only tasks still to be done, and a repeating task that is
  on a day once.
- The week in review and its e-mail count a repeating task ticked on a day's plan once,
  leave called off tasks out, and no longer list habits that were put away long ago.
- A list named or renamed in a task app keeps characters such as & in its name, and a
  Nextcloud task whose address holds a # or % is updated where it is.
- A task put under another one in Nextcloud or a phone's task app becomes its step
  instead of standing there twice, and a step taken out again is a task. One with a
  date, notes or steps of its own stays a task here.
- With a Nextcloud linked, a task moved to another list stays there. Moving it to the
  inbox, or to a list whose calendar comes earlier, was undone at the next sync, and a
  task moved in Nextcloud could jump back the same way.
- Habit and routine reminders set for after midnight arrive when the day begins later
  than midnight, and habits are quiet once Habits is turned off.
- Notifications can be turned on in Edge on Windows.
- A monthly repeat counted from the day a task is done comes a month after that day,
  also when it was tied to a day of the month before. In the app too.
- On Android, tapping a reminder opens the task or the block's day, even for a
  reminder that arrives the day before.
- Completing a long-overdue repeating task now moves it to the first remaining
  date, even if thousands of occurrences have passed.
- Server and Android reminders follow tasks moved to a day, even when the plan,
  reminder and due date are on three different days.
- A block near the start of the planning day can send its reminder the evening
  before, even if you have yet to open that day.
- Quiet hours also silence the bell and voice when a focus session ends. Reminders
  for a later day respect the shutdown of the day they would sound on.
- In an open tab, task reminders open the task itself. Two reminders can appear
  side by side and an early reminder no longer repeats each day.
- Cancelled tasks stay cancelled when a list is imported from CSV. A task with
  only a start date keeps that date and its repeat on both web and Android.
- A list downloaded as CSV keeps the repeat, the start and the reminder of its tasks,
  and brings them back when it is imported again. In the app too.
- The overview counts the days your weekly schedule plans among the planned days of the
  week, as the app does.
- Android rounds halves as the web does, so an average of 1.25 is 1.3 on both.
- Metrics: on a narrow window its small cards no longer break numbers in two, and the
  hours you focus at are written as every other time is, also on the 12-hour clock.
- Boards: the cards due soon keep their names readable on a wide window; a long project
  name beside them had left one letter a line. On phones the board's menu stays inside
  the page.
- On a day redrawn part-way, the shutdown's list of what each block really took and the
  choice of a block for a finished session include the blocks before the redraw. In the
  app too.
- A hover note comes with the keyboard only when a key has moved the focus there:
  opening a task by its link showed one over its title.
- Phones: a countdown with a long name wraps instead of pushing the page wider than the
  screen.
- A link to a task opens it: from the focus history, a block or a reminder it was closed
  again as the page loaded. Search results of the task lists lead to the task itself,
  and a block carried over when a day was redrawn is found once.
- Android: a date written into a day's own list stays in the task's words; it was read,
  taken out and forgotten.
- A task's reminder set further ahead than a day, as other apps allow, is kept in its
  details instead of showing as none, and the app rings it on its day and says which day
  the task is due.
- With many features on, the settings at the foot of the side rail stay in sight in a
  window too short for the whole list, and the list scrolls to the page that is open.
- The arrow keys go from day to day on the Values page of a narrow window, where one day
  is marked at a time.
- Tasks from TickTick land on their own day and hour: its files write times in UTC, so a
  whole day in Istanbul came in as nine in the evening of the day before.
- Phones: links show their arrow again, the period menu of the time report keeps its
  arrow beside its text, and the time limit beside the task search looks like part of
  that field.
- The time report compares today up to now on both sides. It took the whole day's plan
  against the hours so far, so every report that held today seemed to fall behind. In
  the app too.
- A day redrawn part-way keeps its morning everywhere it is looked back on: the time
  report, the week, the agenda, the overview's timeline, the published calendar and the
  downloads had kept only the blocks after the redraw. Study done before it counts when
  an exam is spread again. In the app too.
- An evening reminder after midnight, for a day set to begin later, opens that day's
  shutdown instead of the next one's.
- A task's own reminder reaches a subscribed device when the app is closed; it came only
  while the planner was open. Each names its task and opens it.
- A date without a year in the command palette is the nearest one: at the end of
  December "block 5 Jan 15:00" went to the January gone by.
- A date that comes back every year on 29 February is on the 28th in a year without one;
  the countdown, the agenda and the overview had lost it.
- Android: with a large text size the days of the week and month views and the names
  in the bottom bar are no longer cut.
- A planner set up less than three days ago is not asked to look back at its week.
- A task from another app keeps its alarms and extras when it is put on a day and
  that is undone.
- A metric to keep under a limit counts the days within it as on target, and more
  than last week no longer reads as better.
- Renaming a label in a board template keeps it on the cards the template holds.
- Spreading the study for an exam again leaves out what was studied on earlier days
  (it knew only of today), clears sittings after an exam brought forward, and moves
  the exam in the month; removing an exam takes it out of the month too.
- Pushing the rest of a day later leaves blocks made from calendar events at their hour.
- A repeating task put on a day reminds once, and the morning notice counts it once
  and leaves cancelled tasks out.
- A goal kept at a quarter's check-in goes on with its if-then plan, its open steps
  and the year's intention it serves.
- A task put on a day keeps its notes, tags, priority, link, place and the steps
  already done; they were lost, as the task leaves the lists.
- Ctrl+Z and the single-key shortcuts work right after ticking something; the tick
  box had taken the keyboard.
- The tasks of the lists on the overview's Today card show their list after a dot
  instead of a question mark.
- Ticking a repeating task is no longer counted as putting it off; after a few times
  it asked what to do with a task "postponed" so often.
- Tasks brought to today from the days before no longer include cancelled ones, nor
  a copy of a week's item that today already has.
- A pasted timetable understands weekdays in Turkish capitals (PAZARTESİ) and
  their short forms (Çrş, Prş, Cts, Pzr).
- What a week or a month left open among its priorities and to-dos is offered to
  the next one, as its goals were; a week's items keep their estimate, their open
  steps and what they serve. Planning the week writes and spreads all three lists,
  and the shutdown, the review and the Markdown export count them too.
- A task imported without a priority has none, instead of a low one, and tasks of
  low priority stand before those without any.
- The agenda shows a day's tasks that are due on another day, a repeating task put
  on a day once, and how long events last.
- On the web and on Android, search boxes for habits, boards, blocks, bills and shortcuts find Turkish names
  typed with English letters, and the task API finds a list written in Turkish
  capitals instead of making a second one.
- Android: the head of a task list counts that list's tasks, not all of them.
- Android: a planner kept on the phone finds bills, priorities, to-dos and task
  notes in its search.
- A repeating task with an hour made in Nextcloud Tasks or Tasks.org keeps its
  repeat here: the rules of the time zone beside it were read as the task's own, so
  it showed without a repeat and ended for good when ticked there. Tasks taken in
  before get their repeat back at the next sync.
- Repeating events of linked calendars fall on the right days for rules such as
  "the first Monday", "the last working day", "every weekday" and Friday the 13th;
  they showed on days they do not have. An event's alarm no longer replaces its
  name, notes or length.
- An invitation declined with the account's e-mail address no longer stands beside
  the plan.
- Events in Outlook's own time zones, such as "(UTC+01:00) Berlin", are shown, at
  the right hour; they were left out or kept the hour of the other place.
- The week shows blocks outside the workday, and those after midnight when the day
  starts late; they were drawn beyond the edge of the table.
- The colours of a task list can be chosen in its menu again.
- A repeating task already among a day's tasks is no longer offered to it again.
- Android: a repeating task put on a day stays tied to the one in the lists, and a
  planner without a server ticks a to-do in all its plans.
- An empty day with the whole day shown opens at the workday instead of midnight,
  and the tasks offered from the lists keep their names whole in a narrow column.
- Weekly blocks of days not opened yet are reminded of, stand in the published
  calendar feed and reach a linked Nextcloud calendar.
- With the whole day shown, the week keeps to the hours it uses, with all 24 a
  click away; it used to open at midnight and look empty.
- The box for adding a task to today from the overview looks like the others.
- The week and the overview's upcoming dates show the events of the linked
  calendars; only the day, the month and the agenda did.
- Focus together comes in with the other cards on the Focus screen instead of
  appearing after them.
- Unticking a repeating task on a day brings it back in the task lists too; it
  used to stay done there.
- Days not opened yet show their repeating blocks in the agenda, the week and the
  overview; the agenda also gathers free days in a row into one line.
- Changing how often a block repeats no longer empties the weeks before that day.
- Keep keyboard focus clear of the fixed phone navigation bar.
- Give small inline links a full touch target on narrow screens.
- Keep arrow-key navigation within the Values and Habits grids at their edges.
- Enlarge compact touch targets on 360px layouts and keep wide overview charts within their cards.
- Give quarter-hour blocks separate touch targets in the narrow Day and Week calendars.
- Keep the Day calendar menu open while the day finishes loading.
- Keep focus in the destination when calendar navigation removes the active control.
- Open the current revision and focus its block when jumping to the current time on Day.
- Return keyboard focus when closing the block picker for a recorded focus session.
- Return keyboard focus after saving or cancelling a month or quarter goal's if-then plan.

- Edits made at the same time on two devices are merged when they touch
  different things; you are asked only when both changed the same one.
- Opening the same day on two devices no longer makes a conflict out of the
  weekly schedule's blocks.
- A focus phase that ends while the planner is open in several tabs or devices
  is logged and announced once.
- The server stops cleanly on `docker stop`: open requests finish and the
  database is closed, instead of a kill after ten seconds.
- Started with `npm start`, the server finds the built client; a missing build
  or a taken port is explained.
- A screen that fails no longer takes the whole planner down: the menu, the
  timer and the other screens stay.
- Nextcloud sync no longer deletes lists or tasks here when the other server
  answers with an error page, a cut-off list or a task it cannot hand over.
- Metrics no longer calls a planner begun this week behind on its goal for the
  days before it.
- Amounts on the day, habits and shutdown screens follow the language: 1,5 in
  Turkish.
- A password reset answers at once, so its timing no longer tells whether an
  address has an account.
- The habit chain and the values table are one Tab stop with arrow keys inside,
  not one stop per day.
- The floating focus timer no longer flickers open and shut when the pointer
  rests on its corner.
- Dragging a card on the overview trades places with the card under it: nothing
  else moves, the drop always lands, and cards that cannot take each other's
  size step back while you drag.
- Moving a block onto another makes room instead of squeezing both to half
  width: a small overlap shortens the neighbour, a larger one moves it into free
  time. Appointments keep their hour, and one undo puts everything back.
- The week's calendar has room to read: taller hours, larger names, no hatch
  behind words, and today marked in colour instead of grey on grey.
- Printing works on every screen: the title is on the page, buttons and boxes
  to type in are not, and the week, the month and the quarter fit one sheet.
  Week and Month have a print button.
- The overview no longer cuts off the next action in a short, narrow window on
  the weekly review day.
- Account link pages and published calendar feeds suppress referrers and caching.
- CalDAV can read tasks with percent-encoded names and keeps multiget lookups within the requested list.
- Malformed JSON gets a client error, and calendar publication options require boolean values.
- First-account setup saves the owner, registration mode and legacy planner data together.
- Planner imports, exports and calendar reads have per-account rate limits.
- Document saves honor rate-limit delays, keep oversized edits available for correction, and recognize saves whose response was interrupted.
- Open tabs can recover when an update replaces a screen file, and an installed planner can open screens offline before their first visit.

## [0.9.1] - 2026-12-20

### Added

- Personalize navigation, page layouts, typography, and the data accent colour.
  Rearrange, resize, or hide overview cards and sync your layout across devices.
- Plan routines, bills and subscriptions, and weighted grades. Review
  planned versus actual hours in the time report and export them as CSV.
- Use Flowtime with proportional breaks, draft a day from open tasks, or
  automate task capture and reading with scoped API tokens.
- View active tasks in a Matrix grouped by priority and urgency.
- Get an optional reminder to add an undoable 10-minute break between long stretches of deep focus.
- Optional Prometheus metrics at `/api/metrics` (set `METRICS_TOKEN`): installation totals only.
- Download a task list as a TickTick-style CSV from its menu; the file imports
  back here or into TickTick.
- Copy yesterday or the same day last week into today from the templates dialog,
  with the same preview of which blocks fit.

### Fixed

- Offline edits survive closing the page, and conflict recovery can restore
  individual fields. CalDAV better preserves recurring and timed tasks across
  time zones.
- The Focus page no longer jumps while its right-hand column settles.
- The browser tab names the screen you are on (and the date on a day page).
- A "Skip to main content" link is the first keyboard stop on every screen.
- Charts, heat maps, streaks and progress bars stay visible in high-contrast mode.
- With "more contrast" set in the system, secondary text and rules are darker.
- Readable past days and blocks on the overview, 24-pixel habit buttons, and
  Year chart names that start with the label shown on screen.
- Clearer past blocks in the week schedule, a tap target to schedule a task
  from the day, honest habit totals while history loads, reminder marks in the
  month on phones, and better keyboard focus in Tasks and Personalize.
- The day prints on one A4 page again, short windows show whole goals in the
  month lists and fit the year summary, the overview's habit list no longer
  spills over, and faint text in the dark theme meets 4.5:1 contrast.

### Changed

- The server sends the app's scripts and styles precompressed (brotli or
  gzip): the first load moves about 70% fewer bytes when no proxy compresses.
- Calendar feeds with many repeating events are read about ten times faster.
- The day opens without loading eight weeks of history, and the grades, time
  report, routines and bills styles load with their pages.
- Container images carry an SBOM and build provenance and get a major.minor tag;
  a version tag opens a draft release from this changelog.

### Security

- The Jost typeface ships with the app: pages no longer contact Google Fonts, and
  the content security policy allows no outside font or style hosts.
- Pages refuse browser features the planner does not use (payment, USB, serial,
  Bluetooth, Topics) and responses are same-origin only; the Compose files drop
  all Linux capabilities.
- Search engines are asked to stay out (robots.txt and `X-Robots-Tag: noindex`), so an
  installation's sign-in page does not show up in search results.
- Weekly review delivery logs the account id instead of the e-mail address. A new
  privacy page documents what an installation stores, logs and sends.
- Calendar subscriptions share bills and assessments only when the owner enables their respective options.
- In-place restores keep current account records, credentials, and security history. Backup-only accounts return suspended with their credentials cleared.
- A failed staged restore is quarantined, and the server starts on the live database.
- HTTP restores recheck administrator authority before staging and reject simultaneous restores.
- Creating a task API token requires a session that is still active when the token is saved.
- Self-deletion and account management protect the last administrator who can sign in while other accounts remain.
- The task API hides tags on private and confidential tasks.
- Expired security log entries are hidden and pruned even on idle servers.
- Backup rotation protects newly uploaded files and the file selected for restore.
- Asset responses vary by accepted encoding, respect compression preferences, and prevent caching of missing files.

## [0.9.0] - 2026-12-10

### Added

- Clear unfinished tasks during shutdown, log work done away from the timer,
  and see whether the day's plan fits before closing time.
- Preview day templates, split blocks, keep buffers around appointments, and
  track linked work against month and quarter goals.
- Pin or cancel tasks, set prerequisites, and move tasks to Someday.

### Security

- Require a configured `APP_URL` when mail is enabled, check the origin of API
  writes, and enforce secure cookie settings and backup upload limits.

## [0.8.7] - 2026-11-29

### Added

- Track measurable habits and habits to avoid, with more flexible schedules,
  reminders, notes, CSV export, and grid or list views.
- Search planner settings, save changes together, and confirm an email address
  change before it takes effect.

## [0.8.6] - 2026-11-21

### Added

- Search across days, weeks, tasks, and boards from history and the command
  palette.
- Resize blocks from either edge, drag in five-minute steps, and get
  suggestions for free slots.
- Triage inbox tasks one by one and preview task CSV imports, with undo.

### Changed

- Reorganize the overview around a single Today card and load its day range in
  one request.

## [0.8.5] - 2026-11-17

### Added

- Schedule habits by weekday or weekly frequency, mark skipped days, and review
  streaks and completion in a year heatmap.
- Choose which tasks carry forward at shutdown and which day receives them.

### Changed

- Preview versioned backups before restoring them.

## [0.8.4] - 2026-11-15

### Changed

- Rebuild the overview as a dashboard with today's timeline, tasks, habits,
  focus, and shutdown streak, plus upcoming dates and recent history.
- Move installation and development instructions into dedicated guides.

## [0.8.2] - 2026-11-14

### Added

- Review the year with a focus heatmap, plan around daily capacity, and set
  review dates for waiting tasks.
- Save task filters, restore tasks from a 30-day trash, and receive reminders
  and focus notifications.

### Changed

- Start focus sessions without a planned block and link them to one later.

## [0.8.1] - 2026-11-13

### Added

- Redesign the focus timer with a phase cycle, searchable block picker, and
  draggable floating timer.
- Capture tasks in English or Turkish with dates, lists, priorities, tags, and
  repeat rules.

### Fixed

- Preserve CalDAV alarms and recurrence rules when editing tasks and avoid
  republishing lists already synced to Nextcloud.

[Unreleased]: https://github.com/syaltha0/shutdown-complete/compare/v0.9.1...main
[0.9.1]: https://github.com/syaltha0/shutdown-complete/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/syaltha0/shutdown-complete/compare/v0.8.7...v0.9.0
[0.8.7]: https://github.com/syaltha0/shutdown-complete/compare/v0.8.6...v0.8.7
[0.8.6]: https://github.com/syaltha0/shutdown-complete/compare/v0.8.5...v0.8.6
[0.8.5]: https://github.com/syaltha0/shutdown-complete/compare/v0.8.4...v0.8.5
[0.8.4]: https://github.com/syaltha0/shutdown-complete/compare/v0.8.2...v0.8.4
[0.8.2]: https://github.com/syaltha0/shutdown-complete/compare/v0.8.1...v0.8.2
[0.8.1]: https://github.com/syaltha0/shutdown-complete/compare/v0.8.0...v0.8.1
