import type { RecurringFrequency, Store, Task } from "./domain.ts";

export const bonusRules = {
  daily: { threshold: 25, multiplier: 25, fullMultiplier: 50, label: "每日" },
  weekly: { threshold: 3, multiplier: 3, fullMultiplier: 8, label: "每週" },
  monthly: { threshold: 8, multiplier: 8, fullMultiplier: 15, label: "每月" },
} as const;

function keyDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function cycleOf(frequency: RecurringFrequency, period: string) {
  return period.slice(0, frequency === "monthly" ? 4 : 7);
}
export function bonusCycleKey(
  taskId: string,
  frequency: RecurringFrequency,
  date: Date,
) {
  return JSON.stringify([taskId, frequency, cycleOf(frequency, keyDate(date))]);
}
export type BonusCycle = {
  key: string;
  taskId: string;
  frequency: RecurringFrequency;
  cycle: string;
  completed: number;
  required: number;
  baseCoins: number;
  multiplier: number;
  amount: number;
  settled: boolean;
};
function summarize(
  taskId: string,
  frequency: RecurringFrequency,
  cycle: string,
  completed: number,
  baseCoins: number,
  today: Date,
): BonusCycle {
  const [year, month = 1] = cycle.split("-").map(Number);
  const end =
    frequency === "monthly"
      ? new Date(year + 1, 0, 1, 12)
      : new Date(year, month, 1, 12);
  let required =
    frequency === "monthly" ? 12 : new Date(year, month, 0, 12).getDate();
  if (frequency === "weekly") {
    required = 0;
    for (let day = 1; day <= new Date(year, month, 0, 12).getDate(); day++) {
      if (new Date(year, month - 1, day, 12).getDay() === 1) required++;
    }
  }
  const rule = bonusRules[frequency];
  const multiplier =
    completed === required
      ? rule.fullMultiplier
      : completed >= rule.threshold
        ? rule.multiplier
        : 0;
  return {
    key: JSON.stringify([taskId, frequency, cycle]),
    taskId,
    frequency,
    cycle,
    completed,
    required,
    baseCoins,
    multiplier,
    amount: baseCoins * multiplier,
    settled: keyDate(today) >= keyDate(end),
  };
}
export function emptyBonusCycle(
  task: Task,
  date: Date,
  today: Date,
): BonusCycle | null {
  if (task.frequency === "once") return null;
  return summarize(
    task.id,
    task.frequency,
    cycleOf(task.frequency, keyDate(date)),
    0,
    task.coins ?? 0,
    today,
  );
}

// Completion receipts, including deleted tasks, are the source of truth.
// Closing a calendar period changes entitlement without a timer, background job,
// or a second write that could award the same bonus twice on different devices.
export function coinSummary(store: Store, today = new Date()) {
  const groups = new Map<
    string,
    {
      taskId: string;
      frequency: RecurringFrequency;
      cycle: string;
      periods: Set<string>;
      first: string;
      base: number;
    }
  >();
  let basic = 0;
  for (const [key, amount] of Object.entries(store.coinRewards ?? {})) {
    basic += amount;
    let receipt: unknown;
    try {
      receipt = JSON.parse(key);
    } catch {
      continue;
    }
    if (
      !Array.isArray(receipt) ||
      receipt.length !== 2 ||
      typeof receipt[0] !== "string" ||
      typeof receipt[1] !== "string"
    )
      continue;
    const match = /^(daily|weekly|monthly):(\d{4}-\d{2}-\d{2})$/.exec(
      receipt[1],
    );
    if (!match) continue;
    const frequency = match[1] as RecurringFrequency;
    const period = match[2];
    const [y, m, d] = period.split("-").map(Number);
    const date = new Date(y, m - 1, d, 12);
    if (
      keyDate(date) !== period ||
      period > keyDate(today) ||
      (frequency === "weekly" && date.getDay() !== 1) ||
      (frequency === "monthly" && d !== 1)
    )
      continue;
    const taskId = receipt[0];
    const cycle = cycleOf(frequency, period);
    const groupKey = JSON.stringify([taskId, frequency, cycle]);
    const group = groups.get(groupKey) ?? {
      taskId,
      frequency,
      cycle,
      periods: new Set<string>(),
      first: period,
      base: amount,
    };
    group.periods.add(period);
    if (period < group.first) {
      group.first = period;
      group.base = amount;
    }
    groups.set(groupKey, group);
  }
  const cycles = Array.from(groups, ([key, group]) =>
    summarize(
      group.taskId,
      group.frequency,
      group.cycle,
      group.periods.size,
      store.coinBonusBases?.[key] ?? group.base,
      today,
    ),
  );
  const bonus = cycles.reduce(
    (sum, cycle) => sum + (cycle.settled ? cycle.amount : 0),
    0,
  );
  const spent = (store.shop?.redemptions ?? []).reduce(
    (sum, record) => sum + record.cost,
    0,
  );
  return {
    basic,
    bonus,
    earned: basic + bonus,
    spent,
    total: basic + bonus - spent,
    cycles,
  };
}
