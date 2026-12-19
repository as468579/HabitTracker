# Coins and bonuses

A task awards an integer from 0 through 1,000,000 Coins. The default is zero. A receipt is unique per task and period. Undo removes the receipt. Editing the reward affects future receipts. Deleting the task preserves earned receipts. Single-use tasks earn only the basic reward.

| Frequency | Cycle | Minimum and extra multiplier | Full cycle and extra multiplier |
| --- | --- | --- | --- |
| Daily | Month | 25 days, ×25 | Every calendar day, ×50 |
| Weekly | Month of the week's Monday | 3 weeks, ×3 | Every Monday in that month, ×8 |
| Monthly | Year | 8 months, ×8 | All 12 months, ×15 |

Count distinct eligible receipt periods per task. Only the highest applicable tier pays. Full attendance covers the entire calendar cycle even for a task created late. A cycle contributes to the balance from the first local date after it ends.

Use the first recorded base for that cycle, including after an undo. For older data without a stored base use the earliest eligible receipt in the cycle. Legacy completions without receipts earn nothing automatically. Undo and backfill recompute settled bonuses. The balance is basic receipts plus settled bonuses less [redemptions](shop.md).

## Acceptance examples

- For a 10-Coin daily task completed 25 times in a 30-day month, the balance from that task is 250 during the month and 500 after settlement. At 30 completions it settles at 800.
- A week spanning two months counts toward the month containing Monday, even when the execution date is in the next month.
- Open the same settled cycle on a second device. The balance reflects the same receipts without a second bonus write.

See [bonus calculation](../../src/bonuses.ts), [bonus tests](../../tests/bonuses.test.mjs), [basic reward tests](../../tests/domain.test.mjs) and [sync tests](../../tests/cloud.test.mjs).
