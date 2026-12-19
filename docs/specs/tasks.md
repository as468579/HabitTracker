# Tasks and completion history

## Observable behavior

- Home shows one frequency at a time. Start on 每日. Preserve the selected frequency when returning from another tab in the same session. The checkbox toggles completion, the title opens the task calendar and the edit action opens the editor.
- New tasks inherit the selected frequency. A nonblank name is required. Editing keeps the original frequency. A new task counts from its creation period, including that period's denominator.
- Local calendar dates determine periods. Use one completion per task per day, Monday-start week or calendar month. A single-use task stays complete until undone. Each toggle updates the execution date and [reward](coins.md) with the task.
- Preserve the selected execution date separately from the period key. For older records infer a date only from a daily key. Leave unknown weekly, monthly and single-use execution dates unknown.
- The heatmap, calendar and daily streak use daily tasks only. Selecting a past day permits backfill. Future days cannot be checked. A day with no scheduled daily tasks is unscheduled. An unfinished today can still show the streak through yesterday.

## Acceptance examples

1. Check a weekly task on Sunday, then view Monday of that same week. It counts once and the calendar marks Sunday. Undo from the same week and both the date and reward disappear.
2. Create a task this month. Earlier months' counts stay the same. Check a single-use task in December and revisit in January. It remains complete.
3. Select a date on the heatmap, then on the calendar. Both actions select the day's daily task list. Checking the last pending task updates the day to complete.

See [domain rules](../../src/domain.ts), [domain tests](../../tests/domain.test.mjs) and [history tests](../../tests/task-history.test.mjs). Check interactions on [Home and Statistics](../../src/TrackerApp.tsx) in addition to unit tests.
