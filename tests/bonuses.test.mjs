import test from "node:test";
import assert from "node:assert/strict";
import { coinSummary, bonusCycleKey, emptyBonusCycle } from "../src/bonuses.ts";
import {
  dateKey,
  toggleTaskInStore,
  totalCoins,
  readStore,
} from "../src/domain.ts";

const date = (y, m, d = 1) => new Date(y, m - 1, d, 12);
function store(frequency = "daily", coins = 10, id = "read") {
  return {
    version: 1,
    demo: false,
    tasks: [
      {
        id,
        frequency,
        coins,
        title: "閱讀",
        note: "",
        category: "學習",
        createdAt: "2024-01-01",
        completed: [],
      },
    ],
  };
}
function complete(initial, dates, id = "read") {
  return dates.reduce(
    (state, day) => toggleTaskInStore(state, id, day),
    initial,
  );
}
const days = (year, month, count) =>
  Array.from({ length: count }, (_, i) => date(year, month, i + 1));

test("daily bonuses pay 25x or 50x extra only after the month closes", () => {
  const below = complete(store(), days(2026, 10, 24));
  assert.equal(coinSummary(below, date(2026, 11)).bonus, 0);
  const threshold = toggleTaskInStore(below, "read", date(2026, 10, 25));
  assert.equal(totalCoins(threshold, date(2026, 10, 31)), 250);
  assert.equal(coinSummary(threshold, date(2026, 11)).bonus, 250);
  assert.equal(totalCoins(threshold, date(2026, 11)), 500);
  const full = complete(store(), days(2026, 10, 31));
  const summary = coinSummary(full, date(2026, 11));
  assert.equal(summary.bonus, 500);
  assert.equal(summary.total, 810);
  assert.equal(summary.cycles[0].multiplier, 50);
  assert.equal(summary.cycles[0].completed, 31);
});

test("full attendance uses real February length including leap day", () => {
  for (const [year, count] of [
    [2024, 29],
    [2026, 28],
  ]) {
    const full = complete(store(), days(year, 2, count));
    assert.equal(coinSummary(full, date(year, 3)).bonus, 500);
    const missed = toggleTaskInStore(full, "read", date(year, 2, count));
    assert.equal(coinSummary(missed, date(year, 3)).bonus, 250);
    assert.equal(coinSummary(missed, date(year, 3)).cycles[0].required, count);
  }
});

test("weekly bonuses use all 4 or 5 Mondays, highest tier only, with no cross-month double count", () => {
  const november = [2, 9, 16, 23, 30].map((d) => date(2026, 11, d));
  const threshold = complete(store("weekly"), november.slice(0, 3));
  assert.equal(coinSummary(threshold, date(2026, 12)).bonus, 30);
  const four = complete(store("weekly"), november.slice(0, 4));
  assert.equal(coinSummary(four, date(2026, 12)).bonus, 30);
  const full = complete(store("weekly"), november);
  assert.equal(coinSummary(full, date(2026, 11, 30)).bonus, 0);
  assert.equal(coinSummary(full, date(2026, 12)).bonus, 80);
  const february = complete(
    store("weekly"),
    [2, 9, 16, 23].map((d) => date(2026, 2, d)),
  );
  assert.equal(coinSummary(february, date(2026, 3)).cycles[0].required, 4);
  assert.equal(coinSummary(february, date(2026, 3)).bonus, 80);
  const crossYear = toggleTaskInStore(
    store("weekly"),
    "read",
    date(2026, 1, 1),
  );
  assert.equal(crossYear.tasks[0].completed[0], "weekly:2025-12-29");
  assert.equal(
    coinSummary(crossYear, date(2026, 1, 2)).cycles[0].cycle,
    "2025-12",
  );
});

test("monthly bonuses settle at year boundary at 8x or 15x without stacking", () => {
  const dates = Array.from({ length: 12 }, (_, i) => date(2026, i + 1));
  assert.equal(
    coinSummary(complete(store("monthly"), dates.slice(0, 7)), date(2027, 1))
      .bonus,
    0,
  );
  const eight = complete(store("monthly"), dates.slice(0, 8));
  assert.equal(coinSummary(eight, date(2026, 12, 31)).bonus, 0);
  assert.equal(coinSummary(eight, date(2027, 1)).bonus, 80);
  const full = complete(store("monthly"), dates);
  assert.equal(coinSummary(full, date(2027, 1)).bonus, 150);
  assert.equal(totalCoins(full, date(2027, 1)), 270);
  assert.equal(coinSummary(full, date(2027, 1)).cycles[0].required, 12);
});

test("edits freeze each cycle's bonus base; undo/backfill recalculates settled entitlement", () => {
  let state = complete(store(), days(2026, 10, 25));
  state = { ...state, tasks: [{ ...state.tasks[0], coins: 99 }] };
  const key = bonusCycleKey("read", "daily", date(2026, 10));
  assert.equal(state.coinBonusBases[key], 10);
  assert.equal(coinSummary(state, date(2026, 11)).bonus, 250);
  const undone = toggleTaskInStore(state, "read", date(2026, 10));
  assert.equal(coinSummary(undone, date(2026, 11)).bonus, 0);
  const redone = toggleTaskInStore(undone, "read", date(2026, 10));
  assert.equal(coinSummary(redone, date(2026, 11)).bonus, 250);
  assert.equal(redone.coinBonusBases[key], 10);
  assert.equal(
    coinSummary({ ...redone, tasks: [] }, date(2026, 11)).total,
    589,
  );
  assert.equal(
    totalCoins({ version: 1, tasks: [], demo: false }, date(2026, 11)),
    0,
  );
  assert.deepEqual(readStore(JSON.stringify(redone)), redone);
});

test("legacy receipts use earliest reward; unpaid legacy completion is excluded; tasks never combine", () => {
  const first = complete(store(), days(2026, 10, 24));
  const second = store("daily", 10, "other").tasks[0];
  let combined = complete(
    { ...first, tasks: [...first.tasks, second] },
    days(2026, 10, 24),
    "other",
  );
  assert.equal(coinSummary(combined, date(2026, 11)).bonus, 0);
  combined = toggleTaskInStore(combined, "read", date(2026, 10, 25));
  assert.equal(coinSummary(combined, date(2026, 11)).bonus, 250);
  delete combined.coinBonusBases;
  assert.equal(coinSummary(combined, date(2026, 11)).bonus, 250);
  const unpaid = {
    ...store(),
    tasks: [
      {
        ...store().tasks[0],
        completed: days(2026, 10, 31).map((day) => `daily:${dateKey(day)}`),
      },
    ],
  };
  assert.equal(totalCoins(unpaid, date(2026, 11)), 0);
});

test("future/malformed receipts cannot trigger bonuses, zero rewards and empty progress remain valid", () => {
  const state = complete(store(), days(2026, 10, 31));
  assert.equal(coinSummary(state, date(2026, 10, 24)).cycles[0].completed, 24);
  const zero = complete(store("daily", 0), days(2026, 10, 31));
  assert.equal(totalCoins(zero, date(2026, 11)), 0);
  assert.equal(coinSummary(zero, date(2026, 11)).cycles[0].multiplier, 50);
  const empty = emptyBonusCycle(
    store().tasks[0],
    date(2026, 10),
    date(2026, 10, 12),
  );
  assert.equal(empty.completed, 0);
  assert.equal(empty.multiplier, 0);
  assert.equal(empty.required, 31);
  const malformed = {
    ...store(),
    coinRewards: {
      bad: 0,
      '["read","daily:2026-02-30"]': 0,
      '["read","weekly:2026-11-03"]': 0,
    },
  };
  assert.deepEqual(coinSummary(malformed, date(2027, 1)).cycles, []);
  for (const coinBonusBases of [null, [], { key: -1 }, { key: "10" }]) {
    assert.throws(() =>
      readStore(JSON.stringify({ ...store(), coinBonusBases })),
    );
  }
});
