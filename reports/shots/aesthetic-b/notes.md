# Planner screen refinements

The `before/` and `after/` folders pair 390px and 1440px captures in light and dark themes. All 72 images use the English demo account from `tools/ui-audit.mjs`. The demo shows default states, including the first Countdown form and empty Tasks and Search. Populated countdown cards, search results and session rows are represented in code only.

- **Focus** — Set the timer in slightly larger tabular figures and emphasize elapsed durations in the session ledger. This gives the two measurements a clear reading order within the existing ring and row dimensions.
- **Habits** — Set habit names and drawer statistics at weight 500 so the habit and its measurement read first. The Ledger list, Rings grid and drawer keep their established layout.
- **Metrics** — Use tabular figures across the four equally sized indicators and the weekly table so the numbers align as the period changes. The empty By subject line retains its place.
- **Tasks** — Increase the title size, tighten the spacing between metadata fields and use tabular figures for dates and counts. A little more room around the empty message makes it easier to read.
- **Agenda** — Use a quieter time column and add space after the Tasks label so task and schedule rows are easy to distinguish.
- **Shutdown** — Tighten the line height of ritual steps and wrap long text inside the checklist.
- **Countdown** — Add breathing room between form fields and group a tabular countdown figure more closely with its unit.
- **Search** — Scale down the empty-state icon and frame. Use lighter separators and tighter padding in result groups.
- **Templates** — Set the block count at metadata size and constrain the preview measure for easier scanning.
