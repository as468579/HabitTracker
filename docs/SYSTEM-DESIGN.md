# HabitTracker System Design

HabitTracker helps one person maintain routines, earn rewards and record expenses across a phone and a computer. Three questions drive the design. Which facts must agree after a change? Who can change them? How can the owner try new features without risking their personal records?

## System boundaries

```mermaid
flowchart LR
  Owner[Owner on phone or computer] --> Access[Cloudflare Access]
  Access -->|Authenticated request via Tunnel| App[HabitTracker]
  App -->|Read and commit records| Store[(Account data)]
  App -->|Expense text and limited context| Hermes[Hermes]
  Hermes -->|Proposed entries or a question| App
```

The owner decides what happened. HabitTracker owns the rules for recording it. Hermes interprets language, and Cloudflare controls access. These boundaries let us change the interface or the language model without changing the meaning of a completed task or a recorded purchase.

## 1. Use one web application across devices

**Decision.** Deliver an installable PWA with a shared interface and a single authoritative account history. Keep appearance preferences on each device.

A phone is convenient for checking off a task. A desktop is better suited to reviewing a month of activity. Both views need to agree about completions and spending, while the owner may prefer larger text on the phone. Separate native clients would give us more platform control but require coordinating releases for the same workflows.

**Trade-off.** The cached interface can open without a network connection, but the app needs the server to confirm changes. If offline entry becomes essential, define how to reconcile competing edits and redemptions before introducing an offline queue.

## 2. Separate the obligation from the day it was fulfilled

**Decision.** A recurring task can earn credit once per period. Its calendar records the actual day the owner performed it. A one-time task has a single opportunity to earn credit.

Consider a weekly task completed on Thursday. Recording only the start of the week would put it on Monday's calendar. Recording only the execution day would make it harder to tell whether Friday's action should earn another reward. Keeping both facts lets Thursday appear in the history while the entire week counts as complete.

**Trade-off.** Historical records that lack an execution day cannot support precise daily attribution. Leave that day unknown. The daily activity grid measures daily routines, so weekly and monthly work does not inflate daily adherence.

## 3. Keep earned and spent Coins consistent

**Decision.** Save a completion, its execution date and its base reward together. Keep redemptions in the same consistency boundary. Preserve the reward value earned and the price paid when settings change.

A reward edit should affect future work without rewriting the past. Likewise, raising the price of a reward should not change yesterday's purchase. The available balance follows from three facts: base rewards earned, eligible bonuses from closed periods and the cost of past redemptions.

**Why derive bonuses?** The owner can correct past completions. Recalculating eligibility after a correction avoids maintaining a separate payout job and reversal ledger. Only the highest qualifying tier applies per task and cycle. Weeks belong to the month containing their Monday, so a week spanning two months counts once.

**Trade-off.** Undoing work after spending the reward can create a negative balance. The purchase remains part of history. Further purchases require sufficient funds. If Coins ever acquire real monetary value or become transferable, revisit the trust model and move each balance-changing decision to a server-authorized ledger.

## 4. Reject conflicting edits instead of silently choosing a winner

**Decision.** Keep two independently versioned documents per owner in SQLite. One groups tasks, rewards and the shop. The other groups expenses and their conversation history.

A late expense reply should not overwrite a task edit. By contrast, two devices redeeming the same balance must compete for the same revision. If both see 100 Coins and each tries to spend 80, only the first save succeeds. The second device receives the updated balance and the owner can reconsider.

**Trade-off.** Whole-document writes keep related changes atomic and make recovery straightforward for a single owner. Two unrelated task edits can still conflict, and longer histories increase transfer costs. Frequent conflicts or growing expense histories would justify narrower transactions and paginated history.

## 5. Give Hermes a narrow role in bookkeeping

**Decision.** Hermes proposes structured expenses or asks for clarification. HabitTracker validates the proposal and controls persistence. Manual entry remains available when interpretation fails.

A message such as “yesterday's lunch and coffee” lacks prices. The appropriate outcome is a question. Once the owner supplies amounts, the app can use the earlier exchange to interpret the reply. The original local date anchors relative terms on retries, and the message identity prevents a repeated response from posting the same purchase twice.

**Trade-off.** Fixed categories and a single currency simplify aggregation but reject unsupported labels and currencies. Structural checks can catch an invalid amount or category. They cannot establish whether the model understood a valid-looking purchase correctly. The owner needs to be able to inspect and correct entries.

**Privacy boundary.** The model receives expense text and limited conversation context. The configured model provider may process that text outside the host. The bookkeeping path gives Hermes no direct database access or system tools. Any future ability to edit records or spend Coins requires a separate authorization design.

## 6. Delegate sign-in and verify identity at the application

**Decision.** Use Cloudflare Access for sign-in and an outbound Tunnel to reach the private application. HabitTracker independently verifies the signed identity, intended application and permitted owner before selecting account data.

This avoids operating a password service and keeps the application and Hermes off public listening ports. An approved identity for one environment does not automatically authorize the other. If verification is unavailable, private records remain inaccessible.

**Trade-off.** Access depends on Cloudflare and the tunnel. The single-owner mapping fits a personal app. Adding another allowed email alone would not create a separate account. Multi-user support requires explicit ownership and isolation rules first.

## 7. Isolate development data and promote a reviewed build

**Decision.** Dev and Prod have distinct origins, access audiences, service accounts, storage, configuration and PWA identities. Dev is visibly labeled, resource-limited and runs on demand. Use synthetic records for development and mock Hermes in automated tests.

```mermaid
flowchart TD
  Build[Build and test] --> Dev[Review the artifact in Dev]
  Dev --> Gate{Owner explicitly requests production release?}
  Gate -->|No| Hold[Keep current production release]
  Gate -->|Yes| Verify[Verify artifact and backup]
  Verify --> Publish[Promote the same artifact with Prod settings]
  Publish --> Health{Healthy and protected?}
  Health -->|Yes| Keep[Keep new release]
  Health -->|No| Restore[Restore previous application release]
```

Promoting the same reviewed artifact removes differences caused by rebuilding. Environment-specific settings and records stay in place. A successful review, commit or merge does not authorize publication.

**Trade-off.** Separate processes and conversation identities reduce accidental cross-environment writes. Sharing the Ubuntu host, tunnel and Hermes keeps costs down but leaves shared failure modes, memory pressure and model quotas. Move Dev to another host if resource contention affects production.

**Recovery boundary.** Switching application releases preserves current data. A database format that the previous version cannot read needs a separate migration and recovery plan before release.
