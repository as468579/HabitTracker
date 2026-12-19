import test from "node:test";
import assert from "node:assert/strict";
import {
  toggleTask,
  toggleTaskInStore,
  taskHistory,
  readStore,
  totalCoins,
} from "../src/domain.ts";
const date = (y, m, d) => new Date(y, m - 1, d, 12);
const task = (frequency = "daily", id = "read") => ({
  id,
  title: "閱讀",
  note: "",
  frequency,
  category: "學習",
  coins: 10,
  createdAt: "2026-10-01",
  completed: [],
});

test("weekly and monthly execution history records the selected day rather than period start", () => {
  for (const frequency of ["daily", "weekly", "monthly"]) {
    const done = toggleTask(task(frequency), date(2026, 11, 18));
    assert.deepEqual(taskHistory(done), [
      {
        period: `${frequency}:${frequency === "weekly" ? "2026-11-16" : frequency === "monthly" ? "2026-11-01" : "2026-11-18"}`,
        date: "2026-11-18",
      },
    ]);
    assert.equal(taskHistory(toggleTask(done, date(2026, 11, 18))).length, 0);
  }
});

test("undo from another day in the same period removes its execution date and coins together", () => {
  const state = { version: 1, demo: false, tasks: [task("weekly")] };
  const done = toggleTaskInStore(state, "read", date(2026, 11, 18));
  assert.equal(totalCoins(done), 10);
  const undone = toggleTaskInStore(done, "read", date(2026, 11, 20));
  assert.deepEqual(undone.tasks[0].completionDates, {});
  assert.deepEqual(taskHistory(undone.tasks[0]), []);
  assert.equal(totalCoins(undone), 0);
  const redone = toggleTaskInStore(undone, "read", date(2026, 11, 19));
  assert.equal(taskHistory(redone.tasks[0])[0].date, "2026-11-19");
  assert.equal(totalCoins(redone), 10);
});

test("legacy daily completions identify dates while legacy week/month history stays undated", () => {
  for (const frequency of ["daily", "weekly", "monthly"]) {
    const period = `${frequency}:${frequency === "weekly" ? "2026-11-16" : frequency === "monthly" ? "2026-11-01" : "2026-11-18"}`;
    const legacy = {
      ...task(frequency),
      completed: [period, period, "invalid"],
    };
    assert.deepEqual(taskHistory(legacy), [
      { period, date: frequency === "daily" ? "2026-11-18" : null },
    ]);
  }
});

test("cross-month and cross-year weeks retain exact dates independently from recurrence and bonuses", () => {
  const done = toggleTask(task("weekly"), date(2027, 1, 1));
  assert.deepEqual(taskHistory(done), [
    { period: "weekly:2026-12-28", date: "2027-01-01" },
  ]);
  const historical = toggleTask(task(), date(2026, 10, 4));
  const second = toggleTask(historical, date(2026, 11, 18));
  assert.deepEqual(
    taskHistory(second).map((item) => item.date),
    ["2026-11-18", "2026-10-04"],
  );
  assert.deepEqual(taskHistory(task("daily", "other")), []);
  const store = { version: 1, demo: false, tasks: [second, done] };
  assert.deepEqual(readStore(JSON.stringify(store)), store);
});

test("one-off calendar history shows only its actual completion date", () => {
  const done = toggleTask(task("once"), date(2026, 11, 19));
  assert.deepEqual(taskHistory(done), [{ period: "once", date: "2026-11-19" }]);
  assert.deepEqual(taskHistory(toggleTask(done, date(2027, 1, 2))), []);
});

test("stored execution dates must be real dates belonging to a completed recurrence", () => {
  const original = toggleTask(task("weekly"), date(2026, 11, 18));
  for (const completionDates of [
    null,
    [],
    { "weekly:2026-11-16": "2026-11-23" },
    { "weekly:2026-11-16": "2026-02-30" },
    { "weekly:2026-11-23": "2026-11-23" },
    { "weekly:2026-11-16": 18 },
  ]) {
    assert.throws(() =>
      readStore(
        JSON.stringify({
          version: 1,
          demo: false,
          tasks: [{ ...original, completionDates }],
        }),
      ),
    );
  }
});
