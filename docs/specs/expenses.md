# Expense entry and chat

Home quick entry and the 記帳 tab share one in-memory draft, request lock and expense store. Keep the composer accessible above mobile navigation or in the desktop right column. Enter submits a completed message. An IME selection key must finish composition without submitting. A reload may discard an unsent draft.

## Recording a purchase

1. Persist a waiting message with a request ID and device-local send date. On an unconfirmed write, retain the draft and reconcile the remote document before retrying the same input with its original ID.
2. The Ubuntu server checks the saved message against the authenticated account. It supplies up to twelve prior messages excluding waiting and failed ones. The saved date wins on retry. Older messages fall back to the local date of the original timestamp.
3. Hermes may request clarification or propose 1–20 purchases. Reject invalid batches as a whole. Each purchase needs an item, a positive TWD amount in integer minor units, a valid date and one of 餐飲, 交通, 購物, 生活, 娛樂 or 其他.
4. Commit the reply and entries together in one expense revision. A saved reply prevents double posting for that request. A waiting message, failure or clarification contributes zero to totals. Keep manual entry, correction and deletion available. Deleting a purchase keeps its chat text.

## Acceptance examples

- With a mock response for 「早餐 65」, switch tabs immediately after sending. Expect one NT$65 entry. Change it to NT$60 and verify totals on both views.
- Simulate a missing amount, then supply it in a follow-up. Only the valid proposal can create an entry.
- Simulate an unavailable provider, timeout and lost write response separately. Retry after synchronization and check that the original purchase and date appear only once. Preserve older OpenClaw attribution.

See [chat UI](../../src/ExpenseChat.tsx), [validation tests](../../tests/expenses.test.mjs), [mock Hermes tests](../../tests/hermes.test.cjs) and [Ubuntu tests](../../tests/ubuntu.test.cjs).
